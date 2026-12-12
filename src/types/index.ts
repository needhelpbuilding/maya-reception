/** Hours on one weekday (0 = Sunday); `weeks_of_month` null = every week. */
export interface DoctorSchedule {
  weekday: number;
  weeks_of_month: number[] | null;
  start_time: string;
  end_time: string;
  slot_minutes: number;
}

export interface Doctor {
  id: string;
  slug: string;
  name: string;
  degrees: string;
  short_degrees?: string;
  designation: string;
  department_slug?: string;
  department_name: string;
  experience?: string;
  image?: string;
  phone?: string;
  consultation_fee: number;
  opd_timings: string;
  schedules?: DoctorSchedule[];
  is_available_today: boolean;
}

export interface Patient {
  id: string;
  patient_id_display: string;
  full_name: string;
  phone: string;
  email?: string;
  gender: 'Male' | 'Female' | 'Other';
  age: number;
  date_of_birth?: string;
  blood_group?: string;
  address?: string;
  emergency_contact?: string;
  emergency_phone?: string;
  /** The language and channels the patient chose for messages. */
  language: 'en' | 'hi';
  notify_whatsapp: boolean;
  notify_email: boolean;
  total_visits: number;
  last_visit_date?: string;
  created_at: string;
}

export type AppointmentStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Checked In'
  | 'In Consultation'
  | 'Completed'
  | 'Cancelled'
  | 'No Show'
  | 'Rescheduled';

export type PaymentStatus = 'Pending' | 'Paid' | 'Partially Paid' | 'Refunded' | 'Exempt';

export interface Appointment {
  id: string;
  booking_ref: string;
  patient_id: string;
  patient_name: string;
  patient_phone: string;
  doctor_id: string;
  doctor_name: string;
  doctor_image?: string;
  department_name: string;
  appointment_date: string;
  time_slot: string;
  consultation_fee: number;
  appointment_status: AppointmentStatus;
  payment_status: PaymentStatus;
  payment_method?: 'Cash' | 'UPI' | 'Card' | 'Online - Razorpay' | 'Insurance';
  checkin_time?: string;
  notes?: string;
  reschedule_reason?: string;
  created_at: string;
}

export interface DoctorLeave {
  id: string;
  doctor_id: string;
  doctor_name: string;
  department_name: string;
  start_date: string;
  end_date: string;
  reason: string;
  leave_type: 'planned' | 'emergency' | 'conference' | 'sick';
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  affected_appointments_count: number;
  rescheduled_count: number;
  created_at: string;
}

export interface Admission {
  id: string;
  admission_number: string;
  patient_id: string;
  patient_name: string;
  patient_phone: string;
  attending_doctor_name: string;
  department_name: string;
  ward_or_room: string;
  admission_date: string;
  expected_discharge_date?: string;
  actual_discharge_date?: string;
  admission_status: 'Admitted' | 'Discharged' | 'Transferred';
  discharge_notes?: string;
}

export interface PaymentRecord {
  id: string;
  receipt_number: string;
  appointment_id?: string;
  patient_name: string;
  patient_phone: string;
  amount: number;
  payment_method: 'Cash' | 'UPI' | 'Card' | 'Online - Razorpay';
  payment_status: 'Completed' | 'Pending' | 'Failed' | 'Refunded';
  transaction_ref?: string;
  collected_by: string;
  payment_date: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  patient_id: string;
  admission_id?: string;
  patient_name: string;
  patient_phone: string;
  items: { label: string; amount: number }[];
  total: number;
  amount_paid: number;
  status: 'Unpaid' | 'Partly paid' | 'Paid' | 'Cancelled';
  due_date: string;
  note?: string;
  created_by: string;
  created_at: string;
}

export interface Inquiry {
  id: string;
  sender_name: string;
  sender_phone: string;
  sender_email?: string;
  category: string;
  message: string;
  status: 'New' | 'Open' | 'In Progress' | 'Resolved' | 'Closed';
  assigned_to?: string;
  created_at: string;
}

/** A booking request sent from the hospital website. */
export interface BookingEnquiry {
  id: string;
  enquiry_ref: string;
  patient_name: string;
  phone: string;
  email?: string;
  age: number;
  gender: Patient['gender'] | null;
  booked_for: 'self' | 'other';
  department_slug: string | null;
  concern?: string;
  duration?: string;
  severity?: string;
  preferred_date: string;
  preferred_time: string;
  language: 'en' | 'hi';
  status: 'New' | 'Contacted' | 'Confirmed' | 'Closed';
  handled_by?: string;
  closed_reason?: string;
  appointment_id?: string;
  created_at: string;
}

export interface SlotSuggestion {
  doctor_id: string;
  slot_date: string;
  time_slot: string;
}

export interface SupportMessage {
  id: string;
  patient_name: string;
  phone: string;
  channel: string;
  message: string;
  is_incoming: boolean;
  status: 'Open' | 'Replied' | 'Resolved';
  created_at: string;
}

export interface NotificationRecord {
  id: string;
  recipient_name: string;
  channel: 'whatsapp' | 'email';
  phone_number: string | null;
  email_address: string | null;
  /** One of message_events, such as 'bill_created'. */
  template_type: string;
  error_message?: string;
  message_content: string;
  delivery_status: 'Queued' | 'Sent' | 'Delivered' | 'Read' | 'Failed';
  sent_at?: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id?: string;
  details?: Record<string, unknown>;
  created_at: string;
}
