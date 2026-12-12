'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PostgrestError } from '@supabase/supabase-js';
import { useStaff } from '@/components/auth/ReceptionGate';
import { dayFromToday, todayIso } from '@/lib/dates';
import { isActive } from '@/lib/status';
import { supabase } from '@/lib/supabase';
import type {
  Admission,
  Appointment,
  AppointmentStatus,
  BookingEnquiry,
  Doctor,
  DoctorLeave,
  Inquiry,
  Invoice,
  NotificationRecord,
  Patient,
  PaymentRecord,
  PaymentStatus,
  SlotSuggestion,
  SupportMessage,
} from '@/types';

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
  admissions: Admission[];
  payments: PaymentRecord[];
  invoices: Invoice[];
  leaves: DoctorLeave[];
  inquiries: Inquiry[];
  enquiries: BookingEnquiry[];
  supportMessages: SupportMessage[];
  notifications: NotificationRecord[];
}

type Table = keyof Store;

interface HospitalContextType extends Store {
  /** False until the desk data has loaded for the signed-in user. */
  ready: boolean;
  /** Set when loading failed; the shell shows it with a retry button. */
  loadError: string;
  reload: () => Promise<void>;
  /** Shows a failed action as a message at the bottom of the screen. */
  report: (e: unknown) => void;
  notice: string;
  dismissNotice: () => void;
  // Every action is checked by the database and rejects with a message
  // that can be shown to the user.
  bookAppointment: (input: BookingInput) => Promise<Appointment>;
  updateAppointmentStatus: (id: string, status: AppointmentStatus) => Promise<void>;
  updatePaymentStatus: (id: string, status: PaymentStatus, method?: PayMethod) => Promise<void>;
  rescheduleAppointment: (id: string, newDate: string, newSlot: string, doctorId: string, reason: string) => Promise<void>;
  cancelAppointment: (id: string, reason: string) => Promise<void>;
  recordDoctorAbsence: (doctorId: string, reason: string, leaveType: LeaveType) => Promise<void>;
  markDoctorPresent: (doctorId: string) => Promise<void>;
  registerPatient: (patient: Omit<Patient, 'id' | 'patient_id_display' | 'total_visits' | 'created_at' | 'notify_whatsapp' | 'notify_email'>) => Promise<Patient>;
  registerAdmission: (admission: Omit<Admission, 'id' | 'admission_number' | 'admission_date'>) => Promise<void>;
  recordDischarge: (admissionId: string, notes: string) => Promise<void>;
  recordPayment: (
    payment: Omit<PaymentRecord, 'id' | 'receipt_number' | 'payment_date' | 'payment_status' | 'collected_by'>,
  ) => Promise<PaymentRecord>;
  updateInquiryStatus: (id: string, status: Inquiry['status']) => Promise<void>;
  /** The free slot nearest to what the patient asked for, or null. */
  suggestSlot: (enquiryId: string, doctorId?: string, date?: string) => Promise<SlotSuggestion | null>;
  /** Registers the patient if needed, and books the slot; the patient is told automatically. */
  confirmEnquiry: (
    enquiryId: string,
    slot: { doctorId: string; date: string; slot: string; gender?: Patient['gender'] },
  ) => Promise<Appointment>;
  markEnquiryContacted: (enquiryId: string) => Promise<void>;
  closeEnquiry: (enquiryId: string, reason: string) => Promise<void>;
  replyToSupport: (ticketId: string, text: string) => Promise<void>;
  resolveSupport: (ticketId: string) => Promise<void>;
  /** Sends text typed at the desk on WhatsApp and email, as the patient prefers. */
  sendMessage: (patientId: string, text: string, appointmentId?: string) => Promise<void>;
  /** Returns how many patients had not been reminded yet. */
  sendReminders: (appointmentIds: string[]) => Promise<number>;
  /** The patient is told about the bill as soon as it is saved. */
  createInvoice: (input: { patientId: string; items: Invoice['items']; dueDate: string; note?: string }) => Promise<Invoice>;
  collectInvoice: (id: string, amount: number, method: 'Cash' | 'UPI' | 'Card', ref?: string) => Promise<PaymentRecord>;
  cancelInvoice: (id: string, reason: string) => Promise<void>;
}

