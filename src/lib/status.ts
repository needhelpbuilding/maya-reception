import type { Tone } from '@/components/ui/kit';
import type { Appointment, AppointmentStatus, Doctor } from '@/types';
import { rupees, slotMinutes, todayIso } from '@/lib/dates';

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

/**
 * 15-minute slots inside a doctor's OPD hours, e.g. "09:00 AM - 02:00 PM".
 * For today, slots that have already started are left out.
 */
export function slotsFor(doctor: Doctor | undefined, date?: string): string[] {
  if (!doctor) return [];
  const [from, to] = doctor.opd_timings.split('-').map((s) => slotMinutes(s.trim()));
  if (!from || !to || to <= from) return [];
  const now = new Date();
  const earliest = date === todayIso() ? now.getHours() * 60 + now.getMinutes() + 1 : 0;
  const out: string[] = [];
  for (let m = from; m < to; m += 15) {
    if (m < earliest) continue;
    const h = Math.floor(m / 60);
    const mm = String(m % 60).padStart(2, '0');
    const h12 = ((h + 11) % 12) + 1;
    out.push(`${String(h12).padStart(2, '0')}:${mm} ${h < 12 ? 'AM' : 'PM'}`);
  }
  return out;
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
