-- =============================================================================
-- Maya Hospital reception: data and access rules.
--
-- Security model (the browser is never trusted):
--   * Every table has row-level security. Nothing is granted to `anon`
--     except inserting a website inquiry.
--   * Staff must be listed in public.reception_users AND their session must
--     be verified with an authenticator app (JWT claim aal = 'aal2').
--     A password alone (aal1) can read or change nothing.
--   * reception_users can only be changed from the SQL editor (no API policy).
--   * Records are never deleted through the API; payments cannot be edited.
--   * Reference numbers (APT-, MH-, ADM-, REC-) come from sequences, so the
--     browser cannot choose or forge them.
--   * Every insert and update is written to an append-only audit log by a
--     trigger, with the signed-in user's id and email.
--
-- Supersedes 20261114_reception_operations.sql, which was never connected
-- and let any signed-in user read and write everything.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
create table public.reception_users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text not null,
  created_at timestamptz not null default now()
);

comment on table public.reception_users is
  'Who may use the reception desk. Add or remove rows only from the SQL editor.';

-- Reception staff AND signed in with the second factor in this session.
create or replace function private.is_reception()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and exists (
      select 1 from public.reception_users r
      where r.user_id = (select auth.uid())
    );
$$;

revoke all on function private.is_reception() from public;
grant execute on function private.is_reception() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reference number sequences
-- ---------------------------------------------------------------------------
create sequence public.appointment_ref_seq start 9401;
create sequence public.patient_ref_seq start 104;
create sequence public.admission_ref_seq start 81;
create sequence public.receipt_ref_seq start 8291;

-- ---------------------------------------------------------------------------
-- Tables. Names are copied onto each record, so a booking or receipt keeps
-- showing what was true when it was made.
-- ---------------------------------------------------------------------------
create table public.doctors (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique,
  name               text not null,
  degrees            text not null default '',
  short_degrees      text,
  designation        text not null default '',
  department_name    text not null,
  experience         text,
  image              text,
  phone              text,
  consultation_fee   numeric(10, 2) not null default 500 check (consultation_fee >= 0),
  opd_timings        text not null default '10:00 AM - 02:00 PM',
  is_available_today boolean not null default true,
  created_at         timestamptz not null default now()
);

create table public.patients (
  id                 uuid primary key default gen_random_uuid(),
  patient_id_display text not null unique
    default ('MH-' || extract(year from now())::int || '-' || lpad(nextval('public.patient_ref_seq')::text, 4, '0')),
  full_name          text not null check (char_length(full_name) between 1 and 120),
  phone              text not null check (char_length(phone) between 6 and 20),
  email              text check (char_length(email) <= 254),
  gender             text not null check (gender in ('Male', 'Female', 'Other')),
  age                int not null check (age between 0 and 120),
  date_of_birth      date,
  blood_group        text check (char_length(blood_group) <= 5),
  address            text check (char_length(address) <= 300),
  emergency_contact  text check (char_length(emergency_contact) <= 120),
  emergency_phone    text check (char_length(emergency_phone) <= 20),
  total_visits       int not null default 0,
  last_visit_date    date,
  created_at         timestamptz not null default now()
);
create index patients_phone_idx on public.patients (phone);

create table public.appointments (
  id                 uuid primary key default gen_random_uuid(),
  booking_ref        text not null unique default ('APT-' || nextval('public.appointment_ref_seq')),
  patient_id         uuid not null references public.patients (id),
  patient_name       text not null,
  patient_phone      text not null,
  doctor_id          uuid not null references public.doctors (id),
  doctor_name        text not null,
  doctor_image       text,
  department_name    text not null,
  appointment_date   date not null,
  time_slot          text not null check (char_length(time_slot) <= 12),
  consultation_fee   numeric(10, 2) not null check (consultation_fee >= 0),
  appointment_status text not null default 'Confirmed'
    check (appointment_status in ('Pending', 'Confirmed', 'Checked In', 'In Consultation', 'Completed', 'Cancelled', 'No Show', 'Rescheduled')),
  payment_status     text not null default 'Pending'
    check (payment_status in ('Pending', 'Paid', 'Partially Paid', 'Refunded', 'Exempt')),
  payment_method     text check (payment_method in ('Cash', 'UPI', 'Card', 'Online - Razorpay', 'Insurance')),
  checkin_time       timestamptz,
  notes              text check (char_length(notes) <= 1000),
  reschedule_reason  text check (char_length(reschedule_reason) <= 300),
  created_at         timestamptz not null default now()
);
create index appointments_date_idx on public.appointments (appointment_date);
-- One booking per doctor per slot.
create unique index appointments_slot_uidx on public.appointments (doctor_id, appointment_date, time_slot)
  where appointment_status not in ('Cancelled', 'No Show');

