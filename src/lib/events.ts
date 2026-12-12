// What each message event is called at the desk (see message_events).
const LABELS: Record<string, string> = {
  enquiry_received: 'Booking enquiry received',
  patient_welcome: 'New patient',
  appointment_confirmation: 'Booking confirmed',
  reminder: 'Reminder',
  doctor_reschedule: 'Booking moved',
  appointment_cancelled: 'Booking cancelled',
  appointment_missed: 'Visit missed',
  doctor_absent: 'Doctor absent',
  doctor_available: 'Doctor available again',
  bill_created: 'New bill',
  bill_reminder: 'Unpaid bill',
  payment_receipt: 'Payment received',
  admission: 'Admitted',
  discharge: 'Discharged',
  prescription_ready: 'Prescription ready',
  follow_up: 'Follow-up due',
  support_reply: 'Reply from reception',
  general: 'Message from reception',
  doctor_day: 'Doctor’s list for the day',
  doctor_new_booking: 'New booking for the doctor',
  leave_decision: 'Leave answer',
  leave_request: 'Leave request',
  founder_summary: 'Evening summary',
};

export const eventLabel = (event: string) => LABELS[event] ?? event.replace(/_/g, ' ');