const HospitalContext = createContext<HospitalContextType | undefined>(undefined);

const EMPTY: Store = {
  doctors: [],
  patients: [],
  appointments: [],
  admissions: [],
  payments: [],
  invoices: [],
  leaves: [],
  inquiries: [],
  enquiries: [],
  supportMessages: [],
  notifications: [],
};

const REFRESH_MS = 60_000;

/** True when the doctor has approved leave on that day. */
export const isAway = (leaves: DoctorLeave[], doctorId: string, day: string) =>
  leaves.some((l) => l.doctor_id === doctorId && l.status === 'approved' && l.start_date <= day && l.end_date >= day);

/** Bookings from today on that need a new doctor or day because their doctor is away. */
export function impactedBookings(appointments: Appointment[], leaves: DoctorLeave[], today: string): Appointment[] {
  return appointments.filter(
    (a) => a.appointment_date >= today && isActive(a) && a.appointment_status !== 'Completed' && isAway(leaves, a.doctor_id, a.appointment_date),
  );
}

/** Turns a database or network error into a sentence for the desk. */
export function friendly(e: unknown): string {
  const err = e as Partial<PostgrestError> & { message?: string; status?: number };
  const text = `${err?.message ?? ''} ${err?.details ?? ''}`;
  if (err?.code === '23505') {
    if (text.includes('appointments_slot_uidx')) return 'That time slot was just booked. Pick another.';
    if (text.includes('admissions_bed_uidx')) return 'That bed is already occupied.';
    if (text.includes('admissions_patient_uidx')) return 'This patient is already admitted.';
    return 'This record already exists.';
  }
  if (err?.code === '42501' || err?.code === 'PGRST301' || err?.code === 'PGRST116' || err?.status === 401) {
    return 'Your session has ended or this change is not allowed. Sign in again to continue.';
  }
  if (err?.code === '23514') return 'Some details are too long or not valid. Check the form and try again.';
  if (err?.code === 'P0001' && err.message) return err.message;
  if (err instanceof TypeError || /fetch|network/i.test(text)) return 'Could not reach the server. Check the connection and try again.';
  return 'Could not save this change. Please try again.';
}

/** Returns the data of a Supabase call, or throws a readable Error. */
function check<T>(res: { data: T; error: PostgrestError | null }): T {
  if (res.error) throw new Error(friendly(res.error));
  return res.data;
}

/** List queries: a null result (nothing visible) becomes an empty list. */
function rows<T>(res: { data: T[] | null; error: PostgrestError | null }): T[] {
  return check(res) ?? [];
}

/** Reads every row, 1000 at a time: the server never returns more in one answer. */
async function pages<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const part = rows(await query(all.length, all.length + 999));
    all.push(...part);
    if (part.length < 1000) return all;
  }
}

