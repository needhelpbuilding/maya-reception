'use client';

import { useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Badge, Button, Empty, PageHead, SearchField, ui, type Tone } from '@/components/ui/kit';
import { useHospital, useToday } from '@/lib/HospitalContext';
import { dayFromToday, formatDay, formatTime } from '@/lib/dates';
import { bySlot, isActive } from '@/lib/status';
import type { NotificationRecord } from '@/types';
import styles from './notifications.module.css';

const DELIVERY_TONE: Record<NotificationRecord['delivery_status'], Tone> = {
  Queued: 'muted',
  Sent: 'info',
  Delivered: 'ok',
  Read: 'ok',
  Failed: 'bad',
};

export default function WhatsAppPage() {
  const { notifications } = useHospital();
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState(false);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return notifications
      .filter(
        (n) =>
          !q ||
          n.recipient_name.toLowerCase().includes(q) ||
          n.message_content.toLowerCase().includes(q) ||
          (digits.length >= 3 && n.phone_number.replace(/\D/g, '').includes(digits)),
      )
      .sort((a, b) => (b.sent_at ?? b.created_at).localeCompare(a.sent_at ?? a.created_at));
  }, [notifications, query]);

  const queued = notifications.filter((n) => n.delivery_status === 'Queued').length;

  return (
    <>
      <PageHead title="WhatsApp messages">
        <Button variant="primary" icon="send-white" onClick={() => setSending(true)}>
          Send reminders
        </Button>
      </PageHead>

      {queued > 0 && (
        <p className={`${ui.hint} ${styles.queueNote}`}>
          {queued} {queued === 1 ? 'message is' : 'messages are'} queued. If they stay queued, automatic WhatsApp sending is not connected yet: use “Open in
          WhatsApp” to send them yourself.
        </p>
      )}

      <div className={ui.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Search messages" />
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '22%' }}>Recipient</th>
              <th style={{ width: '50%' }}>Message</th>
              <th style={{ width: '14%' }}>Time</th>
              <th style={{ width: '14%' }}>Delivery</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((n) => {
              const at = n.sent_at ?? n.created_at;
              return (
                <tr key={n.id}>
                  <td data-main>
                    <span className={ui.primaryText}>{n.recipient_name}</span>
                    <span className={ui.altMuted}>{n.phone_number}</span>
                  </td>
                  <td data-label="Message">
                    <span className={styles.message}>{n.message_content}</span>
                  </td>
                  <td data-label="Time">
                    <span>
                      <span className={ui.primaryText}>{formatTime(at)}</span>
                      <span className={ui.altMuted}>{formatDay(at)}</span>
                    </span>
                  </td>
                  <td data-label="Delivery">
                    <span>
                      <Badge tone={DELIVERY_TONE[n.delivery_status]}>{n.delivery_status}</Badge>
                      {n.delivery_status === 'Queued' && (
                        <a
                          className={styles.openWa}
                          href={`https://wa.me/${n.phone_number.replace(/\D/g, '')}?text=${encodeURIComponent(n.message_content)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open in WhatsApp
                        </a>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>{query.trim() ? `No message matches “${query.trim()}”.` : 'No WhatsApp messages yet.'}</Empty>}
      </div>

      {sending && <RemindersDialog onClose={() => setSending(false)} />}
    </>
  );
}

function RemindersDialog({ onClose }: { onClose: () => void }) {
  const { appointments, sendWhatsAppNotification } = useHospital();
  const today = useToday();
  const [day, setDay] = useState<'today' | 'tomorrow'>('tomorrow');
  const date = day === 'today' ? today : dayFromToday(1);
  const due = useMemo(
    () => appointments.filter((a) => a.appointment_date === date && isActive(a) && a.appointment_status !== 'Completed').sort(bySlot),
    [appointments, date],
  );
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const chosen = due.filter((a) => !skipped.has(a.id));

  const toggle = (id: string) =>
    setSkipped((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Dialog
      open
      wide
      title="Send appointment reminders"
      description="Each patient gets their doctor, date and time on WhatsApp."
      onClose={onClose}
      onSubmit={async () => {
        for (const a of chosen) {
          const first = a.patient_name.split(' ')[0];
          await sendWhatsAppNotification(
            a.patient_name,
            a.patient_phone,
            'reminder',
            `Reminder: Dear ${first} ji, your appointment ${a.booking_ref} with ${a.doctor_name} is ${day} (${formatDay(a.appointment_date)}) at ${a.time_slot} at Maya Hospital. Please arrive 15 minutes early.`,
          );
        }
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" icon="send-white" disabled={chosen.length === 0}>
            {chosen.length === 0 ? 'Send reminders' : `Send ${chosen.length} ${chosen.length === 1 ? 'reminder' : 'reminders'}`}
          </Button>
        </>
      }
    >
      <div className={styles.dayPick}>
        <Select
          variant="form"
          label="Appointments on"
          value={day}
          options={[
            { value: 'tomorrow', label: `Tomorrow · ${formatDay(dayFromToday(1))}` },
            { value: 'today', label: `Today · ${formatDay(today)}` },
          ]}
          onChange={(v) => {
            setDay(v);
            setSkipped(new Set());
          }}
        />
      </div>
      {due.length === 0 ? (
        <Empty>No upcoming appointments on this day.</Empty>
      ) : (
        <ul className={styles.recipients}>
          {due.map((a) => (
            <li key={a.id}>
              <label className={styles.recipient}>
                <input type="checkbox" checked={!skipped.has(a.id)} onChange={() => toggle(a.id)} />
                <span className={styles.slot}>{a.time_slot}</span>
                <span className={styles.who}>
                  <span className={ui.primaryText}>{a.patient_name}</span>
                  <span className={ui.altMuted}>
                    {a.doctor_name} · {a.patient_phone}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
