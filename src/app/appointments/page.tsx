'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { CancelDialog, MessageDialog, RescheduleDialog } from '@/components/dialogs/AppointmentDialogs';
import Dialog from '@/components/ui/Dialog';
import Select from '@/components/ui/Select';
import { Badge, Button, DateField, Empty, IconButton, PageHead, SearchField, ui } from '@/components/ui/kit';
import { useHospital, useToday } from '@/lib/HospitalContext';
import { rupees } from '@/lib/dates';
import { APPOINTMENT_STATUSES, appointmentTone, bySlot, paymentState } from '@/lib/status';
import type { Appointment, AppointmentStatus } from '@/types';
import styles from './appointments.module.css';

type Method = 'Cash' | 'UPI' | 'Card';

export default function AppointmentsPage() {
  const params = useSearchParams();
  // A new search from the top bar remounts the view with fresh filters.
  return <AppointmentsView key={params.toString()} q={params.get('q') ?? ''} day={params.get('date')} />;
}

function AppointmentsView({ q: initialQuery, day }: { q: string; day: string | null }) {
  const today = useToday();
  const { appointments, doctors, updateAppointmentStatus, updatePaymentStatus, report } = useHospital();
  const [query, setQuery] = useState(initialQuery);
  const [date, setDate] = useState(day ?? today);
  const [doctor, setDoctor] = useState('all');
  const [status, setStatus] = useState<'all' | AppointmentStatus>('all');
  const [messaging, setMessaging] = useState<Appointment | null>(null);
  const [moving, setMoving] = useState<Appointment | null>(null);
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const [collecting, setCollecting] = useState<Appointment | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return appointments
      .filter((a) => !date || a.appointment_date === date)
      .filter((a) => doctor === 'all' || a.doctor_id === doctor)
      .filter((a) => status === 'all' || a.appointment_status === status)
      .filter(
        (a) =>
          !q ||
          a.patient_name.toLowerCase().includes(q) ||
          a.patient_phone.replace(/\s/g, '').includes(q.replace(/\s/g, '')) ||
          a.booking_ref.toLowerCase().includes(q),
      )
      .sort(bySlot);
  }, [appointments, date, doctor, status, query]);

  const closed = (a: Appointment) => ['Cancelled', 'Completed', 'No Show', 'Rescheduled'].includes(a.appointment_status);

  return (
    <>
      <PageHead title="Appointments" />

      <div className={ui.filterRow}>
        <SearchField value={query} onChange={setQuery} placeholder="Search name, phone, ref..." />
        <DateField value={date} onChange={setDate} label="Appointment date" />
        <Select
          label="Doctor"
          value={doctor}
          options={[{ value: 'all', label: 'All doctors' }, ...doctors.map((d) => ({ value: d.id, label: d.name }))]}
          onChange={setDoctor}
        />
        <Select
          label="Status"
          value={status}
          options={[{ value: 'all' as const, label: 'All statuses' }, ...APPOINTMENT_STATUSES.map((s) => ({ value: s, label: s }))]}
          onChange={setStatus}
        />
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th style={{ width: '10%' }}>Time</th>
              <th style={{ width: '21%' }}>Patient</th>
              <th style={{ width: '22%' }}>Doctor</th>
              <th style={{ width: '12%' }}>Status</th>
              <th style={{ width: '16%' }}>Payment</th>
              <th style={{ width: '19%', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const pay = paymentState(a);
              const canCheckIn = ['Pending', 'Confirmed'].includes(a.appointment_status);
              return (
                <tr key={a.id}>
                  <td data-label="Time" className={ui.strong}>
                    {a.time_slot}
                  </td>
                  <td data-main>
                    <span className={ui.primaryText}>{a.patient_name}</span>
                    <span className={ui.secondaryText}>{a.booking_ref}</span>
                  </td>
                  <td data-label="Doctor">
                    <span>
                      <span className={ui.altText}>{a.doctor_name}</span>
                      <span className={ui.altMuted}>{a.department_name}</span>
                    </span>
                  </td>
                  <td data-label="Status">
                    <Badge tone={appointmentTone(a.appointment_status)}>{a.appointment_status}</Badge>
                  </td>
                  <td data-label="Payment">
                    <span className={styles.payment}>
                      <span className={ui.primaryText}>{rupees(a.consultation_fee)}</span>
                      {pay.due && !closed(a) ? (
                        <button type="button" className={ui.badge} data-tone="warn" onClick={() => setCollecting(a)}>
                          Collect now
                        </button>
                      ) : (
                        <Badge tone={pay.due ? 'muted' : pay.tone}>{pay.due ? 'Unpaid' : pay.label}</Badge>
                      )}
                    </span>
                  </td>
                  <td data-actions>
                    {!closed(a) && (
                      <div className={ui.cellActions}>
                        {canCheckIn && (
                          <IconButton
                            icon="action-check"
                            label={`Check in ${a.patient_name}`}
                            onClick={() => updateAppointmentStatus(a.id, 'Checked In').catch(report)}
                          />
                        )}
                        <IconButton icon="action-send" label={`Send update to ${a.patient_name}`} onClick={() => setMessaging(a)} />
                        <IconButton icon="action-refresh" label={`Reschedule ${a.booking_ref}`} onClick={() => setMoving(a)} />
                        <IconButton icon="action-cancel" tone="danger" label={`Cancel ${a.booking_ref}`} onClick={() => setCancelling(a)} />
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>No appointments match these filters.</Empty>}
      </div>

      <MessageDialog appointment={messaging} onClose={() => setMessaging(null)} />
      <RescheduleDialog appointment={moving} onClose={() => setMoving(null)} />
      <CancelDialog appointment={cancelling} onClose={() => setCancelling(null)} />
      <CollectDialog
        appointment={collecting}
        onClose={() => setCollecting(null)}
        onCollect={(m) => (collecting ? updatePaymentStatus(collecting.id, 'Paid', m) : Promise.resolve())}
      />
    </>
  );
}

function CollectDialog({
  appointment,
  onClose,
  onCollect,
}: {
  appointment: Appointment | null;
  onClose: () => void;
  onCollect: (m: Method) => Promise<void>;
}) {
  const [method, setMethod] = useState<Method>('Cash');
  return (
    <Dialog
      open={!!appointment}
      title={appointment ? `Collect ${rupees(appointment.consultation_fee)}` : ''}
      description={appointment ? `${appointment.patient_name} · ${appointment.booking_ref} · ${appointment.doctor_name}. A receipt is added to Billing.` : undefined}
      onClose={onClose}
      onSubmit={async () => {
        await onCollect(method);
        onClose();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit">
            Record payment
          </Button>
        </>
      }
    >
      <fieldset className={styles.methods}>
        <legend className={ui.fieldLabel}>Paid by</legend>
        {(['Cash', 'UPI', 'Card'] as const).map((m) => (
          <label key={m} className={styles.method}>
            <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} />
            {m}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}