async function fetchTable(table: Table): Promise<Store[Table]> {
  const db = supabase();
  const since = dayFromToday(-90);
  switch (table) {
    case 'doctors':
      return rows(await db.from('doctors').select('*, schedules:doctor_schedules(weekday, weeks_of_month, start_time, end_time, slot_minutes)').order('name'));
    case 'patients':
      return pages((a, b) => db.from('patients').select('*').order('created_at', { ascending: false }).order('id').range(a, b));
    case 'appointments':
      return pages((a, b) => db.from('appointments').select('*').gte('appointment_date', since).order('appointment_date').order('id').range(a, b));
    case 'admissions':
      return rows(
        await db
          .from('admissions')
          .select('*')
          .or(`admission_status.eq.Admitted,admission_date.gte.${since}`)
          .order('admission_date', { ascending: false })
          .limit(1000),
      );
    case 'payments':
      return pages((a, b) => db.from('payments').select('*').gte('payment_date', since).order('payment_date', { ascending: false }).order('id').range(a, b));
    case 'invoices':
      return rows(await db.from('invoices').select('*').order('created_at', { ascending: false }).limit(1000));
    case 'leaves':
      return rows(await db.from('doctor_leaves').select('*').eq('status', 'approved').gte('end_date', todayIso()).order('start_date'));
    case 'inquiries':
      return rows(await db.from('inquiries').select('*').order('created_at', { ascending: false }).limit(500));
    case 'enquiries':
      return rows(await db.from('booking_enquiries').select('*').order('created_at', { ascending: false }).limit(500));
    case 'supportMessages':
      return rows(await db.from('support_messages').select('*').order('created_at', { ascending: false }).limit(1000));
    case 'notifications':
      return rows(await db.from('notifications').select('*').order('created_at', { ascending: false }).limit(500));
  }
}

const ALL: Table[] = ['doctors', 'patients', 'appointments', 'admissions', 'payments', 'invoices', 'leaves', 'inquiries', 'enquiries', 'supportMessages', 'notifications'];