create table public.doctor_leaves (
  id                          uuid primary key default gen_random_uuid(),
  doctor_id                   uuid not null references public.doctors (id),
  doctor_name                 text not null,
  department_name             text not null,
  start_date                  date not null,
  end_date                    date not null check (end_date >= start_date),
  reason                      text not null check (char_length(reason) <= 300),
  leave_type                  text not null default 'planned' check (leave_type in ('planned', 'emergency', 'conference', 'sick')),
  status                      text not null default 'approved' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  affected_appointments_count int not null default 0,
  rescheduled_count           int not null default 0,
  created_at                  timestamptz not null default now()
);

create table public.admissions (
  id                      uuid primary key default gen_random_uuid(),
  admission_number        text not null unique
    default ('ADM-' || extract(year from now())::int || '-' || lpad(nextval('public.admission_ref_seq')::text, 3, '0')),
  patient_id              uuid not null references public.patients (id),
  patient_name            text not null,
  patient_phone           text not null,
  attending_doctor_name   text not null,
  department_name         text not null,
  ward_or_room            text not null check (char_length(ward_or_room) between 1 and 80),
  admission_date          timestamptz not null default now(),
  expected_discharge_date date,
  actual_discharge_date   timestamptz,
  admission_status        text not null default 'Admitted' check (admission_status in ('Admitted', 'Discharged', 'Transferred')),
  discharge_notes         text check (char_length(discharge_notes) <= 1000),
  created_at              timestamptz not null default now()
);
-- One patient per bed, and a patient admitted only once at a time.
create unique index admissions_bed_uidx on public.admissions (lower(ward_or_room)) where admission_status = 'Admitted';
create unique index admissions_patient_uidx on public.admissions (patient_id) where admission_status = 'Admitted';

create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  receipt_number  text not null unique default ('REC-' || nextval('public.receipt_ref_seq')),
  appointment_id  uuid references public.appointments (id),
  patient_name    text not null,
  patient_phone   text not null,
  amount          numeric(10, 2) not null check (amount > 0 and amount < 10000000),
  payment_method  text not null check (payment_method in ('Cash', 'UPI', 'Card', 'Online - Razorpay')),
  payment_status  text not null default 'Completed' check (payment_status in ('Completed', 'Pending', 'Failed', 'Refunded')),
  transaction_ref text check (char_length(transaction_ref) <= 80),
  collected_by    text not null,
  payment_date    timestamptz not null default now()
);
create index payments_date_idx on public.payments (payment_date);

create table public.inquiries (
  id           uuid primary key default gen_random_uuid(),
  sender_name  text not null check (char_length(sender_name) between 1 and 120),
  sender_phone text not null check (char_length(sender_phone) between 6 and 20),
  sender_email text check (char_length(sender_email) <= 254),
  category     text not null default 'General' check (char_length(category) <= 80),
  message      text not null check (char_length(message) between 1 and 2000),
  status       text not null default 'New' check (status in ('New', 'Open', 'In Progress', 'Resolved', 'Closed')),
  assigned_to  text,
  created_at   timestamptz not null default now()
);

