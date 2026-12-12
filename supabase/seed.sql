-- Demo data for LOCAL development only (`supabase db reset` loads it).
-- Never run this on the production project. Dates are relative to today.
-- Staff accounts are not seeded: create them as described in README.md.

insert into public.doctors (id, slug, name, degrees, short_degrees, designation, department_name, experience, phone, consultation_fee, opd_timings, is_available_today) values
  ('817036bc-76d0-553b-9577-31d179c3e46b', 'dr-s-k-sharma', 'Dr. S. K. Sharma', 'MBBS, MD (Medicine)', 'MD (Med)', 'Senior Consultant Physician & Diabetologist', 'General Medicine & Diabetes', '18+ Years', '+91 9839752108', 500, '09:00 AM - 02:00 PM', true),
  ('5dc97bf1-c943-5edf-8bc4-b869ca0fb8a6', 'dr-anita-tripathi', 'Dr. Anita Tripathi', 'MBBS, MS (Obstetrics & Gynaecology)', 'MS (Obs & Gynae)', 'Senior Gynaecologist & Laparoscopic Surgeon', 'Obstetrics & Gynaecology', '14+ Years', '+91 9161103325', 600, '10:00 AM - 03:00 PM', true),
  ('ee462603-d203-5a64-af22-e4b9fee0d60c', 'dr-vikram-singh', 'Dr. Vikram Singh', 'MBBS, MS (Orthopaedics), M.Ch (Ortho)', 'MS, M.Ch (Ortho)', 'Consultant Joint Replacement & Trauma Surgeon', 'Orthopaedics & Joint Replacement', '12+ Years', '+91 7897576583', 600, '10:30 AM - 03:30 PM', false),
  ('c3456f93-5b5e-5876-8529-5a81ab88a0d3', 'dr-rahul-verma', 'Dr. Rahul Verma', 'MBBS, DCH, DNB (Pediatrics)', 'MBBS, DNB (Ped)', 'Consultant Pediatrician & Neonatologist', 'Pediatrics & Neonatal Care', '9+ Years', '+91 9839752108', 450, '09:30 AM - 01:30 PM', true),
  ('dbc45b29-b34e-5938-8e93-b2a93781987f', 'dr-priya-mishra', 'Dr. Priya Mishra', 'BDS, MDS (Oral & Maxillofacial Surgery)', 'MDS', 'Consultant Dental & Maxillofacial Surgeon', 'Dental Surgery & Implantology', '8+ Years', '+91 9161103325', 400, '11:00 AM - 04:00 PM', true);

insert into public.patients (id, patient_id_display, full_name, phone, email, gender, age, blood_group, address, emergency_contact, emergency_phone, total_visits, last_visit_date, created_at) values
  ('e3715b00-606c-5093-b91f-2d9d5fd49043', 'MH-2026-0104', 'Rajeshwar Pratap Singh', '+91 9415123456', 'rajeshwar.singh@gmail.com', 'Male', 58, 'B+', 'Mohalla Kazi Tola, Lakhimpur Kheri, UP', 'Amit Singh (Son)', '+91 9415123457', 5, current_date + 0, (current_date + -274 + time '10:00:00')::timestamptz),
  ('4d0cba06-7f0f-51e0-bbbd-6f13082ca299', 'MH-2026-0105', 'Sunita Devi', '+91 9838112233', null, 'Female', 34, 'O+', 'Village Meerpur, Lakhimpur, UP', 'Ramesh Kumar (Husband)', '+91 9838112234', 3, current_date + 0, (current_date + -174 + time '11:30:00')::timestamptz),
  ('a4c1ec26-dbdf-5d64-8552-8ee4efa02469', 'MH-2026-0106', 'Mohammad Farooq', '+91 9919887766', null, 'Male', 46, 'A+', 'Civil Lines, Lakhimpur, UP', 'Ayesha Begum (Wife)', '+91 9919887765', 2, current_date + 0, (current_date + -97 + time '09:15:00')::timestamptz),
  ('34f2b922-a515-598f-a4ca-9305299e49f2', 'MH-2026-0107', 'Aarav Gupta', '+91 9793445566', null, 'Male', 6, 'AB+', 'Station Road, Gola Gokaran Nath, UP', 'Deepak Gupta (Father)', '+91 9793445566', 1, current_date + 0, (current_date + -4 + time '14:20:00')::timestamptz),
  ('9bb9c20c-3f55-5e41-858c-92fe2e58918d', 'MH-2026-0108', 'Pooja Tiwari', '+91 9125667788', null, 'Female', 28, 'O-', 'Mela Maidan Road, Lakhimpur, UP', 'Vinay Tiwari (Husband)', '+91 9125667789', 4, current_date + 0, (current_date + -237 + time '16:00:00')::timestamptz),
  ('9635270e-4ad8-52a9-960d-69b4fc4d8ee9', 'MH-2026-9005', 'Ramesh Chandra Verma', '+91 9415099887', null, 'Male', 60, null, null, null, null, 1, null, (current_date + -2 + time '14:00:00')::timestamptz),
  ('9555ff27-12bd-51c5-b407-1e34df86d2e6', 'MH-2026-9006', 'Rekha Devi', '+91 9839443322', null, 'Female', 31, null, null, null, null, 1, null, (current_date + -1 + time '09:30:00')::timestamptz);

