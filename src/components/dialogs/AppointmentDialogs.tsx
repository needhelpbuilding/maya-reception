'use client';

import { useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Button, Empty, Field, ui } from '@/components/ui/kit';
import { impactedBookings, isAway, useHospital } from '@/lib/HospitalContext';
import { dayFromToday, formatDay, rupees, todayIso } from '@/lib/dates';
import { slotsFor, visitingDays } from '@/lib/status';
import type { Appointment } from '@/types';

/* ---------- Book ---------- */

export function BookAppointmentDialog({
  open,
  onClose,
  patientId,
}: {
  open: boolean;
  onClose: () => void;
  patientId?: string;
}) {
  return open ? <BookForm onClose={onClose} patientId={patientId} /> : null;
}

function BookForm({ onClose, patientId }: { onClose: () => void; patientId?: string }) {
  const { patients, doctors, appointments, leaves, bookAppointment } = useHospital();
  const available = doctors.filter((d) => d.is_available_today);
  const [patient, setPatient] = useState(patientId ?? patients[0]?.id ?? '');
  const [doctor, setDoctor] = useState(available[0]?.id ?? doctors[0]?.id ?? '');
  const [date, setDate] = useState(todayIso());
  const doc = doctors.find((d) => d.id === doctor);
  const taken = new Set(
    appointments.filter((a) => a.doctor_id === doctor && a.appointment_date === date && a.appointment_status !== 'Cancelled').map((a) => a.time_slot),
  );
  const free = slotsFor(doc, date).filter((s) => !taken.has(s));
  const [slot, setSlot] = useState('');
  const chosenSlot = free.includes(slot) ? slot : free[0] ?? '';
  const [notes, setNotes] = useState('');
  const doctorAway = isAway(leaves, doctor, date);
  const existing = appointments.find(
    (a) =>
      a.patient_id === patient &&
      a.doctor_id === doctor &&
      a.appointment_date === date &&
      !['Cancelled', 'No Show', 'Completed'].includes(a.appointment_status),
  );

  return (
    <Dialog
      open
      title="Book appointment"
      description="The booking is confirmed straight away. Collect the fee at check-in."
      onClose={onClose}
      onSubmit={async () => {
        if (!chosenSlot || doctorAway || existing) return;
        await bookAppointment({ patient_id: patient, doctor_id: doctor, appointment_date: date, time_slot: chosenSlot, notes: notes.trim() || undefined });
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" icon="plus" disabled={!patient || !chosenSlot || doctorAway || !!existing}>
            Book appointment
          </Button>
        </>
      }
    >
      <div className={ui.form}>
        <Field label="Patient" full hint="Not listed? Register the patient first from Patients.">
          <Select
            variant="form"
            label="Patient"
            value={patient}
            options={patients.map((p) => ({ value: p.id, label: `${p.full_name} · ${p.patient_id_display}` }))}
            onChange={setPatient}
          />
        </Field>
        <Field label="Doctor" full>
          <Select
            variant="form"
            label="Doctor"
            value={doctor}
            options={doctors.map((d) => ({
              value: d.id,
              label: `${d.name} · ${d.department_name}${d.is_available_today ? '' : ' (absent today)'}`,
            }))}
            onChange={setDoctor}
          />
        </Field>
        <Field label="Date">
          <input className={ui.input} type="date" required min={todayIso()} max={dayFromToday(90)} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Time">
          {free.length ? (
            <Select variant="form" label="Time" value={chosenSlot} options={free.map((s) => ({ value: s, label: s }))} onChange={setSlot} />
          ) : (
            <span className={ui.error}>No free slots on this day.</span>
          )}
        </Field>
        {doctorAway && (
          <p className={`${ui.error} ${ui.full}`}>{doc?.name} is on leave on {formatDay(date)}. Pick another doctor or date.</p>
        )}
        {existing && (
          <p className={`${ui.error} ${ui.full}`}>
            Already booked with {existing.doctor_name} at {existing.time_slot} ({existing.booking_ref}).
          </p>
        )}
        <Field label="Reason for visit" full>
          <textarea className={ui.textarea} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </Field>
        {doc && <p className={`${ui.hint} ${ui.full}`}>Consultation fee {rupees(doc.consultation_fee)} · {visitingDays(doc)}, {doc.opd_timings}</p>}
      </div>
    </Dialog>
  );
}

/* ---------- Reschedule ---------- */

export function RescheduleDialog({ appointment, onClose }: { appointment: Appointment | null; onClose: () => void }) {
  return appointment ? <RescheduleForm apt={appointment} onClose={onClose} /> : null;
}

function RescheduleForm({ apt, onClose }: { apt: Appointment; onClose: () => void }) {
  const { doctors, appointments, leaves, rescheduleAppointment } = useHospital();
  const startDoctor = doctors.find((d) => d.id === apt.doctor_id);
  const sameDept = doctors.find((d) => d.is_available_today && d.department_name === apt.department_name);
  const [doctor, setDoctor] = useState(
    startDoctor?.is_available_today ? startDoctor.id : sameDept?.id ?? doctors.find((d) => d.is_available_today)?.id ?? apt.doctor_id,
  );
  const [date, setDate] = useState(startDoctor?.is_available_today ? apt.appointment_date : dayFromToday(1));
  const doc = doctors.find((d) => d.id === doctor);
  const taken = new Set(
    appointments
      .filter((a) => a.id !== apt.id && a.doctor_id === doctor && a.appointment_date === date && a.appointment_status !== 'Cancelled')
      .map((a) => a.time_slot),
  );
  const free = slotsFor(doc, date).filter((s) => !taken.has(s));
  const [slot, setSlot] = useState(apt.time_slot);
  const chosenSlot = free.includes(slot) ? slot : free[0] ?? '';
  const [reason, setReason] = useState(startDoctor?.is_available_today ? '' : `${apt.doctor_name} is unavailable`);
  const doctorAway = isAway(leaves, doctor, date);

  return (
    <Dialog
      open
      title={`Reschedule ${apt.booking_ref}`}
      description={`${apt.patient_name} · now ${formatDay(apt.appointment_date)} at ${apt.time_slot} with ${apt.doctor_name}. The patient is told the new time on WhatsApp and email.`}
      onClose={onClose}
      onSubmit={async () => {
        if (!chosenSlot || doctorAway) return;
        await rescheduleAppointment(apt.id, date, chosenSlot, doctor, reason.trim() || 'Changed at reception');
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!chosenSlot || doctorAway}>
            Save new time
          </Button>
        </>
      }
    >
      <div className={ui.form}>
        <Field label="Doctor" full>
          <Select
            variant="form"
            label="Doctor"
            value={doctor}
            options={doctors.map((d) => ({
              value: d.id,
              label: `${d.name} · ${d.department_name}${d.is_available_today ? '' : ' (absent today)'}`,
            }))}
            onChange={setDoctor}
          />
        </Field>
        <Field label="Date">
          <input className={ui.input} type="date" required min={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Time">
          {free.length ? (
            <Select variant="form" label="Time" value={chosenSlot} options={free.map((s) => ({ value: s, label: s }))} onChange={setSlot} />
          ) : (
            <span className={ui.error}>No free slots on this day.</span>
          )}
        </Field>
        {doctorAway && <p className={`${ui.error} ${ui.full}`}>{doc?.name} is on leave on {formatDay(date)}. Pick another doctor or date.</p>}
        <Field label="Reason" full>
          <input className={ui.input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For the hospital’s records" />
        </Field>
      </div>
    </Dialog>
  );
}

/* ---------- Cancel ---------- */

export function CancelDialog({ appointment, onClose }: { appointment: Appointment | null; onClose: () => void }) {
  const { cancelAppointment } = useHospital();
  const [reason, setReason] = useState('Cancelled at the patient’s request.');
  return (
    <Dialog
      open={!!appointment}
      title={appointment ? `Cancel ${appointment.booking_ref}?` : ''}
      description={appointment ? `${appointment.patient_name} · ${formatDay(appointment.appointment_date)} at ${appointment.time_slot}. The patient is told on WhatsApp and email.` : undefined}
      onClose={onClose}
      onSubmit={async () => {
        if (appointment) await cancelAppointment(appointment.id, reason.trim());
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep booking
          </Button>
          <Button variant="danger" type="submit">
            Cancel booking
          </Button>
        </>
      }
    >
      <Field label="Reason, for the hospital’s records">
        <textarea className={ui.textarea} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  );
}

/* ---------- Message ---------- */

export function MessageDialog({ appointment, onClose }: { appointment: Appointment | null; onClose: () => void }) {
  return appointment ? <MessageForm apt={appointment} onClose={onClose} /> : null;
}

function MessageForm({ apt, onClose }: { apt: Appointment; onClose: () => void }) {
  const { patients, sendMessage } = useHospital();
  const email = patients.find((p) => p.id === apt.patient_id)?.email;
  const [text, setText] = useState(
    `Your appointment ${apt.booking_ref} with ${apt.doctor_name} is on ${formatDay(apt.appointment_date)} at ${apt.time_slot}. Please arrive 15 minutes early.`,
  );
  return (
    <Dialog
      open
      title="Send message"
      description={`To ${apt.patient_name} · ${apt.patient_phone}${email ? ` · ${email}` : ''}`}
      onClose={onClose}
      onSubmit={async () => {
        if (!text.trim()) return;
        await sendMessage(apt.patient_id, text.trim(), apt.id);
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" icon="send-white" disabled={!text.trim()}>
            Send message
          </Button>
        </>
      }
    >
      <Field label="Message">
        <textarea className={ui.textarea} rows={5} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
    </Dialog>
  );
}

/* ---------- Bookings hit by a doctor's absence ---------- */

export function ImpactedDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { appointments, leaves } = useHospital();
  const [moving, setMoving] = useState<Appointment | null>(null);
  const list = useMemo(() => impactedBookings(appointments, leaves, todayIso()), [appointments, leaves]);

  return (
    <>
      <Dialog
        open={open && !moving}
        title="Reschedule patients"
        description="These bookings are with a doctor who is on leave that day. Move each one to another doctor or day."
        onClose={onClose}
        wide
        footer={
          <Button variant="ghost" onClick={onClose}>
            Done
          </Button>
        }
      >
        {list.length === 0 ? (
          <Empty>All affected bookings have been moved.</Empty>
        ) : (
          <table className={ui.table}>
            <thead>
              <tr>
                <th style={{ width: 130 }}>Time</th>
                <th>Patient</th>
                <th>Doctor</th>
                <th style={{ width: 170 }} aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td data-label="Time">
                    <span>
                      <span className={ui.strong}>{a.time_slot}</span>
                      <span className={ui.altMuted}>{formatDay(a.appointment_date)}</span>
                    </span>
                  </td>
                  <td data-main>
                    <span className={ui.primaryText}>{a.patient_name}</span>
                    <span className={ui.secondaryText}>
                      {a.booking_ref} · {a.patient_phone}
                    </span>
                  </td>
                  <td data-label="Doctor">
                    <span className={ui.altText}>{a.doctor_name}</span>
                  </td>
                  <td data-actions>
                    <div className={ui.cellActions}>
                      <Button variant="primary" small onClick={() => setMoving(a)}>
                        Reschedule
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Dialog>
      <RescheduleDialog appointment={moving} onClose={() => setMoving(null)} />
    </>
  );
}