create table public.support_messages (
  id           uuid primary key default gen_random_uuid(),
  patient_name text not null,
  phone        text not null,
  channel      text not null default 'Portal',
  message      text not null check (char_length(message) between 1 and 2000),
  is_incoming  boolean not null default true,
  status       text not null default 'Open' check (status in ('Open', 'Replied', 'Resolved')),
  created_at   timestamptz not null default now()
);

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  recipient_name  text not null,
  phone_number    text not null,
  template_type   text not null check (template_type in ('appointment_confirmation', 'reminder', 'doctor_reschedule', 'general')),
  message_content text not null check (char_length(message_content) between 1 and 1000),
  -- No WhatsApp provider is connected yet, so messages are recorded as sent.
  delivery_status text not null default 'Sent' check (delivery_status in ('Queued', 'Sent', 'Delivered', 'Read', 'Failed')),
  error_message   text,
  sent_at         timestamptz default now(),
  created_at      timestamptz not null default now()
);

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  actor_email text,
  action      text not null,
  entity_type text not null,
  entity_id   text,
  details     jsonb,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Audit trail: written by the database, not by the page.
-- ---------------------------------------------------------------------------
create or replace function private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, n.value) into changed
    from jsonb_each(to_jsonb(new)) n
    where n.value is distinct from (to_jsonb(old) -> n.key);
  else
    changed := to_jsonb(new);
  end if;

  insert into public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, details)
  values ((select auth.uid()), (select auth.jwt() ->> 'email'), lower(tg_op), tg_table_name, new.id::text, changed);
  return new;
end;
$$;

revoke all on function private.audit_row() from public;

