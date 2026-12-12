'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Icon from '@/components/ui/Icon';
import Select from '@/components/ui/Select';
import { Badge, Button, Empty, Field, ui, type Tone } from '@/components/ui/kit';
import { useHospital } from '@/lib/HospitalContext';
import { dayFromToday, formatDay, formatTime, rupees, todayIso } from '@/lib/dates';
import { clockLabel, isOpenEnquiry, slotsFor } from '@/lib/status';
import type { Appointment, BookingEnquiry, Patient } from '@/types';
import styles from '@/app/inquiries/inquiries.module.css';

const STATUS_TONE: Record<BookingEnquiry['status'], Tone> = { New: 'bad', Contacted: 'warn', Confirmed: 'ok', Closed: 'muted' };

// Codes the website sends for "how long" and "how much is it affecting you".
const DETAIL: Record<string, string> = {
  lt1w: 'Less than a week',
  w1to2: '1–2 weeks',
  gt2w: 'Over 2 weeks',
  mild: 'Mild',
  moderate: 'Moderate',
  severe: 'Severe',
};

const phoneOf = (e: BookingEnquiry) => `+91 ${e.phone}`;
const wanted = (e: BookingEnquiry) => `${formatDay(e.preferred_date)}, ${clockLabel(e.preferred_time)}`;

/** Website booking enquiries: open ones first, each with a one-step confirm. */
export default function BookingEnquiries() {
  const { enquiries, doctors } = useHospital();
  const [openId, setOpenId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const selected = enquiries.find((e) => e.id === openId) ?? null;

  const departmentName = useCallback(
    (slug: string | null) => (slug ? doctors.find((d) => d.department_slug === slug)?.department_name ?? slug : 'Not sure'),
    [doctors],
  );
  const waiting = useMemo(() => enquiries.filter(isOpenEnquiry), [enquiries]);
  const rows = showDone ? enquiries : waiting;

  return (
    <section aria-labelledby="booking-enquiries">
      <div className={ui.sectionHead}>
        <h2 id="booking-enquiries" className={ui.sectionTitle}>
          Booking enquiries{waiting.length > 0 ? ` (${waiting.length} waiting)` : ''}
        </h2>
        {enquiries.length > waiting.length && (
          <Button variant="ghost" small onClick={() => setShowDone((v) => !v)}>
            {showDone ? 'Show waiting only' : 'Show all'}
          </Button>
        )}
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '24%' }}>Patient</th>
              <th style={{ width: '19%' }}>Department</th>
              <th style={{ width: '14%' }}>Wants to come</th>
              <th style={{ width: '15%' }}>Contact</th>
              <th style={{ width: '13%' }}>Status</th>
              <th style={{ width: '15%' }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td data-main>
                  <span className={ui.primaryText}>{e.patient_name}</span>
                  <span className={ui.altMuted}>
                    {e.enquiry_ref} · {formatDay(e.created_at)}, {formatTime(e.created_at)}
                  </span>
                </td>
                <td data-label="Department">
                  <Badge tone="info">{departmentName(e.department_slug)}</Badge>
                </td>
                <td data-label="Wants to come">
                  <span>
                    <span className={ui.primaryText}>{formatDay(e.preferred_date)}</span>
                    <span className={ui.altMuted}>{clockLabel(e.preferred_time)}</span>
                  </span>
                </td>
                <td data-label="Contact">
                  <a href={`tel:+91${e.phone}`} className={styles.phone}>
                    <Icon name="phone" />
                    {e.phone}
                  </a>
                </td>
                <td data-label="Status">
                  <Badge tone={STATUS_TONE[e.status]}>{e.status}</Badge>
                </td>
                <td data-actions>
                  <div className={ui.cellActions}>
                    <Button variant={isOpenEnquiry(e) ? 'primary' : 'ghost'} small aria-label={`${isOpenEnquiry(e) ? 'Confirm' : 'View'} enquiry ${e.enquiry_ref}`} onClick={() => setOpenId(e.id)}>
                      {isOpenEnquiry(e) ? 'Confirm' : 'View'}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>No booking enquiries are waiting.</Empty>}
      </div>

      {selected && (
        <EnquiryDialog key={selected.id} enquiry={selected} department={departmentName(selected.department_slug)} onClose={() => setOpenId(null)} />
      )}
    </section>
  );
}

