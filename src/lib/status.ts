import type { Tone } from '@/components/ui/kit';
import type { Appointment, AppointmentStatus, BookingEnquiry, Doctor, DoctorSchedule } from '@/types';
import { parseDate, rupees, slotMinutes, todayIso } from '@/lib/dates';

export const APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'Pending',
  'Confirmed',
  'Checked In',
  'In Consultation',
  'Completed',
  'Rescheduled',
  'Cancelled',
  'No Show',
];

export const appointmentTone = (s: AppointmentStatus): Tone =>
  ({
    Pending: 'warn',
    Confirmed: 'ok',
    'Checked In': 'warn',
    'In Consultation': 'info',
    Completed: 'muted',
    Rescheduled: 'info',
    Cancelled: 'bad',
    'No Show': 'bad',
  })[s] as Tone;

/** Label and tone for what the desk still has to do about the fee. */
export function paymentState(a: Appointment): { label: string; tone: Tone; due: boolean } {
  switch (a.payment_status) {
    case 'Paid':
      return { label: a.payment_method ? `Paid (${a.payment_method === 'Online - Razorpay' ? 'Online' : a.payment_method})` : 'Paid', tone: 'ok', due: false };
    case 'Exempt':
      return { label: 'No fee', tone: 'muted', due: false };
    case 'Refunded':
      return { label: 'Refunded', tone: 'muted', due: false };
    default:
      return { label: `Collect ${rupees(a.consultation_fee)}`, tone: 'warn', due: true };
  }
}

/** Bookings that are still active (not cancelled, missed or moved). */
export const isActive = (a: Appointment) => !['Cancelled', 'No Show', 'Rescheduled'].includes(a.appointment_status);

export const bySlot = (a: Appointment, b: Appointment) => slotMinutes(a.time_slot) - slotMinutes(b.time_slot);

/** Waiting for reception: not yet confirmed or closed. */
export const isOpenEnquiry = (e: BookingEnquiry) => e.status === 'New' || e.status === 'Contacted';

const clock = (m: number) => {
  const h = Math.floor(m / 60);
  return `${String(((h + 11) % 12) + 1).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** "09:30:00" → "09:30 AM" */
export const clockLabel = (time: string) => clock(minutes(time));

/** The doctor's hours on a given day. Empty when they do not sit that day. */
function hoursOn(doctor: Doctor, date: string): Pick<DoctorSchedule, 'start_time' | 'end_time' | 'slot_minutes'>[] {
  const day = parseDate(date);
  const week = Math.ceil(day.getDate() / 7);
  return (doctor.schedules ?? []).filter(
    (s) => s.weekday === day.getDay() && (!s.weeks_of_month || s.weeks_of_month.includes(week)),
  );
}

export const sitsOn = (doctor: Doctor, date: string) => hoursOn(doctor, date).length > 0;

/**
 * Bookable slots on a day, from the doctor's schedule. Same rule as
 * private.free_slots in the database; slots already started today are left out.
 */
export function slotsFor(doctor: Doctor | undefined, date: string): string[] {
  if (!doctor) return [];
  const now = new Date();
  const earliest = date === todayIso() ? now.getHours() * 60 + now.getMinutes() + 1 : 0;
  const out: string[] = [];
  for (const h of hoursOn(doctor, date)) {
    for (let m = minutes(h.start_time); m + h.slot_minutes <= minutes(h.end_time); m += h.slot_minutes) {
      if (m >= earliest) out.push(clock(m));
    }
  }
  return out;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th'];

/** "Every day", "Sundays" or "2nd & 4th Sunday" */
export function visitingDays(doctor: Doctor): string {
  const list = doctor.schedules ?? [];
  if (list.length === 0) return 'No schedule set';
  if (new Set(list.filter((s) => !s.weeks_of_month).map((s) => s.weekday)).size === 7) return 'Every day';
  return list
    .map((s) => (s.weeks_of_month ? `${s.weeks_of_month.map((w) => ORDINAL[w]).join(' & ')} ${DAYS[s.weekday]}` : `${DAYS[s.weekday]}s`))
    .join(', ');
}

export const initials = (name: string) =>
  name
    .replace(/^Dr\.?\s*/i, '')
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
