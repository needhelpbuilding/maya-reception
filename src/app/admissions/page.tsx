'use client';

import { useMemo, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Badge, Button, Empty, Field, Metrics, PageHead, SearchField, ui } from '@/components/ui/kit';
import { useHospital, useToday } from '@/lib/HospitalContext';
import { dayFromToday, daysBetween, formatDay } from '@/lib/dates';
import { ICU_BEDS, TOTAL_BEDS, isIcu } from '@/lib/hospital';
import type { Admission } from '@/types';

export default function AdmissionsPage() {
  const { admissions } = useHospital();
  const today = useToday();
  const [query, setQuery] = useState('');
  const [admitting, setAdmitting] = useState(false);
  const [discharging, setDischarging] = useState<Admission | null>(null);

  const admitted = admissions.filter((a) => a.admission_status === 'Admitted');
  const dischargedWeek = admissions.filter(
    (a) => a.admission_status === 'Discharged' && a.actual_discharge_date && daysBetween(a.actual_discharge_date.slice(0, 10), today) < 7,
  ).length;
  const icu = admitted.filter((a) => isIcu(a.ward_or_room)).length;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return admissions
      .filter((a) => !q || `${a.patient_name} ${a.admission_number} ${a.ward_or_room} ${a.attending_doctor_name}`.toLowerCase().includes(q))
      .sort((a, b) =>
        a.admission_status === b.admission_status
          ? b.admission_date.localeCompare(a.admission_date)
          : a.admission_status === 'Admitted'
            ? -1
            : 1,
      );
  }, [admissions, query]);

  return (
    <>
      <PageHead title="Admissions">
        <Button variant="primary" icon="userplus" onClick={() => setAdmitting(true)}>
          New admission
        </Button>
      </PageHead>

      <Metrics
        items={[
          { label: 'Admitted', value: admitted.length, tone: '1' },
          { label: 'Discharged this week', value: dischargedWeek, tone: 'soft' },
          { label: 'ICU occupancy', value: `${icu} / ${ICU_BEDS}`, tone: '2' },
          { label: 'Beds occupied', value: `${admitted.length} / ${TOTAL_BEDS}`, tone: 'soft' },
        ]}
      />

      <div className={ui.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Search patients or rooms" />
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '25%' }}>Patient</th>
              <th style={{ width: '18%' }}>Ward / Room</th>
              <th style={{ width: '21%' }}>Doctor</th>
              <th style={{ width: '13%' }}>Admitted on</th>
              <th style={{ width: '12%' }}>Status</th>
              <th style={{ width: '11%' }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td data-main>
                  <span className={ui.primaryText}>{a.patient_name}</span>
                  <span className={ui.secondaryText}>{a.admission_number}</span>
                </td>
                <td data-label="Ward / Room">
                  <span className={ui.primaryText}>{a.ward_or_room}</span>
                </td>
                <td data-label="Doctor">
                  <span>
                    <span className={ui.altText}>{a.attending_doctor_name}</span>
                    <span className={ui.altMuted}>{a.department_name}</span>
                  </span>
                </td>
                <td data-label="Admitted on" className={ui.altText}>
                  {formatDay(a.admission_date)}
                </td>
                <td data-label="Status">
                  <Badge tone={a.admission_status === 'Admitted' ? 'info' : 'muted'}>{a.admission_status}</Badge>
                </td>
                <td data-actions>
                  {a.admission_status === 'Admitted' && (
                    <div className={ui.cellActions}>
                      <Button variant="ghost" small onClick={() => setDischarging(a)}>
                        Discharge
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>{query.trim() ? `No admission matches “${query.trim()}”.` : 'No inpatients yet.'}</Empty>}
      </div>

      {admitting && <AdmitDialog onClose={() => setAdmitting(false)} />}
      <DischargeDialog admission={discharging} onClose={() => setDischarging(null)} />
    </>
  );
}

function AdmitDialog({ onClose }: { onClose: () => void }) {
  const { patients, doctors, admissions, registerAdmission } = useHospital();
  const [patient, setPatient] = useState(patients[0]?.id ?? '');
  const [doctor, setDoctor] = useState(doctors.find((d) => d.is_available_today)?.id ?? doctors[0]?.id ?? '');
  const [ward, setWard] = useState('');
  const [expected, setExpected] = useState(dayFromToday(3));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const p = patients.find((x) => x.id === patient);
  const d = doctors.find((x) => x.id === doctor);
  const admittedNow = admissions.filter((a) => a.admission_status === 'Admitted');

  return (
    <Dialog
      open
      title="New admission"
      description="Admit a registered patient to a ward or room."
      onClose={onClose}
      onSubmit={() => {
        if (!p || !d) return;
        const room = ward.trim();
        if (!room) return setError('Enter the ward and bed.');
        const clash = admittedNow.find((a) => a.ward_or_room.toLowerCase() === room.toLowerCase());
        if (clash) return setError(`${room} is occupied by ${clash.patient_name}.`);
        if (admittedNow.some((a) => a.patient_id === p.id)) return setError(`${p.full_name} is already admitted.`);
        if (isIcu(room) && admittedNow.filter((a) => isIcu(a.ward_or_room)).length >= ICU_BEDS) return setError('All ICU beds are occupied.');
        registerAdmission({
          patient_id: p.id,
          patient_name: p.full_name,
          patient_phone: p.phone,
          attending_doctor_name: d.name,
          department_name: d.department_name,
          ward_or_room: room,
          admission_date: new Date().toISOString(),
          expected_discharge_date: expected || undefined,
          admission_status: 'Admitted',
          discharge_notes: notes.trim() || undefined,
        });
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit">
            Admit patient
          </Button>
        </>
      }
    >
      <div className={ui.form}>
        <Field label="Patient" full hint="Register new patients from Patients first.">
          <Select variant="form" label="Patient" value={patient} options={patients.map((x) => ({ value: x.id, label: `${x.full_name} · ${x.patient_id_display}` }))} onChange={setPatient} />
        </Field>
        <Field label="Attending doctor" full>
          <Select variant="form" label="Attending doctor" value={doctor} options={doctors.map((x) => ({ value: x.id, label: `${x.name} · ${x.department_name}` }))} onChange={setDoctor} />
        </Field>
        <Field label="Ward / Room">
          <input className={ui.input} required value={ward} onChange={(e) => setWard(e.target.value)} placeholder="e.g. General Ward Bed 05" />
        </Field>
        <Field label="Expected discharge">
          <input className={ui.input} type="date" min={dayFromToday(0)} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </Field>
        <Field label="Notes" full>
          <textarea className={ui.textarea} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason for admission" />
        </Field>
        {error && (
          <p className={`${ui.error} ${ui.full}`} role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function DischargeDialog({ admission, onClose }: { admission: Admission | null; onClose: () => void }) {
  const { recordDischarge } = useHospital();
  const [notes, setNotes] = useState('Stable at discharge. Follow-up advised in OPD.');
  return (
    <Dialog
      open={!!admission}
      title={admission ? `Discharge ${admission.patient_name}` : ''}
      description={admission ? `${admission.admission_number} · ${admission.ward_or_room} · admitted ${formatDay(admission.admission_date)}` : undefined}
      onClose={onClose}
      onSubmit={() => {
        if (admission) recordDischarge(admission.id, notes.trim());
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit">
            Record discharge
          </Button>
        </>
      }
    >
      <Field label="Discharge notes">
        <textarea className={ui.textarea} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </Dialog>
  );
}
