'use client';

import { useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Badge, Button, Empty, PageHead, SearchField, Tabs, ui, type Tone } from '@/components/ui/kit';
import { isAway, useHospital, useToday } from '@/lib/HospitalContext';
import { dayFromToday, formatDay, formatTime } from '@/lib/dates';
import { bySlot } from '@/lib/status';
import type { NotificationRecord } from '@/types';
import { eventLabel } from '@/lib/events';
import styles from './notifications.module.css';

const DELIVERY_TONE: Record<NotificationRecord['delivery_status'], Tone> = {
  Queued: 'muted',
  Sent: 'info',
  Delivered: 'ok',
  Read: 'ok',
  Failed: 'bad',
};

export default function MessagesPage() {
  const { notifications } = useHospital();
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState(false);
  const [channel, setChannel] = useState<'all' | NotificationRecord['channel']>('all');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return notifications
      .filter((n) => channel === 'all' || n.channel === channel)
      .filter(
        (n) =>
          !q ||
          eventLabel(n.template_type).toLowerCase().includes(q) ||
          n.recipient_name.toLowerCase().includes(q) ||
          n.message_content.toLowerCase().includes(q) ||
          (digits.length >= 3 && (n.phone_number ?? '').replace(/\D/g, '').includes(digits)),
      )
      .sort((a, b) => (b.sent_at ?? b.created_at).localeCompare(a.sent_at ?? a.created_at));
  }, [notifications, query, channel]);

  const queued = notifications.filter((n) => n.delivery_status === 'Queued').length;

  return (
    <>
      <PageHead title="Messages">
        <Button variant="primary" icon="send-white" onClick={() => setSending(true)}>
          Send reminders
        </Button>
      </PageHead>

      {queued > 0 && (
        <p className={`${ui.hint} ${styles.queueNote}`}>
          {queued} {queued === 1 ? 'message is' : 'messages are'} waiting to be sent. If they stay here for more than a few minutes, automatic sending is not
          connected yet: use “Open in WhatsApp” to send them yourself.
        </p>
      )}

      <Tabs
        label="Show"
        value={channel}
        onChange={setChannel}
        options={[
          { value: 'all', label: 'All' },
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'email', label: 'Email' },
        ]}
      />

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
                    <span className={ui.altMuted}>{n.phone_number ?? n.email_address}</span>
                  </td>
                  <td data-label="Message">
                    <span>
                      <span className={styles.event}>{eventLabel(n.template_type)}</span>
                      <span className={styles.message}>{n.message_content}</span>
                    </span>
                  </td>
                  <td data-label="Time">
                    <span>
                      <span className={ui.primaryText}>{formatTime(at)}</span>
                      <span className={ui.altMuted}>{formatDay(at)}</span>
                    </span>
                  </td>
                  <td data-label="Delivery">
                    <span>
                      <Badge tone={DELIVERY_TONE[n.delivery_status]}>{n.delivery_status === 'Queued' ? 'Waiting' : n.delivery_status}</Badge>
                      <span className={ui.altMuted}>{n.channel === 'email' ? 'Email' : 'WhatsApp'}</span>
                      {n.delivery_status === 'Failed' && n.error_message && <span className={ui.altMuted}>{n.error_message}</span>}
                      {n.phone_number && (n.delivery_status === 'Queued' || n.delivery_status === 'Failed') && (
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
        {rows.length === 0 && <Empty>{query.trim() ? `No message matches “${query.trim()}”.` : 'No messages yet.'}</Empty>}
      </div>

      {sending && <RemindersDialog onClose={() => setSending(false)} />}
    </>
  );
}

function RemindersDialog({ onClose }: { onClose: () => void }) {
  const { appointments, leaves, sendReminders } = useHospital();
  const today = useToday();
  const [day, setDay] = useState<'today' | 'tomorrow'>('tomorrow');
  const date = day === 'today' ? today : dayFromToday(1);
  const due = useMemo(
    () => appointments.filter((a) => a.appointment_date === date && ['Pending', 'Confirmed', 'Rescheduled'].includes(a.appointment_status) && !isAway(leaves, a.doctor_id, date)).sort(bySlot),
    [appointments, leaves, date],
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
      description="Tomorrow’s reminders go out by themselves at 5 pm. Anyone already reminded is not messaged again."
      onClose={onClose}
      onSubmit={async () => {
        await sendReminders(chosen.map((a) => a.id));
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