insert into public.appointments (id, booking_ref, patient_id, patient_name, patient_phone, doctor_id, doctor_name, department_name, appointment_date, time_slot, consultation_fee, appointment_status, payment_status, payment_method, checkin_time, notes, created_at) values
  ('50bbd469-67b7-5a5d-bdf3-3c2235fbbc94', 'APT-9401', 'e3715b00-606c-5093-b91f-2d9d5fd49043', 'Rajeshwar Pratap Singh', '+91 9415123456', '817036bc-76d0-553b-9577-31d179c3e46b', 'Dr. S. K. Sharma', 'General Medicine & Diabetes', current_date + 0, '09:30 AM', 500, 'Checked In', 'Paid', 'Cash', (current_date + 0 + time '09:18:00')::timestamptz, 'Follow-up on HbA1c diabetic profile and hypertension.', (current_date + -1 + time '16:00:00')::timestamptz),
  ('adff9aed-4b0c-57ec-9393-f53f0716870d', 'APT-9402', '4d0cba06-7f0f-51e0-bbbd-6f13082ca299', 'Sunita Devi', '+91 9838112233', '5dc97bf1-c943-5edf-8bc4-b869ca0fb8a6', 'Dr. Anita Tripathi', 'Obstetrics & Gynaecology', current_date + 0, '10:15 AM', 600, 'Confirmed', 'Paid', 'UPI', null, 'Antenatal 28-week ultrasound review & routine checkup.', (current_date + -1 + time '17:30:00')::timestamptz),
  ('d9f89dc4-4dd7-5642-a8b5-ae7420642f63', 'APT-9403', 'a4c1ec26-dbdf-5d64-8552-8ee4efa02469', 'Mohammad Farooq', '+91 9919887766', 'ee462603-d203-5a64-af22-e4b9fee0d60c', 'Dr. Vikram Singh', 'Orthopaedics & Joint Replacement', current_date + 0, '11:00 AM', 600, 'Confirmed', 'Pending', null, null, 'Severe knee osteoarthritis pain; doctor on leave - NEEDS RESCHEDULING.', (current_date + -2 + time '11:00:00')::timestamptz),
  ('c40258db-c7ce-5633-b4a8-9e76977a019c', 'APT-9404', '34f2b922-a515-598f-a4ca-9305299e49f2', 'Aarav Gupta', '+91 9793445566', 'c3456f93-5b5e-5876-8529-5a81ab88a0d3', 'Dr. Rahul Verma', 'Pediatrics & Neonatal Care', current_date + 0, '11:30 AM', 450, 'Pending', 'Pending', null, null, 'Viral fever, throat infection.', (current_date + 0 + time '08:00:00')::timestamptz),
  ('e5008303-739a-594d-be60-62c10fa73a73', 'APT-9405', '9bb9c20c-3f55-5e41-858c-92fe2e58918d', 'Pooja Tiwari', '+91 9125667788', 'dbc45b29-b34e-5938-8e93-b2a93781987f', 'Dr. Priya Mishra', 'Dental Surgery & Implantology', current_date + 0, '12:00 PM', 400, 'Confirmed', 'Paid', 'UPI', null, 'Toothache lower molar wisdom extraction consultation.', (current_date + 0 + time '08:30:00')::timestamptz);

insert into public.doctor_leaves (id, doctor_id, doctor_name, department_name, start_date, end_date, reason, leave_type, status, affected_appointments_count, rescheduled_count, created_at) values
  ('3e95cc0e-09cb-5638-ab83-896ca8208c4a', 'ee462603-d203-5a64-af22-e4b9fee0d60c', 'Dr. Vikram Singh', 'Orthopaedics & Joint Replacement', current_date + 0, current_date + 0, 'Emergency family travel outside district', 'emergency', 'approved', 1, 0, (current_date + 0 + time '07:15:00')::timestamptz);

