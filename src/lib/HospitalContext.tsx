'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  Admission,
  Appointment,
  AppointmentStatus,
  AuditLog,
  Doctor,
  DoctorLeave,
  Inquiry,
  NotificationRecord,
  Patient,
  PaymentRecord,
  PaymentStatus,
  SupportMessage,
} from '@/types';
import {
  INITIAL_ADMISSIONS,
  INITIAL_APPOINTMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_DOCTORS,
  INITIAL_INQUIRIES,
  INITIAL_LEAVES,
  INITIAL_NOTIFICATIONS,
  INITIAL_PATIENTS,
  INITIAL_PAYMENTS,
  INITIAL_SUPPORT,
} from '@/lib/initialData';
import { todayIso } from '@/lib/dates';

type PayMethod = 'Cash' | 'UPI' | 'Card' | 'Online - Razorpay';
type LeaveType = DoctorLeave['leave_type'];

export interface BookingInput {
  patient_id: string;
  doctor_id: string;
  appointment_date: string;
  time_slot: string;
  notes?: string;
}

interface Store {
  doctors: Doctor[];
  patients: Patient[];
  appointments: Appointment[];
  doctorLeaves: DoctorLeave[];
  admissions: Admission[];
  payments: PaymentRecord[];
  inquiries: Inquiry[];
  supportMessages: SupportMessage[];
  notifications: NotificationRecord[];
  auditLogs: AuditLog[];
}

interface HospitalContextType extends Store {
  /** False until the saved desk data has been read in the browser. */
  ready: boolean;
  bookAppointment: (input: BookingInput) => Appointment | null;
  updateAppointmentStatus: (id: string, status: AppointmentStatus) => void;
  updatePaymentStatus: (id: string, status: PaymentStatus, method?: PayMethod) => void;
  rescheduleAppointment: (id: string, newDate: string, newSlot: string, doctorId: string, reason: string) => void;
  cancelAppointment: (id: string, reason: string) => void;
  recordDoctorAbsence: (doctorId: string, reason: string, leaveType: LeaveType) => void;
  markDoctorPresent: (doctorId: string) => void;
  registerPatient: (patient: Omit<Patient, 'id' | 'patient_id_display' | 'total_visits' | 'created_at'>) => Patient;
  registerAdmission: (admission: Omit<Admission, 'id' | 'admission_number'>) => void;
  recordDischarge: (admissionId: string, notes: string) => void;
  recordPayment: (payment: Omit<PaymentRecord, 'id' | 'receipt_number' | 'payment_date'>) => PaymentRecord;
  updateInquiryStatus: (id: string, status: Inquiry['status']) => void;
  replyToSupport: (ticketId: string, text: string) => void;
  resolveSupport: (ticketId: string) => void;
  sendWhatsAppNotification: (
    recipient: string,
    phone: string,
    type: NotificationRecord['template_type'],
    message: string,
  ) => void;
}

const HospitalContext = createContext<HospitalContextType | undefined>(undefined);

// Bumped from the old keys: earlier saves used fixed November dates and a
// mismatched notifications key.
const STORAGE_KEY = 'maya-reception:v2';

const seed = (): Store => ({
  doctors: INITIAL_DOCTORS,
  patients: INITIAL_PATIENTS,
  appointments: INITIAL_APPOINTMENTS,
  doctorLeaves: INITIAL_LEAVES,
  admissions: INITIAL_ADMISSIONS,
  payments: INITIAL_PAYMENTS,
  inquiries: INITIAL_INQUIRIES,
  supportMessages: INITIAL_SUPPORT,
  notifications: INITIAL_NOTIFICATIONS,
  auditLogs: INITIAL_AUDIT_LOGS,
});

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Next number in a series such as REC-8293 → REC-8294. */
function nextRef(existing: string[], prefix: string, fallback: number): string {
  const nums = existing
    .filter((r) => r.startsWith(prefix))
    .map((r) => Number(r.slice(prefix.length).replace(/\D/g, '')))
    .filter((n) => Number.isFinite(n));
  const width = existing.find((r) => r.startsWith(prefix))?.slice(prefix.length).length ?? String(fallback).length;
  return `${prefix}${String((nums.length ? Math.max(...nums) : fallback - 1) + 1).padStart(width, '0')}`;
}