function EnquiryDialog({ enquiry: e, department, onClose }: { enquiry: BookingEnquiry; department: string; onClose: () => void }) {
  const { doctors, appointments, suggestSlot, confirmEnquiry, markEnquiryContacted, closeEnquiry, report } = useHospital();
  const [booked, setBooked] = useState<Appointment | null>(null);
  const open = isOpenEnquiry(e) && !booked;

  const [doctor, setDoctor] = useState('');
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState('');
  const [gender, setGender] = useState<Patient['gender'] | ''>(e.gender ?? '');
  const [looking, setLooking] = useState(open && !!e.department_slug);
  const [note, setNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState('');

  const suggest = useCallback(
    async (doctorId?: string, day?: string) => {
      setLooking(true);
      setNote('');
      try {
        const s = await suggestSlot(e.id, doctorId, day);
        if (s) {
          setDoctor(s.doctor_id);
          setDate(s.slot_date);
          setSlot(s.time_slot);
          if (day && s.slot_date !== day) setNote(`Nothing is free on ${formatDay(day)}. The next free day is ${formatDay(s.slot_date)}.`);
        } else {
          setSlot('');
          setNote('No free slot in the next 45 days. Choose another doctor.');
        }
      } catch (err) {
        report(err);
      } finally {
        setLooking(false);
      }
    },
    [e.id, report, suggestSlot],
  );

  // The database proposes the nearest free slot as soon as the enquiry opens.
  const autoSuggest = open && !!e.department_slug;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (autoSuggest) suggest();
    // Once per enquiry: later changes come from the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doc = doctors.find((d) => d.id === doctor);
  const free = useMemo(() => {
    if (!doc || !date) return [];
    const taken = new Set(
      appointments
        .filter((a) => a.doctor_id === doc.id && a.appointment_date === date && !['Cancelled', 'No Show'].includes(a.appointment_status))
        .map((a) => a.time_slot),
    );
    return slotsFor(doc, date).filter((s) => !taken.has(s));
  }, [appointments, date, doc]);

  if (booked) {
    return (
      <Dialog
        open
        title={`Booked: ${booked.booking_ref}`}
        description={`${booked.patient_name} · ${formatDay(booked.appointment_date)} at ${booked.time_slot} with ${booked.doctor_name}`}
        onClose={onClose}
        footer={
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        }
      >
        <p className={styles.message}>
          The slot is reserved and the WhatsApp confirmation is queued. Collect {rupees(booked.consultation_fee)} when the patient arrives.
        </p>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      title={open ? `Confirm ${e.patient_name}’s booking` : e.patient_name}
      description={`${e.enquiry_ref} · ${department} · asked for ${wanted(e)}`}
      onClose={onClose}
      onSubmit={
        open
          ? async () => {
              if (closing) {
                if (!reason.trim()) return;
                await closeEnquiry(e.id, reason.trim());
                onClose();
                return;
              }
              if (!doctor || !date || !slot || !gender || looking) return;
              setBooked(await confirmEnquiry(e.id, { doctorId: doctor, date, slot, gender }));
            }
          : undefined
      }
      footer={
        !open ? (
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        ) : closing ? (
          <>
            <Button variant="ghost" onClick={() => setClosing(false)}>
              Back
            </Button>
            <Button variant="danger" type="submit" disabled={!reason.trim()}>
              Close enquiry
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setClosing(true)}>
              Not booking
            </Button>
            {e.status === 'New' && (
              <Button variant="ghost" onClick={() => markEnquiryContacted(e.id).catch(report)}>
                Mark contacted
              </Button>
            )}
            <Button variant="primary" type="submit" disabled={!doctor || !slot || !gender || looking}>
              Confirm booking
            </Button>
          </>
        )
      }
    >
      {e.concern && <p className={styles.message}>{e.concern}</p>}
      <dl className={ui.facts}>
        <div>
          <dt>Phone</dt>
          <dd>
            <a href={`tel:+91${e.phone}`} className={styles.phone}>
              {phoneOf(e)}
            </a>
            {' · '}
            <a href={`https://wa.me/91${e.phone}`} target="_blank" rel="noopener noreferrer" className={styles.phone}>
              WhatsApp
            </a>
          </dd>
        </div>
        <div>
          <dt>Patient</dt>
          <dd>
            {e.age} years{e.gender ? ` · ${e.gender}` : ''}
            {e.booked_for === 'other' ? ' · booked by someone else' : ''}
          </dd>
        </div>
        <div>
          <dt>Since</dt>
          <dd>
            {[e.duration, e.severity]
              .filter((v): v is string => !!v)
              .map((v) => DETAIL[v] ?? v)
              .join(' · ') || 'Not given'}
          </dd>
        </div>
        <div>
          <dt>{e.status === 'Closed' ? 'Closed because' : 'Handled by'}</dt>
          <dd>{(e.status === 'Closed' ? e.closed_reason : e.handled_by) ?? 'Nobody yet'}</dd>
        </div>
      </dl>

      {open && closing && (
        <Field label="Why is this not being booked?" full>
          <input className={ui.input} value={reason} maxLength={300} autoFocus onChange={(ev) => setReason(ev.target.value)} placeholder="For example: patient will call back" />
        </Field>
      )}

      {open && !closing && (
        <div className={`${ui.form} ${styles.bookForm}`}>
          <Field label="Doctor" full hint={e.department_slug ? undefined : 'The patient was not sure of the department. Ask, then choose a doctor.'}>
            <Select
              variant="form"
              label="Doctor"
              value={doctor}
              options={[
                ...(doctor ? [] : [{ value: '', label: 'Choose a doctor' }]),
                ...doctors.map((d) => ({ value: d.id, label: `${d.name} · ${d.department_name}` })),
              ]}
              onChange={(id) => {
                if (!id) return;
                setDoctor(id);
                suggest(id);
              }}
            />
          </Field>
          {doctor && (
            <>
              <Field label="Date">
                <input
                  className={ui.input}
                  type="date"
                  required
                  min={todayIso()}
                  max={dayFromToday(90)}
                  value={date}
                  onChange={(ev) => ev.target.value && suggest(doctor, ev.target.value)}
                />
              </Field>
              <Field label="Time">
                {looking ? (
                  <span className={ui.hint}>Finding a free slot…</span>
                ) : (
                  <Select variant="form" label="Time" value={slot} options={free.map((s) => ({ value: s, label: s }))} onChange={setSlot} />
                )}
              </Field>
            </>
          )}
          {!e.gender && (
            <Field label="Gender" full hint="The patient did not say. It is needed to register them.">
              <Select<Patient['gender'] | ''>
                variant="form"
                label="Gender"
                value={gender}
                options={[
                  ...(gender ? [] : [{ value: '' as const, label: 'Choose' }]),
                  ...(['Female', 'Male', 'Other'] as const).map((g) => ({ value: g, label: g })),
                ]}
                onChange={setGender}
              />
            </Field>
          )}
          {note && (
            <p className={`${ui.hint} ${ui.full}`} role="status">
              {note}
            </p>
          )}
          {doc && !looking && slot && (
            <p className={`${ui.hint} ${ui.full}`}>
              Nearest free slot to {wanted(e)}. Fee {rupees(doc.consultation_fee)}, paid at the hospital.
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
