'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { BookAppointmentDialog } from '@/components/dialogs/AppointmentDialogs';
import RegisterPatientDialog from '@/components/dialogs/RegisterPatientDialog';
import Dialog from '@/components/ui/Dialog';
import Icon from '@/components/ui/Icon';
import { Badge, Button, Empty, PageHead, SearchField, ui } from '@/components/ui/kit';
import { useHospital } from '@/lib/HospitalContext';
import { formatDay, rupees } from '@/lib/dates';
import { appointmentTone } from '@/lib/status';
import type { Patient } from '@/types';
import styles from './patients.module.css';

export default function PatientsPage() {
  const params = useSearchParams();
  return <PatientsView key={params.toString()} initialQuery={params.get('q') ?? ''} />;
}

const visits = (n: number) => `${n} ${n === 1 ? 'visit' : 'visits'}`;

function PatientsView({ initialQuery }: { initialQuery: string }) {
  const { patients } = useHospital();
  const [query, setQuery] = useState(initialQuery);
  const [registering, setRegistering] = useState(false);
  const [profile, setProfile] = useState<Patient | null>(null);
  const [bookFor, setBookFor] = useState<string | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return patients.filter(
      (p) =>
        !q ||
        p.full_name.toLowerCase().includes(q) ||
        p.patient_id_display.toLowerCase().includes(q) ||
        (digits.length >= 3 && p.phone.replace(/\D/g, '').includes(digits)),
    );
  }, [patients, query]);

  return (
    <>
      <PageHead title="Patients">
        <Button variant="primary" icon="userplus" onClick={() => setRegistering(true)}>
          Register new patient
        </Button>
      </PageHead>

      <div className={ui.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Search patients" label="Search patients by name, phone or patient ID" />
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '27%' }}>Patient</th>
              <th style={{ width: '21%' }}>Contact</th>
              <th style={{ width: '17%' }}>Age / Gender</th>
              <th style={{ width: '12%' }}>Blood group</th>
              <th style={{ width: '10%' }}>Visits</th>
              <th style={{ width: '13%' }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td data-main>
                  <span className={ui.primaryText}>{p.full_name}</span>
                  <span className={ui.secondaryText}>{p.patient_id_display}</span>
                </td>
                <td data-label="Contact">
                  <a href={`tel:${p.phone.replace(/\s/g, '')}`} className={`${ui.altText} ${styles.tel}`}>
                    {p.phone}
                  </a>
                </td>
                <td data-label="Age / Gender" className={ui.altText}>
                  {p.age} yrs / {p.gender}
                </td>
                <td data-label="Blood group">{p.blood_group ?? '—'}</td>
                <td data-label="Visits" className={ui.altText}>
                  {visits(p.total_visits)}
                </td>
                <td data-actions>
                  <div className={ui.cellActions}>
                    <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setProfile(p)}>
                      View profile
                      <Icon name="chevron" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>No patient matches “{query.trim()}”. Check the spelling or register them.</Empty>}
      </div>

      <RegisterPatientDialog open={registering} onClose={() => setRegistering(false)} onRegistered={(p) => setQuery(p.patient_id_display)} />
      <ProfileDialog
        patient={profile}
        onClose={() => setProfile(null)}
        onBook={(id) => {
          setProfile(null);
          setBookFor(id);
        }}
      />
      <BookAppointmentDialog open={!!bookFor} patientId={bookFor ?? undefined} onClose={() => setBookFor(null)} />
    </>
  );
}

function ProfileDialog({ patient, onClose, onBook }: { patient: Patient | null; onClose: () => void; onBook: (id: string) => void }) {
  const { appointments, payments } = useHospital();
  if (!patient) return null;
  const history = appointments
    .filter((a) => a.patient_id === patient.id)
    .sort((a, b) => b.appointment_date.localeCompare(a.appointment_date));
  const paid = payments.filter((p) => p.patient_phone === patient.phone && p.payment_status === 'Completed').reduce((s, p) => s + p.amount, 0);

  return (
    <Dialog
      open
      wide
      title={patient.full_name}
      description={`${patient.patient_id_display} · registered ${formatDay(patient.created_at)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" icon="plus" onClick={() => onBook(patient.id)}>
            Book appointment
          </Button>
        </>
      }
    >
      <dl className={ui.facts}>
        <div>
          <dt>Mobile</dt>
          <dd>{patient.phone}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{patient.email ?? 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Age / Gender</dt>
          <dd>
            {patient.age} yrs / {patient.gender}
          </dd>
        </div>
        <div>
          <dt>Blood group</dt>
          <dd>{patient.blood_group ?? 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Visits · paid so far</dt>
          <dd>
            {visits(patient.total_visits)} · {rupees(paid)}
          </dd>
        </div>
        <div>
          <dt>Address</dt>
          <dd>{patient.address ?? 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Emergency contact</dt>
          <dd>{patient.emergency_contact ? `${patient.emergency_contact}${patient.emergency_phone ? ` · ${patient.emergency_phone}` : ''}` : 'Not recorded'}</dd>
        </div>
      </dl>

      <h3 className={styles.subhead}>Appointments</h3>
      {history.length === 0 ? (
        <p className={ui.hint}>No appointments yet.</p>
      ) : (
        <ul className={styles.history}>
          {history.map((a) => (
            <li key={a.id}>
              <span>
                <span className={ui.primaryText}>
                  {formatDay(a.appointment_date)} · {a.time_slot}
                </span>
                <span className={ui.altMuted}>
                  {a.doctor_name} · {a.booking_ref}
                </span>
              </span>
              <Badge tone={appointmentTone(a.appointment_status)} small>
                {a.appointment_status}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