/** Bookings that still need a new doctor or slot because their doctor is away. */
export function impactedBookings(appointments: Appointment[], doctors: Doctor[], day: string): Appointment[] {
  const away = new Set(doctors.filter((d) => !d.is_available_today).map((d) => d.id));
  return appointments.filter(
    (a) =>
      away.has(a.doctor_id) &&
      a.appointment_date === day &&
      !['Cancelled', 'Completed', 'Rescheduled', 'No Show'].includes(a.appointment_status),
  );
}

export function HospitalProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<Store>(seed);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      // Reading browser storage has to wait until after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setStore({ ...seed(), ...(JSON.parse(saved) as Partial<Store>) });
    } catch {
      /* corrupt or blocked storage: keep the demo seed */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      /* storage full or blocked: the session keeps working in memory */
    }
  }, [store, ready]);

  const audit = (action: string, entity_type: string, entity_id: string, details?: Record<string, unknown>): AuditLog => ({
    id: uid('aud'),
    actor_name: 'Reception desk',
    actor_role: 'receptionist',
    action,
    entity_type,
    entity_id,
    details,
    created_at: new Date().toISOString(),
  });

  const notice = (
    recipient_name: string,
    phone_number: string,
    template_type: NotificationRecord['template_type'],
    message_content: string,
  ): NotificationRecord => {
    const now = new Date().toISOString();
    return {
      id: uid('notif'),
      recipient_name,
      phone_number,
      template_type,
      message_content,
      // No WhatsApp provider is connected yet, so messages are recorded as sent.
      delivery_status: 'Sent',
      sent_at: now,
      created_at: now,
    };
  };

  const update = useCallback((fn: (s: Store) => Store) => setStore(fn), []);

  const sendWhatsAppNotification: HospitalContextType['sendWhatsAppNotification'] = (recipient, phone, type, message) => {
    const n = notice(recipient, phone, type, message);
    update((s) => ({
      ...s,
      notifications: [n, ...s.notifications],
      auditLogs: [audit('SEND_WHATSAPP_NOTIFICATION', 'notification', n.id, { recipient, type }), ...s.auditLogs],
    }));
  };

  const bookAppointment: HospitalContextType['bookAppointment'] = (input) => {
    const patient = store.patients.find((p) => p.id === input.patient_id);
    const doctor = store.doctors.find((d) => d.id === input.doctor_id);
    if (!patient || !doctor) return null;
    const apt: Appointment = {
      id: uid('apt'),
      booking_ref: nextRef(store.appointments.map((a) => a.booking_ref), 'APT-', 9401),
      patient_id: patient.id,
      patient_name: patient.full_name,
      patient_phone: patient.phone,
      doctor_id: doctor.id,
      doctor_name: doctor.name,
      doctor_image: doctor.image,
      department_name: doctor.department_name,
      appointment_date: input.appointment_date,
      time_slot: input.time_slot,
      consultation_fee: doctor.consultation_fee,
      appointment_status: 'Confirmed',
      payment_status: 'Pending',
      notes: input.notes,
      created_at: new Date().toISOString(),
    };
    update((s) => ({
      ...s,
      appointments: [...s.appointments, apt],
      auditLogs: [
        audit('BOOK_APPOINTMENT', 'appointment', apt.booking_ref, { patient: apt.patient_name, doctor: apt.doctor_name }),
        ...s.auditLogs,
      ],
    }));
    return apt;
  };

  const updateAppointmentStatus: HospitalContextType['updateAppointmentStatus'] = (id, status) => {
    const apt = store.appointments.find((a) => a.id === id);
    if (!apt) return;
    update((s) => ({
      ...s,
      appointments: s.appointments.map((a) =>
        a.id === id
          ? {
              ...a,
              appointment_status: status,
              checkin_time: status === 'Checked In' && !a.checkin_time ? new Date().toISOString() : a.checkin_time,
            }
          : a,
      ),
      auditLogs: [
        audit('UPDATE_APPOINTMENT_STATUS', 'appointment', apt.booking_ref, { status, previous: apt.appointment_status }),
        ...s.auditLogs,
      ],
    }));
  };

  const updatePaymentStatus: HospitalContextType['updatePaymentStatus'] = (id, status, method = 'Cash') => {
    const apt = store.appointments.find((a) => a.id === id);
    if (!apt) return;
    const receipt: PaymentRecord | null =
      status === 'Paid'
        ? {
            id: uid('pay'),
            receipt_number: nextRef(store.payments.map((p) => p.receipt_number), 'REC-', 8291),
            appointment_id: apt.id,
            patient_name: apt.patient_name,
            patient_phone: apt.patient_phone,
            amount: apt.consultation_fee,
            payment_method: method,
            payment_status: 'Completed',
            transaction_ref: `${method === 'Online - Razorpay' ? 'ONLINE' : method.toUpperCase()}-${Date.now().toString().slice(-6)}`,
            collected_by: 'Reception desk',
            payment_date: new Date().toISOString(),
          }
        : null;
    update((s) => ({
      ...s,
      appointments: s.appointments.map((a) => (a.id === id ? { ...a, payment_status: status, payment_method: method } : a)),
      payments: receipt ? [receipt, ...s.payments] : s.payments,
      auditLogs: [
        audit('COLLECT_APPOINTMENT_PAYMENT', 'appointment', apt.booking_ref, { status, method, amount: apt.consultation_fee }),
        ...s.auditLogs,
      ],
    }));
  };

  const rescheduleAppointment: HospitalContextType['rescheduleAppointment'] = (id, newDate, newSlot, doctorId, reason) => {
    const apt = store.appointments.find((a) => a.id === id);
    if (!apt) return;
    const doc = store.doctors.find((d) => d.id === doctorId);
    const doctorName = doc?.name ?? apt.doctor_name;
    const n = notice(
      apt.patient_name,
      apt.patient_phone,
      'doctor_reschedule',
      `Dear ${apt.patient_name}, your appointment at Maya Hospital has moved to ${newDate} at ${newSlot} with ${doctorName}. Reason: ${reason}`,
    );
    update((s) => ({
      ...s,
      appointments: s.appointments.map((a) =>
        a.id === id
          ? {
              ...a,
              appointment_date: newDate,
              time_slot: newSlot,
              doctor_id: doc?.id ?? a.doctor_id,
              doctor_name: doctorName,
              doctor_image: doc?.image ?? a.doctor_image,
              department_name: doc?.department_name ?? a.department_name,
              consultation_fee: doc?.consultation_fee ?? a.consultation_fee,
              appointment_status: 'Rescheduled',
              reschedule_reason: reason,
            }
          : a,
      ),
      doctorLeaves: s.doctorLeaves.map((l) =>
        l.doctor_id === apt.doctor_id && l.start_date <= apt.appointment_date && apt.appointment_date <= l.end_date
          ? { ...l, rescheduled_count: l.rescheduled_count + 1 }
          : l,
      ),
      notifications: [n, ...s.notifications],
      auditLogs: [
        audit('RESCHEDULE_APPOINTMENT', 'appointment', apt.booking_ref, {
          from: `${apt.appointment_date} ${apt.time_slot}`,
          to: `${newDate} ${newSlot}`,
          doctor: doctorName,
          reason,
        }),
        ...s.auditLogs,
      ],
    }));
  };

  const cancelAppointment: HospitalContextType['cancelAppointment'] = (id, reason) => {
    const apt = store.appointments.find((a) => a.id === id);
    if (!apt) return;
    const n = notice(
      apt.patient_name,
      apt.patient_phone,
      'general',
      `Dear ${apt.patient_name}, your appointment ${apt.booking_ref} at Maya Hospital has been cancelled. ${reason}`,
    );
    update((s) => ({
      ...s,
      appointments: s.appointments.map((a) =>
        a.id === id ? { ...a, appointment_status: 'Cancelled', notes: [a.notes, `Cancelled: ${reason}`].filter(Boolean).join(' · ') } : a,
      ),
      notifications: [n, ...s.notifications],
      auditLogs: [audit('CANCEL_APPOINTMENT', 'appointment', apt.booking_ref, { reason }), ...s.auditLogs],
    }));
  };

  const recordDoctorAbsence: HospitalContextType['recordDoctorAbsence'] = (doctorId, reason, leaveType) => {
    const doc = store.doctors.find((d) => d.id === doctorId);
    if (!doc) return;
    const day = todayIso();
    const affected = store.appointments.filter(
      (a) => a.doctor_id === doctorId && a.appointment_date === day && a.appointment_status !== 'Cancelled',
    ).length;
    const leave: DoctorLeave = {
      id: uid('leave'),
      doctor_id: doctorId,
      doctor_name: doc.name,
      department_name: doc.department_name,
      start_date: day,
      end_date: day,
      reason,
      leave_type: leaveType,
      status: 'approved',
      affected_appointments_count: affected,
      rescheduled_count: 0,
      created_at: new Date().toISOString(),
    };
    update((s) => ({
      ...s,
      doctors: s.doctors.map((d) => (d.id === doctorId ? { ...d, is_available_today: false } : d)),
      doctorLeaves: [leave, ...s.doctorLeaves],
      auditLogs: [audit('MARK_DOCTOR_ABSENT', 'doctor_leave', leave.id, { doctor: doc.name, reason, affected }), ...s.auditLogs],
    }));
  };

  const markDoctorPresent: HospitalContextType['markDoctorPresent'] = (doctorId) => {
    const doc = store.doctors.find((d) => d.id === doctorId);
    if (!doc) return;
    const day = todayIso();
    update((s) => ({
      ...s,
      doctors: s.doctors.map((d) => (d.id === doctorId ? { ...d, is_available_today: true } : d)),
      doctorLeaves: s.doctorLeaves.map((l) =>
        l.doctor_id === doctorId && l.start_date <= day && day <= l.end_date && l.status === 'approved'
          ? { ...l, status: 'cancelled' }
          : l,
      ),
      auditLogs: [audit('MARK_DOCTOR_PRESENT', 'doctor', doctorId, { doctor: doc.name }), ...s.auditLogs],
    }));
  };

  const registerPatient: HospitalContextType['registerPatient'] = (data) => {
    const patient: Patient = {
      ...data,
      id: uid('pat'),
      patient_id_display: nextRef(store.patients.map((p) => p.patient_id_display), `MH-${new Date().getFullYear()}-`, 104),
      total_visits: 0,
      created_at: new Date().toISOString(),
    };
    update((s) => ({
      ...s,
      patients: [patient, ...s.patients],
      auditLogs: [audit('REGISTER_PATIENT', 'patient', patient.patient_id_display, { name: patient.full_name }), ...s.auditLogs],
    }));
    return patient;
  };

  const registerAdmission: HospitalContextType['registerAdmission'] = (admission) => {
    const adm: Admission = {
      ...admission,
      id: uid('adm'),
      admission_number: nextRef(store.admissions.map((a) => a.admission_number), `ADM-${new Date().getFullYear()}-`, 81),
    };
    update((s) => ({
      ...s,
      admissions: [adm, ...s.admissions],
      auditLogs: [
        audit('REGISTER_INPATIENT_ADMISSION', 'admission', adm.admission_number, { patient: adm.patient_name, ward: adm.ward_or_room }),
        ...s.auditLogs,
      ],
    }));
  };

  const recordDischarge: HospitalContextType['recordDischarge'] = (admissionId, notes) => {
    const adm = store.admissions.find((a) => a.id === admissionId);
    if (!adm) return;
    update((s) => ({
      ...s,
      admissions: s.admissions.map((a) =>
        a.id === admissionId
          ? { ...a, admission_status: 'Discharged', actual_discharge_date: new Date().toISOString(), discharge_notes: notes }
          : a,
      ),
      auditLogs: [audit('DISCHARGE_INPATIENT', 'admission', adm.admission_number, { notes }), ...s.auditLogs],
    }));
  };

  const recordPayment: HospitalContextType['recordPayment'] = (payment) => {
    const pay: PaymentRecord = {
      ...payment,
      id: uid('pay'),
      receipt_number: nextRef(store.payments.map((p) => p.receipt_number), 'REC-', 8291),
      payment_date: new Date().toISOString(),
    };
    update((s) => ({
      ...s,
      payments: [pay, ...s.payments],
      auditLogs: [
        audit('RECORD_COUNTER_PAYMENT', 'payment', pay.receipt_number, { amount: pay.amount, method: pay.payment_method }),
        ...s.auditLogs,
      ],
    }));
    return pay;
  };

  const updateInquiryStatus: HospitalContextType['updateInquiryStatus'] = (id, status) => {
    update((s) => ({
      ...s,
      inquiries: s.inquiries.map((i) => (i.id === id ? { ...i, status } : i)),
      auditLogs: [audit('UPDATE_INQUIRY_STATUS', 'inquiry', id, { status }), ...s.auditLogs],
    }));
  };

  const replyToSupport: HospitalContextType['replyToSupport'] = (ticketId, text) => {
    const ticket = store.supportMessages.find((m) => m.id === ticketId);
    if (!ticket || !text.trim()) return;
    const reply: SupportMessage = {
      id: uid('sup'),
      patient_name: ticket.patient_name,
      phone: ticket.phone,
      channel: ticket.channel,
      message: text.trim(),
      is_incoming: false,
      status: 'Replied',
      created_at: new Date().toISOString(),
    };
    update((s) => ({
      ...s,
      supportMessages: [
        ...s.supportMessages.map((m) => (m.phone === ticket.phone && m.status === 'Open' ? { ...m, status: 'Replied' as const } : m)),
        reply,
      ],
      auditLogs: [audit('REPLY_SUPPORT_TICKET', 'support', ticketId, { patient: ticket.patient_name }), ...s.auditLogs],
    }));
  };

  const resolveSupport: HospitalContextType['resolveSupport'] = (ticketId) => {
    const ticket = store.supportMessages.find((m) => m.id === ticketId);
    if (!ticket) return;
    update((s) => ({
      ...s,
      supportMessages: s.supportMessages.map((m) => (m.phone === ticket.phone ? { ...m, status: 'Resolved' as const } : m)),
      auditLogs: [audit('RESOLVE_SUPPORT_TICKET', 'support', ticketId, { patient: ticket.patient_name }), ...s.auditLogs],
    }));
  };

  const value: HospitalContextType = {
    ...store,
    ready,
    bookAppointment,
    updateAppointmentStatus,
    updatePaymentStatus,
    rescheduleAppointment,
    cancelAppointment,
    recordDoctorAbsence,
    markDoctorPresent,
    registerPatient,
    registerAdmission,
    recordDischarge,
    recordPayment,
    updateInquiryStatus,
    replyToSupport,
    resolveSupport,
    sendWhatsAppNotification,
  };

  return <HospitalContext.Provider value={value}>{children}</HospitalContext.Provider>;
}

export const useHospital = () => {
  const context = useContext(HospitalContext);
  if (!context) throw new Error('useHospital must be used within a HospitalProvider');
  return context;
};

/** Today's yyyy-mm-dd, read only after mount so server and browser agree. */
export function useToday(): string {
  const { ready } = useHospital();
  return useMemo(() => (ready ? todayIso() : ''), [ready]);
}