export function HospitalProvider({ children }: { children: React.ReactNode }) {
  const staff = useStaff();
  const desk = staff.name || staff.email || 'Reception desk';
  const [store, setStore] = useState<Store>(EMPTY);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const storeRef = useRef(store);

  useEffect(() => {
    storeRef.current = store;
  }, [store]);

  const refresh = useCallback(async (tables: Table[] = ALL) => {
    const rows = await Promise.all(tables.map(fetchTable));
    setStore((s) => {
      const next = { ...s };
      tables.forEach((t, i) => {
        (next as Record<Table, unknown>)[t] = rows[i];
      });
      return next;
    });
  }, []);

  const reload = useCallback(async () => {
    try {
      setLoadError('');
      await refresh();
      setReady(true);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : friendly(e));
    }
  }, [refresh]);

  useEffect(() => {
    // Initial load; later refreshes keep several desks in step.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload();
    const tick = () => {
      if (document.visibilityState === 'visible') refresh().catch(() => {});
    };
    const id = window.setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [reload, refresh]);

  const report = useCallback((e: unknown) => setNotice(e instanceof Error ? e.message : friendly(e)), []);

  /** Replaces one row in a table by id, or adds it at the front. */
  const put = useCallback(<T extends Table>(table: T, row: Store[T][number]) => {
    setStore((s) => {
      const list = s[table] as Array<{ id: string }>;
      const r = row as { id: string };
      const exists = list.some((x) => x.id === r.id);
      return { ...s, [table]: exists ? list.map((x) => (x.id === r.id ? r : x)) : [r, ...list] };
    });
  }, []);

  const value = useMemo<HospitalContextType>(() => {
    const db = () => supabase();
    const find = <T extends Table>(table: T, id: string) =>
      (storeRef.current[table] as Array<{ id: string }>).find((x) => x.id === id) as Store[T][number] | undefined;

    return {
      ...store,
      ready,
      loadError,
      reload,
      report,
      notice,
      dismissNotice: () => setNotice(''),

      bookAppointment: async (input) => {
        const patient = find('patients', input.patient_id) as Patient | undefined;
        const doctor = find('doctors', input.doctor_id) as Doctor | undefined;
        if (!patient || !doctor) throw new Error('Pick a patient and a doctor.');
        const row = check(
          await db()
            .from('appointments')
            .insert({
              patient_id: patient.id,
              patient_name: patient.full_name,
              patient_phone: patient.phone,
              doctor_id: doctor.id,
              doctor_name: doctor.name,
              doctor_image: doctor.image ?? null,
              department_name: doctor.department_name,
              appointment_date: input.appointment_date,
              time_slot: input.time_slot,
              consultation_fee: doctor.consultation_fee,
              notes: input.notes ?? null,
            })
            .select()
            .single(),
        ) as Appointment;
        put('appointments', row);
        return row;
      },

      updateAppointmentStatus: async (id, status) => {
        const apt = find('appointments', id) as Appointment | undefined;
        const row = check(
          await db()
            .from('appointments')
            .update({
              appointment_status: status,
              ...(status === 'Checked In' && !apt?.checkin_time ? { checkin_time: new Date().toISOString() } : {}),
            })
            .eq('id', id)
            .select()
            .single(),
        ) as Appointment;
        put('appointments', row);
      },

      updatePaymentStatus: async (id, status, method = 'Cash') => {
        if (status !== 'Paid') {
          const row = check(await db().from('appointments').update({ payment_status: status }).eq('id', id).select().single()) as Appointment;
          put('appointments', row);
          return;
        }
        check(await db().rpc('collect_appointment_payment', { p_appointment_id: id, p_method: method, p_collected_by: desk }));
        await refresh(['appointments', 'payments']);
      },

      rescheduleAppointment: async (id, newDate, newSlot, doctorId, reason) => {
        check(
          await db().rpc('reschedule_appointment', { p_appointment_id: id, p_doctor_id: doctorId, p_date: newDate, p_slot: newSlot, p_reason: reason }),
        );
        await refresh(['appointments', 'leaves', 'notifications']);
      },

      cancelAppointment: async (id, reason) => {
        check(await db().rpc('cancel_appointment', { p_appointment_id: id, p_reason: reason }));
        await refresh(['appointments', 'notifications']);
      },

      recordDoctorAbsence: async (doctorId, reason, leaveType) => {
        check(await db().rpc('record_doctor_absence', { p_doctor_id: doctorId, p_reason: reason, p_leave_type: leaveType }));
        await refresh(['doctors', 'leaves', 'notifications']);
      },

      markDoctorPresent: async (doctorId) => {
        check(await db().rpc('mark_doctor_present', { p_doctor_id: doctorId }));
        await refresh(['doctors', 'leaves', 'notifications']);
      },

      registerPatient: async (data) => {
        const row = check(
          await db()
            .from('patients')
            .insert({
              full_name: data.full_name,
              phone: data.phone,
              email: data.email ?? null,
              language: data.language,
              gender: data.gender,
              age: data.age,
              blood_group: data.blood_group ?? null,
              address: data.address ?? null,
              emergency_contact: data.emergency_contact ?? null,
              emergency_phone: data.emergency_phone ?? null,
            })
            .select()
            .single(),
        ) as Patient;
        put('patients', row);
        return row;
      },

      registerAdmission: async (a) => {
        const row = check(
          await db()
            .from('admissions')
            .insert({
              patient_id: a.patient_id,
              patient_name: a.patient_name,
              patient_phone: a.patient_phone,
              attending_doctor_name: a.attending_doctor_name,
              department_name: a.department_name,
              ward_or_room: a.ward_or_room,
              expected_discharge_date: a.expected_discharge_date || null,
              discharge_notes: a.discharge_notes ?? null,
            })
            .select()
            .single(),
        ) as Admission;
        put('admissions', row);
      },

      recordDischarge: async (admissionId, notes) => {
        const row = check(
          await db()
            .from('admissions')
            .update({ admission_status: 'Discharged', actual_discharge_date: new Date().toISOString(), discharge_notes: notes || null })
            .eq('id', admissionId)
            .eq('admission_status', 'Admitted')
            .select()
            .single(),
        ) as Admission;
        put('admissions', row);
      },

      recordPayment: async (p) => {
        const row = check(
          await db()
            .from('payments')
            .insert({
              appointment_id: p.appointment_id ?? null,
              patient_name: p.patient_name,
              patient_phone: p.patient_phone,
              amount: p.amount,
              payment_method: p.payment_method,
              transaction_ref: p.transaction_ref ?? null,
              collected_by: desk,
            })
            .select()
            .single(),
        ) as PaymentRecord;
        put('payments', row);
        return row;
      },

      updateInquiryStatus: async (id, status) => {
        const inq = find('inquiries', id) as Inquiry | undefined;
        const row = check(
          await db()
            .from('inquiries')
            .update({ status, ...(status !== 'New' && !inq?.assigned_to ? { assigned_to: desk } : {}) })
            .eq('id', id)
            .select()
            .single(),
        ) as Inquiry;
        put('inquiries', row);
      },

      suggestSlot: async (enquiryId, doctorId, date) => {
        const list = check(
          await db().rpc('suggest_enquiry_slot', { p_enquiry_id: enquiryId, p_doctor_id: doctorId ?? null, p_date: date ?? null }),
        ) as SlotSuggestion[];
        return list[0] ?? null;
      },

      confirmEnquiry: async (enquiryId, { doctorId, date, slot, gender }) => {
        const row = check(
          await db().rpc('confirm_booking_enquiry', {
            p_enquiry_id: enquiryId,
            p_handled_by: desk,
            p_doctor_id: doctorId,
            p_date: date,
            p_slot: slot,
            p_gender: gender ?? null,
          }),
        ) as Appointment;
        await refresh(['enquiries', 'appointments', 'patients', 'notifications']);
        return row;
      },

      markEnquiryContacted: async (enquiryId) => {
        const row = check(
          await db()
            .from('booking_enquiries')
            .update({ status: 'Contacted', handled_by: desk })
            .eq('id', enquiryId)
            .eq('status', 'New')
            .select()
            .single(),
        ) as BookingEnquiry;
        put('enquiries', row);
      },

      closeEnquiry: async (enquiryId, reason) => {
        const row = check(
          await db().rpc('close_booking_enquiry', { p_enquiry_id: enquiryId, p_handled_by: desk, p_reason: reason }),
        ) as BookingEnquiry;
        put('enquiries', row);
      },

      replyToSupport: async (ticketId, text) => {
        const ticket = find('supportMessages', ticketId) as SupportMessage | undefined;
        if (!ticket || !text.trim()) return;
        check(await db().rpc('reply_to_support', { p_phone: ticket.phone, p_message: text.trim() }));
        await refresh(['supportMessages']);
      },

      resolveSupport: async (ticketId) => {
        const ticket = find('supportMessages', ticketId) as SupportMessage | undefined;
        if (!ticket) return;
        check(await db().from('support_messages').update({ status: 'Resolved' }).eq('phone', ticket.phone));
        await refresh(['supportMessages']);
      },

      sendMessage: async (patientId, text, appointmentId) => {
        check(await db().rpc('send_patient_message', { p_patient_id: patientId, p_text: text, p_appointment_id: appointmentId ?? null }));
        await refresh(['notifications']);
      },

      sendReminders: async (ids) => {
        const n = check(await db().rpc('send_reminders', { p_appointment_ids: ids })) as number;
        await refresh(['notifications']);
        return n;
      },

      createInvoice: async ({ patientId, items, dueDate, note }) => {
        const row = check(
          await db().rpc('create_invoice', { p_patient_id: patientId, p_items: items, p_due_date: dueDate, p_created_by: desk, p_note: note ?? null }),
        ) as Invoice;
        put('invoices', row);
        return row;
      },

      collectInvoice: async (id, amount, method, ref) => {
        const row = check(
          await db().rpc('collect_invoice_payment', { p_invoice_id: id, p_amount: amount, p_method: method, p_collected_by: desk, p_reference: ref ?? null }),
        ) as PaymentRecord;
        await refresh(['invoices', 'payments']);
        return row;
      },

      cancelInvoice: async (id, reason) => {
        put('invoices', check(await db().rpc('cancel_invoice', { p_invoice_id: id, p_reason: reason })) as Invoice);
      },
    };
  }, [store, ready, loadError, reload, report, notice, desk, put, refresh]);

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