insert into public.admissions (id, admission_number, patient_id, patient_name, patient_phone, attending_doctor_name, department_name, ward_or_room, admission_date, expected_discharge_date, admission_status, discharge_notes) values
  ('71552785-fb6b-507f-8c57-3ee9847901d1', 'ADM-2026-081', '9635270e-4ad8-52a9-960d-69b4fc4d8ee9', 'Ramesh Chandra Verma', '+91 9415099887', 'Dr. S. K. Sharma', 'General Medicine', 'ICU Bed 03', (current_date + -2 + time '14:00:00')::timestamptz, (current_date + 2 + time '12:00:00')::timestamptz, 'Admitted', 'Under observation for acute diabetic ketoacidosis stabilization.'),
  ('5f65a7c6-aec3-5a65-87ad-943f92fb46c5', 'ADM-2026-082', '9555ff27-12bd-51c5-b407-1e34df86d2e6', 'Rekha Devi', '+91 9839443322', 'Dr. Anita Tripathi', 'Obstetrics & Gynaecology', 'Maternity Ward Bed 07', (current_date + -1 + time '09:30:00')::timestamptz, (current_date + 1 + time '10:00:00')::timestamptz, 'Admitted', 'Post-delivery maternal monitoring.');

insert into public.payments (id, receipt_number, appointment_id, patient_name, patient_phone, amount, payment_method, payment_status, transaction_ref, collected_by, payment_date) values
  ('d15a2c6e-e5a8-5aaf-aac2-ff7af8435a2e', 'REC-8291', '50bbd469-67b7-5a5d-bdf3-3c2235fbbc94', 'Rajeshwar Pratap Singh', '+91 9415123456', 500, 'Cash', 'Completed', 'CASH-OPD-101', 'Reception desk', (current_date + 0 + time '09:20:00')::timestamptz),
  ('e0bdee33-e981-513b-ac50-b73b4a78aaae', 'REC-8292', 'adff9aed-4b0c-57ec-9393-f53f0716870d', 'Sunita Devi', '+91 9838112233', 600, 'UPI', 'Completed', 'UPI-9823481239', 'Reception desk', (current_date + 0 + time '09:45:00')::timestamptz),
  ('35ec8f0b-4673-5661-9800-140965b0499a', 'REC-8293', 'e5008303-739a-594d-be60-62c10fa73a73', 'Pooja Tiwari', '+91 9125667788', 400, 'UPI', 'Completed', 'UPI-9832109841', 'Reception desk', (current_date + 0 + time '09:50:00')::timestamptz);

insert into public.inquiries (id, sender_name, sender_phone, sender_email, category, message, status, assigned_to, created_at) values
  ('693307f2-1442-52d9-8ded-1758f3d81666', 'Manish Awasthi', '+91 9450321100', 'manish.awasthi@yahoo.com', 'Full Body Health Checkup', 'What is the fasting requirement for the Maya Comprehensive Senior Citizen Health Package?', 'New', null, (current_date + 0 + time '08:10:00')::timestamptz),
  ('7bcec4b9-bc55-5ef5-bc57-5d827f3e169b', 'Kavita Saxena', '+91 9838221199', null, 'Laparoscopic Surgery', 'Need consultation regarding gall bladder stone laparoscopic surgery cost and cashless TPA insurance tie-ups.', 'In Progress', 'Reception (OPD Desk)', (current_date + 0 + time '08:45:00')::timestamptz);

insert into public.support_messages (id, patient_name, phone, channel, message, is_incoming, status, created_at) values
  ('90967063-743d-507a-bcbb-f0953891e25e', 'Sanjay Kumar', '+91 9919001122', 'Patient Portal', 'Can I get my digital discharge summary and medical bills sent over WhatsApp?', true, 'Open', (current_date + 0 + time '09:05:00')::timestamptz);

insert into public.notifications (id, recipient_name, phone_number, template_type, message_content, delivery_status, sent_at, created_at) values
  ('7bddf9e0-498c-509b-8a79-a0f6cfe1c5fe', 'Rajeshwar Pratap Singh', '+91 9415123456', 'reminder', 'Dear Rajeshwar ji, your appointment with Dr. S. K. Sharma is confirmed for today at 09:30 AM at Maya Hospital. Please arrive 15 minutes before your slot.', 'Delivered', (current_date + 0 + time '08:00:00')::timestamptz, (current_date + 0 + time '08:00:00')::timestamptz),
  ('7b3ff2b5-0ad5-5e40-bb41-d696c1bfc578', 'Mohammad Farooq', '+91 9919887766', 'doctor_reschedule', 'Important notice from Maya Hospital: Dr. Vikram Singh is unavailable today due to emergency. Our reception desk will contact you to reschedule your slot.', 'Sent', (current_date + 0 + time '08:30:00')::timestamptz, (current_date + 0 + time '08:30:00')::timestamptz);

select setval('public.appointment_ref_seq', 9405);
select setval('public.patient_ref_seq', 108);
select setval('public.admission_ref_seq', 82);
select setval('public.receipt_ref_seq', 8293);

-- The demo doctors sit every day in the hours shown on their card.
insert into public.doctor_schedules (doctor_id, weekday, start_time, end_time)
select d.id, day, split_part(d.opd_timings, ' - ', 1)::time, split_part(d.opd_timings, ' - ', 2)::time
from public.doctors d cross join generate_series(0, 6) as day
where d.department_slug is null;
