'use client';

import { useMemo, useState } from 'react';
import { ImpactedDialog } from '@/components/dialogs/AppointmentDialogs';
import Dialog from '@/components/ui/Dialog';
import Icon from '@/components/ui/Icon';
import Select from '@/components/ui/Select';
import { Badge, Button, Empty, Field, PageHead, SearchField, ui } from '@/components/ui/kit';
import { impactedBookings, useHospital, useToday } from '@/lib/HospitalContext';
import { rupees } from '@/lib/dates';
import { initials, isActive, visitingDays } from '@/lib/status';
import type { DoctorLeave } from '@/types';
import styles from './doctors.module.css';

const LEAVE_TYPES: { value: DoctorLeave['leave_type']; label: string }[] = [
  { value: 'emergency', label: 'Emergency' },
  { value: 'sick', label: 'Sick leave' },
  { value: 'planned', label: 'Planned leave' },
  { value: 'conference', label: 'Conference' },
];

export default function DoctorsPage() {
  const { doctors, appointments, markDoctorPresent, report, leaves } = useHospital();
  const today = useToday();
  const [query, setQuery] = useState('');
  const [marking, setMarking] = useState(false);
  const [resolving, setResolving] = useState(false);

  const impacted = impactedBookings(appointments, leaves, today);
  const byDoctor = impacted.reduce<Record<string, number>>((m, a) => ({ ...m, [a.doctor_name]: (m[a.doctor_name] ?? 0) + 1 }), {});

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return doctors.filter((d) => !q || `${d.name} ${d.department_name} ${d.designation}`.toLowerCase().includes(q));
  }, [doctors, query]);

  const todayCount = (id: string) => appointments.filter((a) => a.doctor_id === id && a.appointment_date === today && isActive(a)).length;

  return (
    <>
      <PageHead title="Doctors">
        <Button variant="ghost" icon="doctor" onClick={() => setMarking(true)}>
          Mark absence
        </Button>
      </PageHead>

      {impacted.length > 0 && (
        <div className={ui.banner} role="status">
          <p className={ui.bannerText}>
            <Icon name="alert" />
            {Object.entries(byDoctor)
              .map(([name, n]) => `${name} · ${n} ${n === 1 ? 'booking needs' : 'bookings need'} reassignment`)
              .join('; ')}
          </p>
          <Button variant="primary" small onClick={() => setResolving(true)}>
            Reschedule patients →
          </Button>
        </div>
      )}

      <div className={ui.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Find a doctor" />
      </div>

      {list.length === 0 ? (
        <Empty>No doctor matches “{query.trim()}”.</Empty>
      ) : (
        <ul className={styles.grid}>
          {list.map((d) => {
            const n = todayCount(d.id);
            return (
              <li key={d.id} className={styles.card}>
                <div className={styles.top}>
                  {d.image ? (
                    // Doctor photos come from data and may be any size.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={d.image} alt="" className={styles.portrait} />
                  ) : (
                    <span className={styles.portrait} aria-hidden="true">
                      {initials(d.name)}
                    </span>
                  )}
                  <div className={styles.who}>
                    <h2 className={styles.name}>{d.name}</h2>
                    <p className={styles.dept}>{d.department_name}</p>
                  </div>
                  <Badge tone={d.is_available_today ? 'ok' : 'bad'} small>
                    {d.is_available_today ? 'Available' : 'Absent today'}
                  </Badge>
                </div>
                <dl className={styles.facts}>
                  <div>
                    <dt>OPD hours</dt>
                    <dd className={styles.hours}>{visitingDays(d)}, {d.opd_timings}</dd>
                  </div>
                  <div>
                    <dt>Consultation</dt>
                    <dd className={styles.fee}>{rupees(d.consultation_fee)}</dd>
                  </div>
                  <div>
                    <dt>Today</dt>
                    <dd className={styles.count}>
                      {n} {n === 1 ? 'appointment' : 'appointments'}
                    </dd>
                  </div>
                </dl>
                {!d.is_available_today && (
                  <button type="button" className={`${ui.link} ${styles.back}`} onClick={() => markDoctorPresent(d.id).catch(report)}>
                    Mark back on duty
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <AbsenceDialog
        open={marking}
        onClose={() => setMarking(false)}
        onMarked={(hasImpact) => {
          setMarking(false);
          if (hasImpact) setResolving(true);
        }}
      />
      <ImpactedDialog open={resolving} onClose={() => setResolving(false)} />
    </>
  );
}

function AbsenceDialog({ open, onClose, onMarked }: { open: boolean; onClose: () => void; onMarked: (hasImpact: boolean) => void }) {
  return open ? <AbsenceForm onClose={onClose} onMarked={onMarked} /> : null;
}

function AbsenceForm({ onClose, onMarked }: { onClose: () => void; onMarked: (hasImpact: boolean) => void }) {
  const { doctors, appointments, recordDoctorAbsence } = useHospital();
  const today = useToday();
  const onDuty = doctors.filter((d) => d.is_available_today);
  const [doctor, setDoctor] = useState(onDuty[0]?.id ?? '');
  const [type, setType] = useState<DoctorLeave['leave_type']>('emergency');
  const [reason, setReason] = useState('');
  const affected = appointments.filter((a) => a.doctor_id === doctor && a.appointment_date === today && isActive(a)).length;

  return (
    <Dialog
      open
      title="Mark doctor absent today"
      description="The doctor is shown as absent across reception, and today’s bookings with them are listed for rescheduling."
      onClose={onClose}
      onSubmit={async () => {
        if (!doctor) return;
        await recordDoctorAbsence(doctor, reason.trim() || LEAVE_TYPES.find((t) => t.value === type)!.label, type);
        onMarked(affected > 0);
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!doctor}>
            Mark absent
          </Button>
        </>
      }
    >
      {onDuty.length === 0 ? (
        <Empty>Every doctor is already marked absent today.</Empty>
      ) : (
        <div className={ui.form}>
          <Field label="Doctor" full>
            <Select variant="form" label="Doctor" value={doctor} options={onDuty.map((d) => ({ value: d.id, label: `${d.name} · ${d.department_name}` }))} onChange={setDoctor} />
          </Field>
          <Field label="Type">
            <Select variant="form" label="Type" value={type} options={LEAVE_TYPES} onChange={setType} />
          </Field>
          <Field label="Reason">
            <input className={ui.input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
          </Field>
          <p className={`${ui.hint} ${ui.full}`}>
            {affected === 0 ? 'No bookings with this doctor today.' : `${affected} ${affected === 1 ? 'booking' : 'bookings'} today will need a new slot.`}
          </p>
        </div>
      )}
    </Dialog>
  );
}