do $$
declare t text;
begin
  foreach t in array array['doctors', 'patients', 'appointments', 'doctor_leaves', 'admissions',
                           'payments', 'inquiries', 'support_messages', 'notifications'] loop
    execute format('create trigger audit_%1$s after insert or update on public.%1$I
                    for each row execute function private.audit_row()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: start from nothing, then grant only what the desk uses.
-- ---------------------------------------------------------------------------
revoke all on public.reception_users, public.doctors, public.patients, public.appointments,
              public.doctor_leaves, public.admissions, public.payments, public.inquiries,
              public.support_messages, public.notifications, public.audit_logs
  from anon, authenticated;
revoke all on sequence public.appointment_ref_seq, public.patient_ref_seq,
                       public.admission_ref_seq, public.receipt_ref_seq
  from anon, authenticated;

grant select on public.reception_users to authenticated;

grant select on public.doctors to authenticated;
grant update (is_available_today) on public.doctors to authenticated;

grant select on public.patients to authenticated;
grant insert (full_name, phone, email, gender, age, date_of_birth, blood_group, address, emergency_contact, emergency_phone)
  on public.patients to authenticated;
grant update (full_name, phone, email, gender, age, date_of_birth, blood_group, address, emergency_contact,
              emergency_phone, total_visits, last_visit_date)
  on public.patients to authenticated;

grant select on public.appointments to authenticated;
grant insert (patient_id, patient_name, patient_phone, doctor_id, doctor_name, doctor_image, department_name,
              appointment_date, time_slot, consultation_fee, notes)
  on public.appointments to authenticated;
grant update (doctor_id, doctor_name, doctor_image, department_name, appointment_date, time_slot, consultation_fee,
              appointment_status, payment_status, payment_method, checkin_time, notes, reschedule_reason)
  on public.appointments to authenticated;

grant select on public.doctor_leaves to authenticated;
grant insert (doctor_id, doctor_name, department_name, start_date, end_date, reason, leave_type, affected_appointments_count)
  on public.doctor_leaves to authenticated;
grant update (status, rescheduled_count) on public.doctor_leaves to authenticated;

grant select on public.admissions to authenticated;
grant insert (patient_id, patient_name, patient_phone, attending_doctor_name, department_name, ward_or_room,
              expected_discharge_date, discharge_notes)
  on public.admissions to authenticated;
grant update (admission_status, actual_discharge_date, discharge_notes) on public.admissions to authenticated;

grant select on public.payments to authenticated;
grant insert (appointment_id, patient_name, patient_phone, amount, payment_method, transaction_ref, collected_by)
  on public.payments to authenticated;

grant select on public.inquiries to authenticated;
grant update (status, assigned_to) on public.inquiries to authenticated;
-- The public website may only submit a new inquiry; it can never read one back.
grant insert (sender_name, sender_phone, sender_email, category, message) on public.inquiries to anon, authenticated;

grant select on public.support_messages to authenticated;
grant insert (patient_name, phone, channel, message, is_incoming, status) on public.support_messages to authenticated;
grant update (status) on public.support_messages to authenticated;

grant select on public.notifications to authenticated;
grant insert (recipient_name, phone_number, template_type, message_content) on public.notifications to authenticated;

grant select on public.audit_logs to authenticated;

grant usage on sequence public.appointment_ref_seq, public.patient_ref_seq,
                        public.admission_ref_seq, public.receipt_ref_seq to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.reception_users  enable row level security;
alter table public.doctors          enable row level security;
alter table public.patients         enable row level security;
alter table public.appointments     enable row level security;
alter table public.doctor_leaves    enable row level security;
alter table public.admissions       enable row level security;
alter table public.payments         enable row level security;
alter table public.inquiries        enable row level security;
alter table public.support_messages enable row level security;
alter table public.notifications    enable row level security;
alter table public.audit_logs       enable row level security;

-- Staff can see only their own staff row, so the sign-in screen can tell a
-- reception account from any other account before asking for the code.
create policy "own staff row" on public.reception_users
  for select to authenticated using (user_id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['doctors', 'patients', 'appointments', 'doctor_leaves', 'admissions',
                           'payments', 'inquiries', 'support_messages', 'notifications', 'audit_logs'] loop
    execute format('create policy "reception read" on public.%I for select to authenticated
                    using ((select private.is_reception()))', t);
  end loop;
  foreach t in array array['patients', 'appointments', 'doctor_leaves', 'admissions',
                           'payments', 'support_messages', 'notifications'] loop
    execute format('create policy "reception insert" on public.%I for insert to authenticated
                    with check ((select private.is_reception()))', t);
  end loop;
  foreach t in array array['doctors', 'patients', 'appointments', 'doctor_leaves', 'admissions',
                           'inquiries', 'support_messages'] loop
    execute format('create policy "reception update" on public.%I for update to authenticated
                    using ((select private.is_reception())) with check ((select private.is_reception()))', t);
  end loop;
end $$;

create policy "website submits new inquiries" on public.inquiries
  for insert to anon, authenticated with check (status = 'New' and assigned_to is null);

-- ---------------------------------------------------------------------------
-- Multi-step desk actions. SECURITY INVOKER: they run with the caller's
-- rights, so every policy above still applies; each is one transaction.
-- ---------------------------------------------------------------------------

-- Collect a booking's fee and issue the receipt.
create or replace function public.collect_appointment_payment(p_appointment_id uuid, p_method text, p_collected_by text)
returns public.payments
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.appointments;
  r public.payments;
begin
  update public.appointments
     set payment_status = 'Paid', payment_method = p_method
   where id = p_appointment_id and payment_status in ('Pending', 'Partially Paid')
  returning * into a;
  if not found then
    raise exception 'This booking has no fee left to collect.' using errcode = 'P0001';
  end if;

  insert into public.payments (appointment_id, patient_name, patient_phone, amount, payment_method, transaction_ref, collected_by)
  values (a.id, a.patient_name, a.patient_phone, a.consultation_fee, p_method,
          upper(replace(p_method, 'Online - Razorpay', 'Online')) || '-' || right(extract(epoch from now())::bigint::text, 6),
          p_collected_by)
  returning * into r;
  return r;
end;
$$;

-- Move a booking to another doctor, day or slot, and queue the patient's message.
create or replace function public.reschedule_appointment(
  p_appointment_id uuid, p_doctor_id uuid, p_date date, p_slot text, p_reason text, p_message text)
returns public.appointments
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.appointments;
  d public.doctors;
  moved public.appointments;
begin
  select * into a from public.appointments where id = p_appointment_id;
  select * into d from public.doctors where id = p_doctor_id;
  if a.id is null or d.id is null then
    raise exception 'Booking or doctor not found.' using errcode = 'P0001';
  end if;

  update public.appointments
     set doctor_id = d.id, doctor_name = d.name, doctor_image = d.image, department_name = d.department_name,
         consultation_fee = case when payment_status = 'Paid' then consultation_fee else d.consultation_fee end,
         appointment_date = p_date, time_slot = p_slot,
         appointment_status = 'Rescheduled', reschedule_reason = p_reason
   where id = a.id
  returning * into moved;

  update public.doctor_leaves
     set rescheduled_count = rescheduled_count + 1
   where doctor_id = a.doctor_id and status = 'approved'
     and a.appointment_date between start_date and end_date;

  insert into public.notifications (recipient_name, phone_number, template_type, message_content)
  values (a.patient_name, a.patient_phone, 'doctor_reschedule', p_message);
  return moved;
end;
$$;

create or replace function public.cancel_appointment(p_appointment_id uuid, p_reason text, p_message text)
returns public.appointments
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.appointments;
begin
  update public.appointments
     set appointment_status = 'Cancelled',
         notes = concat_ws(' · ', nullif(notes, ''), 'Cancelled: ' || p_reason)
   where id = p_appointment_id and appointment_status not in ('Cancelled', 'Completed')
  returning * into a;
  if not found then
    raise exception 'This booking cannot be cancelled.' using errcode = 'P0001';
  end if;

  insert into public.notifications (recipient_name, phone_number, template_type, message_content)
  values (a.patient_name, a.patient_phone, 'general', p_message);
  return a;
end;
$$;

-- Mark a doctor absent today and record how many bookings it affects.
create or replace function public.record_doctor_absence(p_doctor_id uuid, p_reason text, p_leave_type text)
returns public.doctor_leaves
language plpgsql
security invoker
set search_path = ''
as $$
declare
  d public.doctors;
  l public.doctor_leaves;
  affected int;
begin
  update public.doctors set is_available_today = false where id = p_doctor_id returning * into d;
  if not found then
    raise exception 'Doctor not found.' using errcode = 'P0001';
  end if;

  select count(*) into affected from public.appointments
   where doctor_id = d.id and appointment_date = current_date
     and appointment_status not in ('Cancelled', 'Completed', 'No Show', 'Rescheduled');

  insert into public.doctor_leaves (doctor_id, doctor_name, department_name, start_date, end_date, reason, leave_type, affected_appointments_count)
  values (d.id, d.name, d.department_name, current_date, current_date, p_reason, p_leave_type, affected)
  returning * into l;
  return l;
end;
$$;

create or replace function public.mark_doctor_present(p_doctor_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.doctors set is_available_today = true where id = p_doctor_id;
  update public.doctor_leaves set status = 'cancelled'
   where doctor_id = p_doctor_id and status = 'approved' and current_date between start_date and end_date;
end;
$$;

-- Reply to a patient: the open messages in the thread become "Replied".
create or replace function public.reply_to_support(p_phone text, p_message text)
returns public.support_messages
language plpgsql
security invoker
set search_path = ''
as $$
declare
  first_msg public.support_messages;
  r public.support_messages;
begin
  select * into first_msg from public.support_messages where phone = p_phone order by created_at limit 1;
  if first_msg.id is null then
    raise exception 'Conversation not found.' using errcode = 'P0001';
  end if;

  update public.support_messages set status = 'Replied' where phone = p_phone and status = 'Open';
  insert into public.support_messages (patient_name, phone, channel, message, is_incoming, status)
  values (first_msg.patient_name, first_msg.phone, first_msg.channel, p_message, false, 'Replied')
  returning * into r;
  return r;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.collect_appointment_payment(uuid, text, text)',
    'public.reschedule_appointment(uuid, uuid, date, text, text, text)',
    'public.cancel_appointment(uuid, text, text)',
    'public.record_doctor_absence(uuid, text, text)',
    'public.mark_doctor_present(uuid)',
    'public.reply_to_support(text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
