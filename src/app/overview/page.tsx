'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BookAppointmentDialog, ImpactedDialog } from '@/components/dialogs/AppointmentDialogs';
import RegisterPatientDialog from '@/components/dialogs/RegisterPatientDialog';
import Icon from '@/components/ui/Icon';
import { Badge, Button, ButtonLink, Empty, Metrics, PageHead, ui } from '@/components/ui/kit';
import { impactedBookings, useHospital, useToday } from '@/lib/HospitalContext';
import { rupees, sameDay } from '@/lib/dates';
import { appointmentTone, bySlot, isOpenEnquiry, paymentState, sitsOn } from '@/lib/status';
import styles from './overview.module.css';

export default function OverviewPage() {
  const { appointments, doctors, payments, enquiries } = useHospital();
  const today = useToday();
  const [booking, setBooking] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [resolving, setResolving] = useState(false);

  const todays = useMemo(
    () => appointments.filter((a) => a.appointment_date === today && a.appointment_status !== 'Cancelled').sort(bySlot),
    [appointments, today],
  );
  const inQueue = todays.filter((a) => a.appointment_status === 'Checked In').length;
  const sitting = today ? doctors.filter((d) => sitsOn(d, today)) : [];
  const onDuty = sitting.filter((d) => d.is_available_today).length;
  const waiting = enquiries.filter(isOpenEnquiry).length;
  const collected = payments
    .filter((p) => p.payment_status === 'Completed' && sameDay(p.payment_date, today))
    .reduce((sum, p) => sum + p.amount, 0);

  const impacted = impactedBookings(appointments, doctors, today);
  const absentNames = [...new Set(impacted.map((a) => a.doctor_name))];

  return (
    <>
      <PageHead title="Overview">
        <Button variant="primary" icon="plus" onClick={() => setBooking(true)}>
          Book appointment
        </Button>
        <Button variant="ghost" icon="user" onClick={() => setRegistering(true)}>
          Register patient
        </Button>
      </PageHead>

      <Metrics
        items={[
          { label: 'Appointments today', value: todays.length, tone: '1' },
          { label: 'Patients in queue', value: inQueue, tone: '2' },
          { label: 'Doctors on duty', value: `${onDuty} / ${sitting.length}`, tone: '3' },
          { label: 'Collected today', value: rupees(collected), tone: '4' },
        ]}
      />

      {waiting > 0 && (
        <div className={ui.banner} role="status">
          <p className={ui.bannerText}>
            <Icon name="calendar" />
            {`${waiting} website booking ${waiting === 1 ? 'enquiry is' : 'enquiries are'} waiting for confirmation`}
          </p>
          <ButtonLink variant="primary" small href="/inquiries">
            Review enquiries →
          </ButtonLink>
        </div>
      )}

      {impacted.length > 0 && (
        <div className={ui.banner} role="status">
          <p className={ui.bannerText}>
            <Icon name="alert" />
            {absentNames.length === 1
              ? `${absentNames[0]} is unavailable today`
              : `${absentNames.length} doctors are unavailable today`}
            {` · ${impacted.length} ${impacted.length === 1 ? 'booking needs' : 'bookings need'} a new slot`}
          </p>
          <Button variant="primary" small onClick={() => setResolving(true)}>
            Reschedule patients →
          </Button>
        </div>
      )}

      <div className={styles.columns}>
        <section className={styles.schedule} aria-labelledby="today-heading">
          <div className={ui.sectionHead}>
            <h2 id="today-heading" className={ui.sectionTitle}>
              Today&apos;s appointments
            </h2>
            <Link href="/appointments" className={ui.link}>
              View full schedule →
            </Link>
          </div>
          {todays.length === 0 ? (
            <Empty>No appointments booked for today.</Empty>
          ) : (
            <ul className={styles.list}>
              {todays.map((a) => {
                const pay = paymentState(a);
                return (
                  <li key={a.id}>
                    <Link
                      href={`/appointments?q=${encodeURIComponent(a.booking_ref)}&date=${a.appointment_date}`}
                      className={styles.row}
                      aria-label={`${a.time_slot}, ${a.patient_name}, ${a.appointment_status}, ${pay.label}. Open booking`}
                    >
                      <span className={styles.slot}>{a.time_slot}</span>
                      <span className={styles.who}>
                        <span className={styles.name}>{a.patient_name}</span>
                        <span className={styles.meta}>
                          {a.doctor_name}
                          <span aria-hidden="true">•</span>
                          {a.department_name}
                        </span>
                      </span>
                      <span className={styles.status}>
                        <Badge tone={appointmentTone(a.appointment_status)} small>
                          {a.appointment_status}
                        </Badge>
                      </span>
                      <span className={styles.pay}>
                        <Badge tone={pay.tone} small>
                          {pay.label}
                        </Badge>
                      </span>
                      <Icon name="arrow" className={styles.arrow} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={styles.duty} aria-labelledby="duty-heading">
          <div className={ui.sectionHead}>
            <h2 id="duty-heading" className={ui.sectionTitle}>
              Doctors today
            </h2>
            <Link href="/doctors" className={ui.link}>
              Manage
            </Link>
          </div>
          <ul className={styles.list}>
            {doctors.map((d) => (
              <li key={d.id} className={styles.doctor}>
                <span className={styles.who}>
                  <span className={styles.doctorName}>{d.name}</span>
                  <span className={styles.dept}>{d.department_name}</span>
                </span>
                {today && !sitsOn(d, today) ? (
                  <Badge tone="muted" small>
                    Not visiting today
                  </Badge>
                ) : (
                  <Badge tone={d.is_available_today ? 'ok' : 'bad'} small>
                    {d.is_available_today ? 'Available' : 'Absent today'}
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <BookAppointmentDialog open={booking} onClose={() => setBooking(false)} />
      <RegisterPatientDialog open={registering} onClose={() => setRegistering(false)} />
      <ImpactedDialog open={resolving} onClose={() => setResolving(false)} />
    </>
  );
}
