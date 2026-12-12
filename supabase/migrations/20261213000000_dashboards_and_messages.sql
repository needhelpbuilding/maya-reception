-- =============================================================================
-- Maya Hospital: founder, doctor and patient dashboards, bills, prescriptions,
-- and WhatsApp + email messages for every event.
--
-- Messages are queued by triggers, so it does not matter which app made the
-- change: a booking moved by reception, a doctor or a patient always tells the
-- same people. Text lives in message_templates (English and Hindi); the
-- founder can switch an event off. Nothing is marked 'Sent' until the sender
-- (supabase/functions/send-messages) has handed it to WhatsApp or email.
--
-- Who can see clinical notes: the doctor who wrote them and the patient.
-- Reception, the founder and the audit log never receive their contents.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Contact choices
-- ---------------------------------------------------------------------------
alter table public.patients
  add column language text not null default 'en' check (language in ('en', 'hi')),
  add column notify_whatsapp boolean not null default true,
  add column notify_email boolean not null default true;
grant insert (language, notify_whatsapp, notify_email) on public.patients to authenticated;
grant update (language, notify_whatsapp, notify_email) on public.patients to authenticated;
create index patients_phone10_idx on public.patients (right(regexp_replace(phone, '\D', '', 'g'), 10));

-- Where a doctor or founder gets their own messages. doctors.phone is the
-- booking desk's number, so it is never used for this.
alter table public.staff_roles
  add column phone text check (phone ~ '^[6-9][0-9]{9}$'),
  add column email text check (char_length(email) <= 254 and email like '%_@_%'),
  add column notify_whatsapp boolean not null default true,
  add column notify_email boolean not null default true;
grant update (phone, email, notify_whatsapp, notify_email) on public.staff_roles to authenticated;
create policy "own contact details" on public.staff_roles for update to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2')
  with check (user_id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2');

create table public.app_settings (
  key        text primary key,
  value      text check (char_length(value) <= 300),
  updated_at timestamptz not null default now()
);
-- Where patients sign in. Until it is set, the "your dashboard" message is not
-- queued, because its link would go nowhere.
insert into public.app_settings (key, value) values ('patient_app_url', null);

-- ---------------------------------------------------------------------------
-- What is sent, and in which words
-- ---------------------------------------------------------------------------
create table public.message_events (
  event      text primary key,
  label      text not null,
  audience   text not null check (audience in ('patient', 'doctor', 'founder')),
  enabled    boolean not null default true,
  sort_order int not null
);

create table public.message_templates (
  event    text not null references public.message_events (event) on delete cascade,
  language text not null check (language in ('en', 'hi')),
  subject  text not null,
  -- {{1}}, {{2}}… are filled in order; the same text is approved in WhatsApp Manager.
  body     text not null,
  primary key (event, language)
);

insert into public.message_events (event, label, audience, sort_order) values
  ('enquiry_received',         'Booking enquiry received',          'patient', 10),
  ('patient_welcome',          'New patient and their dashboard',   'patient', 20),
  ('appointment_confirmation', 'Booking confirmed',                 'patient', 30),
  ('reminder',                 'Reminder the evening before',       'patient', 40),
  ('doctor_reschedule',        'Booking moved',                     'patient', 50),
  ('appointment_cancelled',    'Booking cancelled',                 'patient', 60),
  ('appointment_missed',       'Visit missed',                      'patient', 70),
  ('doctor_absent',            'Doctor absent',                     'patient', 80),
  ('doctor_available',         'Doctor available again',            'patient', 90),
  ('bill_created',             'New bill',                          'patient', 100),
  ('bill_reminder',            'Unpaid bill reminder',              'patient', 110),
  ('payment_receipt',          'Payment received',                  'patient', 120),
  ('admission',                'Admitted',                          'patient', 130),
  ('discharge',                'Discharged',                        'patient', 140),
  ('prescription_ready',       'Prescription ready',                'patient', 150),
  ('follow_up',                'Follow-up visit due',               'patient', 160),
  ('support_reply',            'Reply from reception',              'patient', 170),
  ('general',                  'Message written by reception',      'patient', 180),
  ('doctor_day',               'Morning list of visits',            'doctor',  200),
  ('doctor_new_booking',       'New booking for today',             'doctor',  210),
  ('leave_decision',           'Leave approved or declined',        'doctor',  220),
  ('leave_request',            'Doctor asks for leave',             'founder', 300),
  ('founder_summary',          'Evening summary',                   'founder', 310);

insert into public.message_templates (event, language, subject, body) values
  ('enquiry_received', 'en', 'We have your booking enquiry',
   'Maya Hospital: your booking enquiry {{1}} has been conveyed to our reception. We will reach out to you shortly. In an emergency, call +91 9839752108.'),
  ('enquiry_received', 'hi', 'आपकी बुकिंग पूछताछ मिल गई है',
   'माया हॉस्पिटल: आपकी बुकिंग पूछताछ {{1}} हमें मिल गई है। हम जल्द ही आपसे संपर्क करेंगे। आपात स्थिति में +91 9839752108 पर कॉल करें।'),
  ('patient_welcome', 'en', 'Your Maya Hospital dashboard',
   'Welcome to Maya Hospital, {{1}}. Your patient ID is {{2}}. See your visits, bills and prescriptions at {{3}} and sign in with this mobile number.'),
  ('patient_welcome', 'hi', 'आपका माया हॉस्पिटल डैशबोर्ड',
   'माया हॉस्पिटल में आपका स्वागत है, {{1}}। आपकी मरीज़ आईडी {{2}} है। अपनी विज़िट, बिल और पर्चे {{3}} पर देखें। इसी मोबाइल नंबर से साइन इन करें।'),
  ('appointment_confirmation', 'en', 'Your appointment is confirmed',
   'Maya Hospital: your appointment {{1}} is confirmed with {{2}} on {{3}} at {{4}}. Please arrive 15 minutes early.'),
  ('appointment_confirmation', 'hi', 'आपका अपॉइंटमेंट पक्का हो गया है',
   'माया हॉस्पिटल: आपका अपॉइंटमेंट {{1}} पक्का हो गया है। {{2}}, {{3}}, {{4}}। कृपया 15 मिनट पहले पहुँचें।'),
  ('reminder', 'en', 'Reminder: your appointment',
   'Maya Hospital reminder: your appointment {{1}} with {{2}} is on {{3}} at {{4}}. Please arrive 15 minutes early and bring your earlier reports.'),
  ('reminder', 'hi', 'याद दिलाना: आपका अपॉइंटमेंट',
   'माया हॉस्पिटल: आपका अपॉइंटमेंट {{1}} {{2}} के साथ {{3}} को {{4}} पर है। कृपया 15 मिनट पहले पहुँचें और पुरानी रिपोर्ट साथ लाएँ।'),
  ('doctor_reschedule', 'en', 'Your appointment has a new time',
   'Maya Hospital: your appointment {{1}} has moved. It is now with {{2}} on {{3}} at {{4}}. If this does not suit you, call +91 9161103325.'),
  ('doctor_reschedule', 'hi', 'आपके अपॉइंटमेंट का समय बदल गया है',
   'माया हॉस्पिटल: आपके अपॉइंटमेंट {{1}} का समय बदल गया है। अब यह {{2}} के साथ {{3}} को {{4}} पर है। समय ठीक न हो तो +91 9161103325 पर कॉल करें।'),
  ('appointment_cancelled', 'en', 'Your appointment is cancelled',
   'Maya Hospital: your appointment {{1}} with {{2}} on {{3}} has been cancelled. To book again, call +91 9161103325.'),
  ('appointment_cancelled', 'hi', 'आपका अपॉइंटमेंट रद्द हो गया है',
   'माया हॉस्पिटल: {{2}} के साथ {{3}} का आपका अपॉइंटमेंट {{1}} रद्द हो गया है। दोबारा बुक करने के लिए +91 9161103325 पर कॉल करें।'),
  ('appointment_missed', 'en', 'We missed you today',
   'Maya Hospital: we missed you at your appointment {{1}} with {{2}}. To pick a new time, call +91 9161103325.'),
  ('appointment_missed', 'hi', 'आप आज नहीं आ पाए',
   'माया हॉस्पिटल: आप {{2}} के साथ अपने अपॉइंटमेंट {{1}} पर नहीं आ पाए। नया समय लेने के लिए +91 9161103325 पर कॉल करें।'),
  ('doctor_absent', 'en', 'Your doctor is not available',
   'Maya Hospital: {{2}} is not available on {{3}}, so your appointment {{1}} cannot go ahead as planned. Reception will contact you with a new time. You can also call +91 9161103325.'),
  ('doctor_absent', 'hi', 'आपके डॉक्टर उपलब्ध नहीं हैं',
   'माया हॉस्पिटल: {{2}} {{3}} को उपलब्ध नहीं हैं, इसलिए आपका अपॉइंटमेंट {{1}} तय समय पर नहीं हो पाएगा। रिसेप्शन नए समय के लिए आपसे संपर्क करेगा। आप +91 9161103325 पर भी कॉल कर सकते हैं।'),
  ('doctor_available', 'en', 'Your doctor is available again',
   'Maya Hospital: {{2}} is available again, so your appointment {{1}} on {{3}} at {{4}} will go ahead.'),
  ('doctor_available', 'hi', 'आपके डॉक्टर अब उपलब्ध हैं',
   'माया हॉस्पिटल: {{2}} अब उपलब्ध हैं। आपका अपॉइंटमेंट {{1}} {{3}} को {{4}} पर ही होगा।'),
  ('bill_created', 'en', 'Your bill from Maya Hospital',
   'Maya Hospital: bill {{1}} for {{2}} is ready. Please pay at the hospital by {{3}}. Questions? Call +91 9161103325.'),
  ('bill_created', 'hi', 'माया हॉस्पिटल का आपका बिल',
   'माया हॉस्पिटल: आपका बिल {{1}} तैयार है। राशि {{2}} है। कृपया {{3}} तक अस्पताल में भुगतान करें। सवाल हो तो +91 9161103325 पर कॉल करें।'),
  ('bill_reminder', 'en', 'Reminder: bill not yet paid',
   'Maya Hospital reminder: {{2}} is still to be paid on bill {{1}}, which was due on {{3}}. Please pay at the hospital. If you have paid, call +91 9161103325.'),
  ('bill_reminder', 'hi', 'याद दिलाना: बिल बाकी है',
   'माया हॉस्पिटल: बिल {{1}} पर {{2}} बाकी है। भुगतान की तारीख़ {{3}} थी। कृपया अस्पताल में भुगतान करें। भुगतान कर दिया हो तो +91 9161103325 पर कॉल करें।'),
  ('payment_receipt', 'en', 'Payment received',
   'Maya Hospital: we received {{1}}. Your receipt number is {{2}}. Thank you.'),
  ('payment_receipt', 'hi', 'भुगतान मिल गया',
   'माया हॉस्पिटल: हमें {{1}} मिल गए हैं। आपका रसीद नंबर {{2}} है। धन्यवाद।'),
  ('admission', 'en', 'Admission at Maya Hospital',
   'Maya Hospital: {{1}} has been admitted. Admission number {{2}}, {{3}}. For any help, call +91 9839752108.'),
  ('admission', 'hi', 'माया हॉस्पिटल में भर्ती',
   'माया हॉस्पिटल: {{1}} को भर्ती कर लिया गया है। भर्ती नंबर {{2}}, {{3}}। किसी भी मदद के लिए +91 9839752108 पर कॉल करें।'),
  ('discharge', 'en', 'Discharge from Maya Hospital',
   'Maya Hospital: {{1}} has been discharged (admission {{2}}). Please follow the advice on the discharge paper. If anything worries you, call +91 9839752108.'),
  ('discharge', 'hi', 'माया हॉस्पिटल से छुट्टी',
   'माया हॉस्पिटल: {{1}} को छुट्टी मिल गई है (भर्ती {{2}})। कृपया छुट्टी के काग़ज़ पर लिखी सलाह मानें। कोई चिंता हो तो +91 9839752108 पर कॉल करें।'),
  ('prescription_ready', 'en', 'Your prescription is ready',
   'Maya Hospital: the prescription from your visit {{1}} with {{2}} is ready. Sign in to your Maya Hospital dashboard to see it.'),
  ('prescription_ready', 'hi', 'आपका पर्चा तैयार है',
   'माया हॉस्पिटल: {{2}} के साथ आपकी विज़िट {{1}} का पर्चा तैयार है। देखने के लिए अपने माया हॉस्पिटल डैशबोर्ड में साइन इन करें।'),
  ('follow_up', 'en', 'Your follow-up visit is due',
   'Maya Hospital: {{1}} asked to see you again around {{2}}. To book, call +91 9161103325.'),
  ('follow_up', 'hi', 'दोबारा दिखाने का समय',
   'माया हॉस्पिटल: {{1}} ने आपको {{2}} के आसपास दोबारा बुलाया है। बुक करने के लिए +91 9161103325 पर कॉल करें।'),
  ('support_reply', 'en', 'Reply from Maya Hospital',
   'Maya Hospital reception replied: {{1}} Reply here if you need more help.'),
  ('support_reply', 'hi', 'माया हॉस्पिटल का जवाब',
   'माया हॉस्पिटल रिसेप्शन का जवाब: {{1}} और मदद चाहिए तो यहीं लिखें।'),
  ('general', 'en', 'Message from Maya Hospital',
   'Message from Maya Hospital: {{1}} Reply here if you need help.'),
  ('general', 'hi', 'माया हॉस्पिटल का संदेश',
   'माया हॉस्पिटल का संदेश: {{1}} मदद चाहिए तो यहीं लिखें।'),
  ('doctor_day', 'en', 'Your visits today',
   'Maya Hospital: you have {{1}} booked for {{2}}. The first is at {{3}}.'),
  ('doctor_new_booking', 'en', 'New booking for today',
   'Maya Hospital: a new visit has been booked with you today at {{1}} ({{2}}).'),
  ('leave_decision', 'en', 'Your leave request',
   'Maya Hospital: your leave from {{1}} to {{2}} has been {{3}}.'),
  ('leave_request', 'en', 'Leave request',
   'Maya Hospital: {{1}} has asked for leave from {{2}} to {{3}}. Open the founder dashboard to answer.'),
  ('founder_summary', 'en', 'Maya Hospital today',
   'Maya Hospital, {{1}}: {{2}} booked, {{3}} completed, {{4}} new patients, {{5}} collected.');

-- ---------------------------------------------------------------------------
-- The queue now carries WhatsApp and email
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column channel text not null default 'whatsapp' check (channel in ('whatsapp', 'email')),
  add column email_address text check (char_length(email_address) <= 254),
  add column subject text check (char_length(subject) <= 200),
  add column patient_id uuid references public.patients (id),
  add column appointment_id uuid references public.appointments (id),
  -- The WhatsApp and email copies of one message share a group.
  add column group_id uuid not null default gen_random_uuid(),
  -- Stops the same reminder from being queued twice.
  add column dedupe_key text unique,
  alter column phone_number drop not null,
  drop constraint notifications_template_type_check,
  add constraint notifications_event_fkey foreign key (template_type) references public.message_events (event),
  add constraint notifications_address_check
    check (case channel when 'whatsapp' then phone_number is not null else email_address is not null end);
create index notifications_patient_idx on public.notifications (patient_id, created_at desc);
create unique index notifications_provider_idx on public.notifications (provider_message_id);
-- Messages are written only by the functions below.
revoke insert, update on public.notifications from authenticated;

create or replace function private.money(p numeric)
returns text language sql immutable set search_path = ''
as $$ select 'Rs ' || trim(to_char(p, case when p = trunc(p) then 'FM99,99,99,990' else 'FM99,99,99,990.00' end)) $$;

create or replace function private.day(p date)
returns text language sql stable set search_path = ''
as $$ select to_char(p, 'FMDD Mon YYYY') $$;

-- Queue one message on the channels the person accepts.
create or replace function private.notify(
  p_event text, p_name text, p_phone text, p_email text, p_params text[],
  p_language text default 'en', p_patient uuid default null, p_appointment uuid default null, p_dedupe text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.message_templates;
  v_body text;
  v_group uuid := gen_random_uuid();
  v_params text[] := '{}';
  v text;
begin
  if not coalesce((select e.enabled from public.message_events e where e.event = p_event), false) then
    return;
  end if;
  select * into t from public.message_templates m
   where m.event = p_event and m.language in (p_language, 'en')
   order by (m.language = p_language) desc limit 1;

  v_body := t.body;
  for i in 1 .. coalesce(array_length(p_params, 1), 0) loop
    v := left(btrim(regexp_replace(coalesce(p_params[i], '-'), '\s+', ' ', 'g')), 600);
    v_params := v_params || v;
    v_body := replace(v_body, '{{' || i || '}}', v);
  end loop;

  if nullif(p_phone, '') is not null then
    insert into public.notifications
      (recipient_name, channel, phone_number, template_type, subject, message_content, template_params, language, patient_id, appointment_id, group_id, dedupe_key)
    values (p_name, 'whatsapp', p_phone, p_event, t.subject, left(v_body, 1000), to_jsonb(v_params), t.language, p_patient, p_appointment, v_group, p_dedupe || ':whatsapp')
    on conflict (dedupe_key) do nothing;
  end if;
  if nullif(p_email, '') is not null then
    insert into public.notifications
      (recipient_name, channel, email_address, template_type, subject, message_content, template_params, language, patient_id, appointment_id, group_id, dedupe_key)
    values (p_name, 'email', p_email, p_event, t.subject, left(v_body, 1000), to_jsonb(v_params), t.language, p_patient, p_appointment, v_group, p_dedupe || ':email')
    on conflict (dedupe_key) do nothing;
  end if;
end;
$$;

create or replace function private.notify_patient(
  p_event text, p_patient uuid, p_params text[], p_appointment uuid default null, p_dedupe text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare p public.patients;
begin
  select * into p from public.patients where id = p_patient;
  if found then
    perform private.notify(p_event, p.full_name,
      case when p.notify_whatsapp then p.phone end, case when p.notify_email then p.email end,
      p_params, p.language, p.id, p_appointment, p_dedupe);
  end if;
end;
$$;

-- Doctors and founders who have saved a number or email for themselves.
create or replace function private.notify_staff(
  p_event text, p_role text, p_doctor uuid, p_params text[], p_dedupe text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare s record;
begin
  for s in
    select r.*, coalesce(d.name, 'Founder') as name
    from public.staff_roles r left join public.doctors d on d.id = r.doctor_id
    where r.role = p_role and (p_doctor is null or r.doctor_id = p_doctor)
  loop
    perform private.notify(p_event, s.name,
      case when s.notify_whatsapp then '+91 ' || s.phone end, case when s.notify_email then s.email end,
      p_params, 'en', null, null, p_dedupe || ':' || s.user_id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Bills
-- ---------------------------------------------------------------------------
create sequence public.invoice_ref_seq start 5001;

create table public.invoices (
  id             uuid primary key default gen_random_uuid(),
  invoice_number text not null unique default ('INV-' || nextval('public.invoice_ref_seq')),
  patient_id     uuid not null references public.patients (id),
  admission_id   uuid references public.admissions (id),
  patient_name   text not null,
  patient_phone  text not null,
  items          jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40),
  total          numeric(10, 2) not null check (total > 0 and total < 10000000),
  amount_paid    numeric(10, 2) not null default 0,
  status         text not null default 'Unpaid' check (status in ('Unpaid', 'Partly paid', 'Paid', 'Cancelled')),
  due_date       date not null,
  note           text check (char_length(note) <= 300),
  created_by     text not null,
  created_at     timestamptz not null default now(),
  check (amount_paid between 0 and total)
);
create index invoices_patient_idx on public.invoices (patient_id);

alter table public.payments
  add column patient_id uuid references public.patients (id),
  add column invoice_id uuid references public.invoices (id);
create index payments_patient_idx on public.payments (patient_id);

-- Link each payment to its patient, whichever way it was recorded.
create or replace function private.link_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.patient_id := coalesce(
    (select a.patient_id from public.appointments a where a.id = new.appointment_id),
    (select i.patient_id from public.invoices i where i.id = new.invoice_id),
    (select p.id from public.patients p
      where right(regexp_replace(p.phone, '\D', '', 'g'), 10) = right(regexp_replace(new.patient_phone, '\D', '', 'g'), 10)
        and lower(p.full_name) = lower(new.patient_name)
      order by p.created_at limit 1));
  return new;
end;
$$;
create trigger link_payment before insert on public.payments for each row execute function private.link_payment();

create or replace function public.create_invoice(
  p_patient_id uuid, p_items jsonb, p_due_date date, p_created_by text, p_note text default null, p_admission_id uuid default null)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.patients;
  i public.invoices;
  v_items jsonb;
  v_total numeric;
begin
  if not private.is_reception() then
    raise exception 'Only reception can create a bill.' using errcode = '42501';
  end if;
  select * into p from public.patients where id = p_patient_id;
  if not found then
    raise exception 'Patient not found.' using errcode = 'P0001';
  end if;
  if p_due_date < private.local_now()::date then
    raise exception 'The due date cannot be in the past.' using errcode = 'P0001';
  end if;
  if p_admission_id is not null and not exists (select 1 from public.admissions a where a.id = p_admission_id and a.patient_id = p.id) then
    raise exception 'That admission belongs to another patient.' using errcode = 'P0001';
  end if;

  select jsonb_agg(jsonb_build_object('label', left(btrim(x ->> 'label'), 120), 'amount', round((x ->> 'amount')::numeric, 2))),
         sum(round((x ->> 'amount')::numeric, 2))
    into v_items, v_total
  from jsonb_array_elements(p_items) x
  where btrim(coalesce(x ->> 'label', '')) <> '' and (x ->> 'amount')::numeric > 0;
  if v_items is null or jsonb_array_length(v_items) <> jsonb_array_length(p_items) then
    raise exception 'Give every line a name and an amount above zero.' using errcode = 'P0001';
  end if;

  insert into public.invoices (patient_id, admission_id, patient_name, patient_phone, items, total, due_date, note, created_by)
  values (p.id, p_admission_id, p.full_name, p.phone, v_items, v_total, p_due_date, nullif(btrim(p_note), ''), p_created_by)
  returning * into i;
  return i;
end;
$$;

create or replace function public.collect_invoice_payment(
  p_invoice_id uuid, p_amount numeric, p_method text, p_collected_by text, p_reference text default null)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.invoices;
  r public.payments;
begin
  if not private.is_reception() then
    raise exception 'Only reception can collect a payment.' using errcode = '42501';
  end if;
  select * into i from public.invoices where id = p_invoice_id for update;
  if not found or i.status not in ('Unpaid', 'Partly paid') then
    raise exception 'This bill has nothing left to collect.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > i.total - i.amount_paid then
    raise exception 'Enter an amount up to % that is still due.', private.money(i.total - i.amount_paid) using errcode = 'P0001';
  end if;

  update public.invoices
     set amount_paid = amount_paid + p_amount,
         status = case when amount_paid + p_amount >= total then 'Paid' else 'Partly paid' end
   where id = i.id;
  insert into public.payments (invoice_id, patient_name, patient_phone, amount, payment_method, transaction_ref, collected_by)
  values (i.id, i.patient_name, i.patient_phone, p_amount, p_method, nullif(btrim(p_reference), ''), p_collected_by)
  returning * into r;
  return r;
end;
$$;

create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare i public.invoices;
begin
  if not private.is_reception() then
    raise exception 'Only reception can cancel a bill.' using errcode = '42501';
  end if;
  update public.invoices set status = 'Cancelled', note = left(concat_ws(' · ', note, 'Cancelled: ' || p_reason), 300)
   where id = p_invoice_id and status = 'Unpaid'
  returning * into i;
  if not found then
    raise exception 'Only a bill with nothing paid on it can be cancelled.' using errcode = 'P0001';
  end if;
  return i;
end;
$$;

-- ---------------------------------------------------------------------------
-- Consultation notes and prescriptions
-- ---------------------------------------------------------------------------
create table public.consultations (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments (id),
  patient_id     uuid not null references public.patients (id),
  doctor_id      uuid not null references public.doctors (id),
  complaint      text check (char_length(complaint) <= 1000),
  diagnosis      text check (char_length(diagnosis) <= 1000),
  -- [{"name", "dose", "when", "days", "note"}]
  medicines      jsonb not null default '[]' check (jsonb_typeof(medicines) = 'array' and jsonb_array_length(medicines) <= 30 and pg_column_size(medicines) < 20000),
  tests          text check (char_length(tests) <= 1000),
  advice         text check (char_length(advice) <= 2000),
  -- For the doctor only; never shown to the patient.
  private_note   text check (char_length(private_note) <= 2000),
  follow_up_date date,
  finalised_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index consultations_patient_idx on public.consultations (patient_id);
create index consultations_doctor_idx on public.consultations (doctor_id, created_at desc);

-- The audit log says that a note was written, never what it says.
create or replace function private.audit_consultation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, details)
  values ((select auth.uid()), (select auth.jwt() ->> 'email'), lower(tg_op), tg_table_name, new.id::text,
          jsonb_build_object('appointment_id', new.appointment_id, 'finalised', new.finalised_at is not null));
  return new;
end;
$$;
create trigger audit_consultations after insert or update on public.consultations
  for each row execute function private.audit_consultation();

create or replace function public.save_consultation(p_appointment_id uuid, p_note jsonb, p_finish boolean default false)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.appointments;
  c public.consultations;
  v_meds jsonb;
  v_follow date := nullif(p_note ->> 'follow_up_date', '')::date;
begin
  select * into a from public.appointments
   where id = p_appointment_id and doctor_id = private.my_doctor_id();
  if not found then
    raise exception 'This visit is not on your list.' using errcode = '42501';
  end if;
  if a.appointment_status in ('Cancelled', 'No Show') then
    raise exception 'This visit did not take place.' using errcode = 'P0001';
  end if;
  if a.appointment_date > private.local_now()::date then
    raise exception 'Notes can be written from the day of the visit.' using errcode = 'P0001';
  end if;
  if v_follow is not null and v_follow <= a.appointment_date then
    raise exception 'Choose a follow-up date after the visit.' using errcode = 'P0001';
  end if;
  select * into c from public.consultations where appointment_id = a.id for update;
  if c.finalised_at < now() - interval '24 hours' then
    raise exception 'This prescription was finished more than a day ago and can no longer be changed.' using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'name', left(btrim(m ->> 'name'), 120), 'dose', left(btrim(m ->> 'dose'), 60), 'when', left(btrim(m ->> 'when'), 80),
           'days', left(btrim(m ->> 'days'), 40), 'note', left(btrim(m ->> 'note'), 160))), '[]')
    into v_meds
  from jsonb_array_elements(coalesce(p_note -> 'medicines', '[]')) m
  where btrim(coalesce(m ->> 'name', '')) <> '';

  insert into public.consultations as t
    (appointment_id, patient_id, doctor_id, complaint, diagnosis, medicines, tests, advice, private_note, follow_up_date, finalised_at)
  values (a.id, a.patient_id, a.doctor_id, nullif(btrim(p_note ->> 'complaint'), ''), nullif(btrim(p_note ->> 'diagnosis'), ''), v_meds,
          nullif(btrim(p_note ->> 'tests'), ''), nullif(btrim(p_note ->> 'advice'), ''), nullif(btrim(p_note ->> 'private_note'), ''),
          v_follow, case when p_finish then now() end)
  on conflict (appointment_id) do update
     set complaint = excluded.complaint, diagnosis = excluded.diagnosis, medicines = excluded.medicines, tests = excluded.tests,
         advice = excluded.advice, private_note = excluded.private_note, follow_up_date = excluded.follow_up_date,
         finalised_at = coalesce(t.finalised_at, excluded.finalised_at), updated_at = now()
  returning * into c;

  if p_finish and a.appointment_status <> 'Completed' then
    update public.appointments set appointment_status = 'Completed' where id = a.id;
    update public.patients set total_visits = total_visits + 1, last_visit_date = a.appointment_date where id = a.patient_id;
  end if;
  return c;
end;
$$;

-- ---------------------------------------------------------------------------
-- Doctor actions
-- ---------------------------------------------------------------------------
create or replace function public.doctor_set_visit_status(p_appointment_id uuid, p_status text)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare a public.appointments;
begin
  if p_status not in ('Checked In', 'In Consultation', 'No Show') then
    raise exception 'That status cannot be set here.' using errcode = 'P0001';
  end if;
  update public.appointments
     set appointment_status = p_status,
         checkin_time = case when p_status <> 'No Show' then coalesce(checkin_time, now()) else checkin_time end
   where id = p_appointment_id and doctor_id = private.my_doctor_id()
     and appointment_date = private.local_now()::date
     and appointment_status in ('Pending', 'Confirmed', 'Rescheduled', 'Checked In', 'In Consultation')
  returning * into a;
  if not found then
    raise exception 'Only an open visit on today''s list can be changed.' using errcode = 'P0001';
  end if;
  return a;
end;
$$;

-- Absent and present, for reception or the doctor themself. These replace the
-- earlier versions, which used the server's UTC date and only let reception in.
create or replace function public.record_doctor_absence(p_doctor_id uuid, p_reason text, p_leave_type text)
returns public.doctor_leaves
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.doctors;
  l public.doctor_leaves;
  v_today date := private.local_now()::date;
begin
  if not (private.is_reception() or coalesce(private.my_doctor_id() = p_doctor_id, false)) then
    raise exception 'You cannot change this doctor.' using errcode = '42501';
  end if;
  update public.doctors set is_available_today = false where id = p_doctor_id returning * into d;
  if not found then
    raise exception 'Doctor not found.' using errcode = 'P0001';
  end if;
  select * into l from public.doctor_leaves
   where doctor_id = d.id and status = 'approved' and v_today between start_date and end_date limit 1;
  if found then
    return l;
  end if;
  insert into public.doctor_leaves (doctor_id, doctor_name, department_name, start_date, end_date, reason, leave_type, affected_appointments_count)
  values (d.id, d.name, d.department_name, v_today, v_today, p_reason, p_leave_type, private.bookings_between(d.id, v_today, v_today))
  returning * into l;
  return l;
end;
$$;

create or replace function private.bookings_between(p_doctor_id uuid, p_from date, p_to date)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.appointments
   where doctor_id = p_doctor_id and appointment_date between p_from and p_to
     and appointment_status in ('Pending', 'Confirmed', 'Rescheduled', 'Checked In');
$$;

create or replace function public.mark_doctor_present(p_doctor_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_today date := private.local_now()::date;
begin
  if not (private.is_reception() or coalesce(private.my_doctor_id() = p_doctor_id, false)) then
    raise exception 'You cannot change this doctor.' using errcode = '42501';
  end if;
  update public.doctors set is_available_today = true where id = p_doctor_id;
  update public.doctor_leaves set status = 'cancelled'
   where doctor_id = p_doctor_id and status = 'approved' and v_today between start_date and end_date;
end;
$$;

create or replace function public.request_leave(p_start date, p_end date, p_reason text, p_leave_type text default 'planned')
returns public.doctor_leaves
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.doctors;
  l public.doctor_leaves;
begin
  select * into d from public.doctors where id = private.my_doctor_id();
  if not found then
    raise exception 'Only a doctor can ask for leave.' using errcode = '42501';
  end if;
  if p_start < private.local_now()::date or p_end < p_start or p_end > p_start + 90 then
    raise exception 'Check the dates. Leave starts today or later and lasts up to 90 days.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.doctor_leaves x where x.doctor_id = d.id and x.status in ('pending', 'approved')
              and x.start_date <= p_end and x.end_date >= p_start) then
    raise exception 'You already have leave on some of these days.' using errcode = 'P0001';
  end if;
  insert into public.doctor_leaves (doctor_id, doctor_name, department_name, start_date, end_date, reason, leave_type, status, affected_appointments_count)
  values (d.id, d.name, d.department_name, p_start, p_end, coalesce(nullif(btrim(p_reason), ''), 'Leave'), p_leave_type, 'pending',
          private.bookings_between(d.id, p_start, p_end))
  returning * into l;
  return l;
end;
$$;

create or replace function public.withdraw_leave(p_leave_id uuid)
returns public.doctor_leaves
language plpgsql
security definer
set search_path = ''
as $$
declare l public.doctor_leaves;
begin
  update public.doctor_leaves set status = 'cancelled'
   where id = p_leave_id and doctor_id = private.my_doctor_id() and status in ('pending', 'approved')
     and end_date >= private.local_now()::date
  returning * into l;
  if not found then
    raise exception 'This leave can no longer be withdrawn.' using errcode = 'P0001';
  end if;
  perform private.refresh_availability(l.doctor_id);
  return l;
end;
$$;

create or replace function public.decide_leave(p_leave_id uuid, p_approve boolean)
returns public.doctor_leaves
language plpgsql
security definer
set search_path = ''
as $$
declare l public.doctor_leaves;
begin
  if not private.is_founder() then
    raise exception 'Only the founder can answer a leave request.' using errcode = '42501';
  end if;
  update public.doctor_leaves x
     set status = case when p_approve then 'approved' else 'rejected' end,
         affected_appointments_count = private.bookings_between(x.doctor_id, x.start_date, x.end_date)
   where id = p_leave_id and status = 'pending'
  returning * into l;
  if not found then
    raise exception 'This request has already been answered.' using errcode = 'P0001';
  end if;
  perform private.refresh_availability(l.doctor_id);
  return l;
end;
$$;

-- "Available today" follows approved leave, so it corrects itself at midnight.
create or replace function private.refresh_availability(p_doctor_id uuid default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.doctors d set is_available_today = not d.is_available_today
   where (p_doctor_id is null or d.id = p_doctor_id)
     and d.is_available_today = exists (
       select 1 from public.doctor_leaves l
        where l.doctor_id = d.id and l.status = 'approved' and private.local_now()::date between l.start_date and l.end_date);
$$;

-- ---------------------------------------------------------------------------
-- Booking actions without hand-written message text: the triggers below send it
-- ---------------------------------------------------------------------------
drop function public.reschedule_appointment(uuid, uuid, date, text, text, text);
create function public.reschedule_appointment(
  p_appointment_id uuid, p_doctor_id uuid, p_date date, p_slot text, p_reason text)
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
  select * into a from public.appointments where id = p_appointment_id for update;
  select * into d from public.doctors where id = p_doctor_id;
  if a.id is null or d.id is null then
    raise exception 'Booking or doctor not found.' using errcode = 'P0001';
  end if;
  if a.appointment_status in ('Completed', 'Cancelled') then
    raise exception 'This booking is closed. Make a new one instead.' using errcode = 'P0001';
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
  return moved;
end;
$$;

drop function public.cancel_appointment(uuid, text, text);
create function public.cancel_appointment(p_appointment_id uuid, p_reason text)
returns public.appointments
language plpgsql
security invoker
set search_path = ''
as $$
declare a public.appointments;
begin
  update public.appointments
     set appointment_status = 'Cancelled',
         notes = left(concat_ws(' · ', nullif(notes, ''), 'Cancelled: ' || p_reason), 1000)
   where id = p_appointment_id and appointment_status not in ('Cancelled', 'Completed')
  returning * into a;
  if not found then
    raise exception 'This booking cannot be cancelled.' using errcode = 'P0001';
  end if;
  return a;
end;
$$;

-- Reminders sent by hand share a key with the automatic ones, so a patient
-- gets one per booking time. Returns how many patients were newly queued.
create or replace function private.queue_reminder(a public.appointments)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_key text := 'reminder:' || a.id || ':' || a.appointment_date || ':' || a.time_slot;
begin
  if exists (select 1 from public.notifications n where n.dedupe_key in (v_key || ':whatsapp', v_key || ':email')) then
    return false;
  end if;
  perform private.notify_patient('reminder', a.patient_id,
    array[a.booking_ref, a.doctor_name, private.day(a.appointment_date), a.time_slot], a.id, v_key);
  return true;
end;
$$;

create or replace function public.send_reminders(p_appointment_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.appointments;
  n int := 0;
begin
  if not private.is_reception() then
    raise exception 'Only reception can send reminders.' using errcode = '42501';
  end if;
  for a in select * from public.appointments
            where id = any (p_appointment_ids) and appointment_date >= private.local_now()::date
              and appointment_status in ('Pending', 'Confirmed', 'Rescheduled') loop
    if private.queue_reminder(a) then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

-- A note reception types itself, on every channel the patient accepts.
create or replace function public.send_patient_message(p_patient_id uuid, p_text text, p_appointment_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_reception() then
    raise exception 'Only reception can send messages.' using errcode = '42501';
  end if;
  if nullif(btrim(p_text), '') is null or char_length(p_text) > 600 then
    raise exception 'Write a message of up to 600 characters.' using errcode = 'P0001';
  end if;
  perform private.notify_patient('general', p_patient_id, array[p_text], p_appointment_id);
end;
$$;

-- confirm_booking_enquiry: as before, but it also keeps the patient's language
-- and leaves the confirmation message to the trigger on appointments.
create or replace function public.confirm_booking_enquiry(
  p_enquiry_id uuid, p_handled_by text, p_doctor_id uuid default null,
  p_date date default null, p_slot text default null, p_gender text default null)
returns public.appointments
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e public.booking_enquiries;
  d public.doctors;
  a public.appointments;
  v_doctor uuid;
  v_date date;
  v_slot text;
  v_patient public.patients;
  v_gender text;
begin
  select * into e from public.booking_enquiries where id = p_enquiry_id for update;
  if not found then
    raise exception 'Enquiry not found.' using errcode = 'P0001';
  end if;
  if e.status in ('Confirmed', 'Closed') then
    raise exception 'This enquiry has already been handled.' using errcode = 'P0001';
  end if;
  if e.department_slug is null and p_doctor_id is null then
    raise exception 'Choose a doctor for this enquiry.' using errcode = 'P0001';
  end if;

  if p_slot is null then
    select n.doctor_id, n.slot_date, to_char(n.slot_time, 'HH12:MI AM') into v_doctor, v_date, v_slot
    from private.nearest_slot(e.department_slug, p_doctor_id, coalesce(p_date, e.preferred_date), e.preferred_time) n;
    if v_slot is null then
      raise exception 'No free slot in the next 45 days. Choose another doctor.' using errcode = 'P0001';
    end if;
  else
    v_doctor := p_doctor_id;
    v_date := p_date;
    v_slot := p_slot;
    if not exists (select 1 from private.free_slots(v_doctor, v_date) f where to_char(f.slot, 'HH12:MI AM') = v_slot) then
      raise exception 'That time slot is not free. Pick another.' using errcode = 'P0001';
    end if;
  end if;
  select * into d from public.doctors where id = v_doctor;

  -- Same phone and name = the same patient; otherwise register them.
  select * into v_patient from public.patients p
   where right(regexp_replace(p.phone, '\D', '', 'g'), 10) = e.phone and lower(p.full_name) = lower(e.patient_name)
   order by p.created_at limit 1;
  if not found then
    v_gender := coalesce(e.gender, p_gender);
    if v_gender is null then
      raise exception 'Ask for the patient''s gender to register them.' using errcode = 'P0001';
    end if;
    insert into public.patients (full_name, phone, email, gender, age, language)
    values (e.patient_name, '+91 ' || e.phone, e.email, v_gender, e.age, e.language)
    returning * into v_patient;
  end if;

  insert into public.appointments
    (patient_id, patient_name, patient_phone, doctor_id, doctor_name, doctor_image, department_name,
     appointment_date, time_slot, consultation_fee, notes)
  values
    (v_patient.id, v_patient.full_name, v_patient.phone, d.id, d.name, d.image, d.department_name,
     v_date, v_slot, d.consultation_fee, concat_ws(' · ', 'Website enquiry ' || e.enquiry_ref, e.concern))
  returning * into a;

  update public.booking_enquiries
     set status = 'Confirmed', handled_by = p_handled_by, appointment_id = a.id
   where id = e.id;
  return a;
end;
$$;

-- ---------------------------------------------------------------------------
-- Every event queues its own message
-- ---------------------------------------------------------------------------
create or replace function private.on_enquiry()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- Nothing the sender typed goes in the text, and no email is sent to an
  -- address that nobody has checked.
  perform private.notify('enquiry_received', new.patient_name, '+91 ' || new.phone, null, array[new.enquiry_ref], new.language);
  return new;
end $$;

create or replace function private.on_patient()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_url text := (select value from public.app_settings where key = 'patient_app_url');
begin
  if v_url is not null then
    perform private.notify_patient('patient_welcome', new.id, array[split_part(new.full_name, ' ', 1), new.patient_id_display, v_url]);
  end if;
  return new;
end $$;

create or replace function private.on_appointment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.local_now()::date;
  v_full text[] := array[new.booking_ref, new.doctor_name, private.day(new.appointment_date), new.time_slot];
begin
  if tg_op = 'INSERT' then
    if new.appointment_date >= v_today and new.appointment_status in ('Pending', 'Confirmed') then
      perform private.notify_patient('appointment_confirmation', new.patient_id, v_full, new.id);
      if new.appointment_date = v_today then
        perform private.notify_staff('doctor_new_booking', 'doctor', new.doctor_id, array[new.time_slot, new.booking_ref]);
      end if;
    end if;
    return new;
  end if;

  if new.appointment_status = 'Cancelled' and old.appointment_status <> 'Cancelled' then
    if new.appointment_date >= v_today then
      perform private.notify_patient('appointment_cancelled', new.patient_id, v_full[1:3], new.id);
    end if;
  elsif new.appointment_status = 'No Show' and old.appointment_status <> 'No Show' then
    perform private.notify_patient('appointment_missed', new.patient_id, v_full[1:2], new.id);
  elsif (new.doctor_id, new.appointment_date, new.time_slot) is distinct from (old.doctor_id, old.appointment_date, old.time_slot)
        and new.appointment_date >= v_today then
    perform private.notify_patient('doctor_reschedule', new.patient_id, v_full, new.id);
    if new.appointment_date = v_today and (new.doctor_id, new.appointment_date) is distinct from (old.doctor_id, old.appointment_date) then
      perform private.notify_staff('doctor_new_booking', 'doctor', new.doctor_id, array[new.time_slot, new.booking_ref]);
    end if;
  end if;
  return new;
end $$;

create or replace function private.on_leave()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.local_now()::date;
  v_was text := case when tg_op = 'UPDATE' then old.status end;
  a public.appointments;
begin
  if new.status is not distinct from v_was then
    return new;
  end if;
  if new.status = 'pending' then
    perform private.notify_staff('leave_request', 'founder', null, array[new.doctor_name, private.day(new.start_date), private.day(new.end_date)]);
  elsif v_was = 'pending' and new.status in ('approved', 'rejected') then
    perform private.notify_staff('leave_decision', 'doctor', new.doctor_id,
      array[private.day(new.start_date), private.day(new.end_date), case new.status when 'approved' then 'approved' else 'declined' end]);
  end if;

  if new.status = 'approved' or (new.status = 'cancelled' and v_was = 'approved') then
    for a in select * from public.appointments x
              where x.doctor_id = new.doctor_id and x.appointment_date between greatest(new.start_date, v_today) and new.end_date
                and x.appointment_status in ('Pending', 'Confirmed', 'Rescheduled', 'Checked In') loop
      if new.status = 'approved' then
        perform private.notify_patient('doctor_absent', a.patient_id,
          array[a.booking_ref, a.doctor_name, private.day(a.appointment_date)], a.id, 'absent:' || new.id || ':' || a.id);
      else
        perform private.notify_patient('doctor_available', a.patient_id,
          array[a.booking_ref, a.doctor_name, private.day(a.appointment_date), a.time_slot], a.id, 'available:' || new.id || ':' || a.id);
      end if;
    end loop;
  end if;
  return new;
end $$;

create or replace function private.on_invoice()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify_patient('bill_created', new.patient_id, array[new.invoice_number, private.money(new.total), private.day(new.due_date)]);
  return new;
end $$;

create or replace function private.on_payment()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.payment_status = 'Completed' then
    if new.patient_id is not null then
      perform private.notify_patient('payment_receipt', new.patient_id, array[private.money(new.amount), new.receipt_number], new.appointment_id);
    else
      perform private.notify('payment_receipt', new.patient_name, new.patient_phone, null, array[private.money(new.amount), new.receipt_number]);
    end if;
  end if;
  return new;
end $$;

create or replace function private.on_admission()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify_patient('admission', new.patient_id, array[new.patient_name, new.admission_number, new.ward_or_room]);
  elsif new.admission_status = 'Discharged' and old.admission_status <> 'Discharged' then
    perform private.notify_patient('discharge', new.patient_id, array[new.patient_name, new.admission_number]);
  end if;
  return new;
end $$;

create or replace function private.on_consultation()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.finalised_at is not null then
    perform private.notify_patient('prescription_ready', new.patient_id,
      array[(select booking_ref from public.appointments where id = new.appointment_id), (select name from public.doctors where id = new.doctor_id)],
      new.appointment_id, 'prescription:' || new.id);
  end if;
  return new;
end $$;

create or replace function private.on_support_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare p public.patients;
begin
  if not new.is_incoming then
    select * into p from public.patients x
     where right(regexp_replace(x.phone, '\D', '', 'g'), 10) = right(regexp_replace(new.phone, '\D', '', 'g'), 10)
     order by (lower(x.full_name) = lower(new.patient_name)) desc, x.created_at limit 1;
    if found then
      perform private.notify_patient('support_reply', p.id, array[new.message]);
    else
      perform private.notify('support_reply', new.patient_name, new.phone, null, array[new.message]);
    end if;
  end if;
  return new;
end $$;

create trigger notify_enquiry      after insert on public.booking_enquiries           for each row execute function private.on_enquiry();
create trigger notify_patient      after insert on public.patients                    for each row execute function private.on_patient();
create trigger notify_appointment  after insert or update on public.appointments      for each row execute function private.on_appointment();
create trigger notify_leave        after insert or update on public.doctor_leaves     for each row execute function private.on_leave();
create trigger notify_invoice      after insert on public.invoices                    for each row execute function private.on_invoice();
create trigger notify_payment      after insert on public.payments                    for each row execute function private.on_payment();
create trigger notify_admission    after insert or update on public.admissions        for each row execute function private.on_admission();
create trigger notify_consultation after insert or update on public.consultations     for each row execute function private.on_consultation();
create trigger notify_support      after insert on public.support_messages            for each row execute function private.on_support_message();
create trigger audit_invoices       after insert or update on public.invoices       for each row execute function private.audit_row();

-- The website's submit function queued its own WhatsApp text; the trigger does
-- it now. Same checks and limits as before.
create or replace function public.submit_booking_enquiry(
  p_name text, p_phone text, p_age int, p_preferred_date date, p_preferred_time time,
  p_consent boolean, p_department text default null, p_gender text default null, p_email text default null,
  p_booked_for text default 'self', p_concern text default null, p_duration text default null,
  p_severity text default null, p_language text default 'en')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
  v_today date := private.local_now()::date;
  v_ref text;
begin
  if p_consent is not true then
    raise exception 'consent_required' using errcode = 'P0001';
  end if;
  if p_preferred_date < v_today or p_preferred_date > v_today + 90 then
    raise exception 'invalid_date' using errcode = 'P0001';
  end if;

  -- One at a time per phone number, so the checks below cannot be raced.
  perform pg_advisory_xact_lock(hashtext('enquiry:' || p_phone));

  -- A double tap or a retry on a bad connection returns the first enquiry.
  select enquiry_ref into v_ref from public.booking_enquiries
   where phone = p_phone and lower(patient_name) = lower(v_name)
     and department_slug is not distinct from p_department
     and preferred_date = p_preferred_date and preferred_time = p_preferred_time
     and created_at > now() - interval '30 minutes'
   order by created_at desc limit 1;
  if found then
    return v_ref;
  end if;

  if (select count(*) from public.booking_enquiries where phone = p_phone and created_at > now() - interval '1 day') >= 3
     or (select count(*) from public.booking_enquiries where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  insert into public.booking_enquiries
    (patient_name, phone, email, age, gender, booked_for, department_slug, concern, duration, severity,
     preferred_date, preferred_time, language)
  values
    (v_name, p_phone, nullif(btrim(p_email), ''), p_age, p_gender, p_booked_for, p_department, nullif(btrim(p_concern), ''),
     p_duration, p_severity, p_preferred_date, p_preferred_time, p_language)
  returning enquiry_ref into v_ref;
  return v_ref;
end;
$$;

-- ---------------------------------------------------------------------------
-- Messages that go by the clock. Run every 15 minutes by pg_cron; each one is
-- queued once, however often this runs. p_now is the hospital's local time.
-- ---------------------------------------------------------------------------
create or replace function private.queue_scheduled_messages(p_now timestamp default private.local_now())
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := p_now::date;
  v_hour int := extract(hour from p_now);
  a public.appointments;
  r record;
begin
  perform private.refresh_availability();

  -- 7 am: each doctor's list for the day
  if v_hour between 7 and 11 then
    for r in select doctor_id, count(*) n, min(to_timestamp(time_slot, 'HH12:MI AM')::time) first_at
               from public.appointments
              where appointment_date = v_day and appointment_status in ('Pending', 'Confirmed', 'Rescheduled', 'Checked In')
              group by doctor_id loop
      perform private.notify_staff('doctor_day', 'doctor', r.doctor_id,
        array[r.n || case when r.n = 1 then ' visit' else ' visits' end, private.day(v_day), to_char(v_day + r.first_at, 'HH12:MI AM')],
        'doctor_day:' || v_day);
    end loop;
  end if;

  -- 10 am: unpaid bills (the day after the due date, then twice more, 3 days
  -- apart) and follow-up visits due in two days
  if v_hour between 10 and 19 then
    for r in select * from public.invoices
              where status in ('Unpaid', 'Partly paid') and v_day - due_date between 1 and 9 loop
      perform private.notify_patient('bill_reminder', r.patient_id,
        array[r.invoice_number, private.money(r.total - r.amount_paid), private.day(r.due_date)], null,
        'bill:' || r.id || ':' || (v_day - r.due_date - 1) / 3);
    end loop;
    for r in select c.id, c.patient_id, c.follow_up_date, d.name
               from public.consultations c join public.doctors d on d.id = c.doctor_id
              where c.finalised_at is not null and c.follow_up_date between v_day + 1 and v_day + 2
                and not exists (select 1 from public.appointments x
                                 where x.patient_id = c.patient_id and x.doctor_id = c.doctor_id and x.appointment_date >= v_day
                                   and x.appointment_status in ('Pending', 'Confirmed', 'Rescheduled')) loop
      perform private.notify_patient('follow_up', r.patient_id, array[r.name, private.day(r.follow_up_date)], null, 'follow_up:' || r.id);
    end loop;
  end if;

  -- 5 pm: tomorrow's visits
  if v_hour between 17 and 20 then
    for a in select x.* from public.appointments x
              where x.appointment_date = v_day + 1 and x.appointment_status in ('Pending', 'Confirmed', 'Rescheduled')
                and not exists (select 1 from public.doctor_leaves l where l.doctor_id = x.doctor_id and l.status = 'approved'
                                  and x.appointment_date between l.start_date and l.end_date) loop
      perform private.queue_reminder(a);
    end loop;
  end if;

  -- 9 pm: the day in one line for the founder
  if v_hour >= 21 then
    perform private.notify_staff('founder_summary', 'founder', null, array[
      private.day(v_day),
      (select count(*) from public.appointments where appointment_date = v_day and appointment_status <> 'Cancelled')::text,
      (select count(*) from public.appointments where appointment_date = v_day and appointment_status = 'Completed')::text,
      (select count(*) from public.patients where (created_at at time zone 'Asia/Kolkata')::date = v_day)::text,
      private.money((select coalesce(sum(amount), 0) from public.payments
                      where payment_status = 'Completed' and (payment_date at time zone 'Asia/Kolkata')::date = v_day))],
      'founder_day:' || v_day);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Founder: totals are added up here, so they are right however many rows there are
-- ---------------------------------------------------------------------------
create or replace function public.founder_today()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare d date := private.local_now()::date;
begin
  if not private.is_founder() then
    raise exception 'Only the founder can see this.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'visits', (select count(*) from public.appointments where appointment_date = d and appointment_status <> 'Cancelled'),
    'completed', (select count(*) from public.appointments where appointment_date = d and appointment_status = 'Completed'),
    'waiting', (select count(*) from public.appointments where appointment_date = d and appointment_status = 'Checked In'),
    'collected', (select coalesce(sum(amount), 0) from public.payments
                   where payment_status = 'Completed' and (payment_date at time zone 'Asia/Kolkata')::date = d),
    'new_patients', (select count(*) from public.patients where (created_at at time zone 'Asia/Kolkata')::date = d),
    'admitted', (select count(*) from public.admissions where admission_status = 'Admitted'),
    'unpaid', (select coalesce(sum(total - amount_paid), 0) from public.invoices where status in ('Unpaid', 'Partly paid')),
    'overdue_bills', (select count(*) from public.invoices where status in ('Unpaid', 'Partly paid') and due_date < d),
    'enquiries', (select count(*) from public.booking_enquiries where status in ('New', 'Contacted')),
    'support', (select count(distinct phone) from public.support_messages where status = 'Open' and is_incoming),
    'messages', (select coalesce(jsonb_object_agg(channel, x), '{}') from (
        select channel, jsonb_build_object(
          'waiting', count(*) filter (where delivery_status = 'Queued'),
          'failed', count(*) filter (where delivery_status = 'Failed' and created_at > now() - interval '7 days'),
          'sent', count(*) filter (where delivery_status in ('Sent', 'Delivered', 'Read') and created_at > now() - interval '7 days'),
          'last_sent', max(sent_at)) as x
        from public.notifications group by channel) c));
end;
$$;

create or replace function public.founder_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_founder() then
    raise exception 'Only the founder can see this.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 400 then
    raise exception 'Choose a period of up to 400 days.' using errcode = 'P0001';
  end if;
  return (
    with pay as (
      select p.*, (p.payment_date at time zone 'Asia/Kolkata')::date as day, a.doctor_id
      from public.payments p left join public.appointments a on a.id = p.appointment_id
      where p.payment_status = 'Completed' and (p.payment_date at time zone 'Asia/Kolkata')::date between p_from and p_to),
    apt as (select * from public.appointments where appointment_date between p_from and p_to)
    select jsonb_build_object(
      'days', (select jsonb_agg(jsonb_build_object('day', d::date,
                 'collected', (select coalesce(sum(amount), 0) from pay where day = d::date),
                 'visits', (select count(*) from apt where appointment_date = d::date and appointment_status <> 'Cancelled')) order by d)
               from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d),
      'collected', (select coalesce(sum(amount), 0) from pay),
      'receipts', (select count(*) from pay),
      'methods', (select coalesce(jsonb_agg(x order by x.amount desc), '[]') from (
                    select payment_method as method, sum(amount) as amount, count(*) as receipts from pay group by 1) x),
      'doctors', (select coalesce(jsonb_agg(x order by x.collected desc, x.visits desc), '[]') from (
                    select d.id, d.name, d.department_name as department,
                           (select count(*) from apt where doctor_id = d.id and appointment_status <> 'Cancelled') as visits,
                           (select count(*) from apt where doctor_id = d.id and appointment_status = 'Completed') as completed,
                           (select count(*) from apt where doctor_id = d.id and appointment_status = 'No Show') as missed,
                           (select count(*) from apt where doctor_id = d.id and appointment_status = 'Cancelled') as cancelled,
                           (select coalesce(sum(amount), 0) from pay where doctor_id = d.id) as collected
                    from public.doctors d) x),
      'new_patients', (select count(*) from public.patients where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
      'billed', (select coalesce(sum(total), 0) from public.invoices
                  where status <> 'Cancelled' and (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
      'enquiries', (select jsonb_build_object('received', count(*), 'confirmed', count(*) filter (where status = 'Confirmed'))
                     from public.booking_enquiries where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Patients: signed in with a code sent to their mobile number. They get their
-- own records through these functions and have no access to any table.
-- A number can be shared by a family, so it may have several patients.
-- ---------------------------------------------------------------------------
create or replace function private.my_phone()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select right(u.phone, 10) from auth.users u
   where u.id = (select auth.uid()) and u.phone_confirmed_at is not null and char_length(u.phone) >= 10;
$$;

create or replace function private.my_patient(p_patient_id uuid)
returns public.patients
language plpgsql
stable
security definer
set search_path = ''
as $$
declare p public.patients;
begin
  select * into p from public.patients x
   where x.id = p_patient_id and right(regexp_replace(x.phone, '\D', '', 'g'), 10) = private.my_phone();
  if not found then
    raise exception 'Sign in again to continue.' using errcode = '42501';
  end if;
  return p;
end;
$$;

create or replace function public.my_dashboard()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select private.my_phone() as phone),
  mine as (select p.* from public.patients p, me where right(regexp_replace(p.phone, '\D', '', 'g'), 10) = me.phone)
  select jsonb_build_object(
    'phone', (select phone from me),
    'patients', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'patient_number', patient_id_display, 'name', full_name, 'age', age, 'gender', gender, 'blood_group', blood_group,
        'email', email, 'language', language, 'notify_whatsapp', notify_whatsapp, 'notify_email', notify_email,
        'last_visit_date', last_visit_date) order by created_at) from mine), '[]'),
    'appointments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'patient_id', a.patient_id, 'ref', a.booking_ref, 'doctor', a.doctor_name, 'department', a.department_name,
        'department_slug', d.department_slug, 'date', a.appointment_date, 'time', a.time_slot, 'fee', a.consultation_fee, 'status', a.appointment_status,
        'payment_status', a.payment_status,
        -- People who have arrived for the same doctor and are seen before them.
        'ahead', case when a.appointment_date = private.local_now()::date and a.appointment_status = 'Checked In' then (
            select count(*) from public.appointments q
             where q.doctor_id = a.doctor_id and q.appointment_date = a.appointment_date and q.id <> a.id
               and (q.appointment_status = 'In Consultation' or (q.appointment_status = 'Checked In'
                    and to_timestamp(q.time_slot, 'HH12:MI AM') < to_timestamp(a.time_slot, 'HH12:MI AM')))) end,
        'doctor_away', exists (select 1 from public.doctor_leaves l where l.doctor_id = a.doctor_id and l.status = 'approved'
                                 and a.appointment_date between l.start_date and l.end_date)
      ) order by a.appointment_date desc, a.created_at desc)
      from public.appointments a join public.doctors d on d.id = a.doctor_id where a.patient_id in (select id from mine)), '[]'),
    'enquiries', coalesce((select jsonb_agg(jsonb_build_object(
        'ref', e.enquiry_ref, 'name', e.patient_name, 'department', dep.name, 'date', e.preferred_date, 'created_at', e.created_at) order by e.created_at desc)
      from public.booking_enquiries e left join public.departments dep on dep.slug = e.department_slug, me
      where e.phone = me.phone and e.status in ('New', 'Contacted')), '[]'),
    'bills', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'patient_id', i.patient_id, 'number', i.invoice_number, 'items', i.items, 'total', i.total, 'paid', i.amount_paid,
        'status', i.status, 'due_date', i.due_date, 'created_at', i.created_at) order by i.created_at desc)
      from public.invoices i where i.patient_id in (select id from mine)), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', y.id, 'patient_id', y.patient_id, 'receipt', y.receipt_number, 'amount', y.amount, 'method', y.payment_method, 'status', y.payment_status,
        'date', y.payment_date, 'for', coalesce(i.invoice_number, a.booking_ref)) order by y.payment_date desc)
      from public.payments y left join public.invoices i on i.id = y.invoice_id left join public.appointments a on a.id = y.appointment_id
      where y.patient_id in (select id from mine)), '[]'),
    'prescriptions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'patient_id', c.patient_id, 'ref', a.booking_ref, 'date', a.appointment_date, 'doctor', d.name, 'degrees', coalesce(d.short_degrees, d.degrees),
        'department', d.department_name, 'complaint', c.complaint, 'diagnosis', c.diagnosis, 'medicines', c.medicines, 'tests', c.tests,
        'advice', c.advice, 'follow_up_date', c.follow_up_date) order by a.appointment_date desc)
      from public.consultations c join public.appointments a on a.id = c.appointment_id join public.doctors d on d.id = c.doctor_id
      where c.finalised_at is not null and c.patient_id in (select id from mine)), '[]'),
    'notices', coalesce((select jsonb_agg(to_jsonb(n) - 'rn' order by n.created_at desc) from (
        select distinct on (x.group_id) x.id, x.patient_id, x.template_type as event, x.subject, x.message_content as text, x.created_at
        from public.notifications x where x.patient_id in (select id from mine) and x.template_type <> 'support_reply'
          and x.created_at > now() - interval '1 year'
        order by x.group_id, x.channel desc) n), '[]'),
    'thread', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'text', s.message, 'mine', s.is_incoming, 'at', s.created_at) order by s.created_at)
      from public.support_messages s, me where right(regexp_replace(s.phone, '\D', '', 'g'), 10) = me.phone), '[]'),
    'departments', (select jsonb_agg(jsonb_build_object('slug', slug, 'name', name) order by sort_order) from public.departments)
  ) from me where me.phone is not null;
$$;

create or replace function public.my_cancel_appointment(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  perform private.my_patient(a.patient_id);
  if a.appointment_status not in ('Pending', 'Confirmed', 'Rescheduled')
     or a.appointment_date + to_timestamp(a.time_slot, 'HH12:MI AM')::time <= private.local_now() then
    raise exception 'This visit can no longer be cancelled here. Please call reception.' using errcode = 'P0001';
  end if;
  if a.payment_status in ('Paid', 'Partially Paid') then
    raise exception 'This visit is already paid for. Please call reception to cancel it.' using errcode = 'P0001';
  end if;
  update public.appointments
     set appointment_status = 'Cancelled', notes = left(concat_ws(' · ', nullif(notes, ''), 'Cancelled by the patient'), 1000)
   where id = a.id;
end;
$$;

-- A message to reception. It lands in Support with the rest of the thread.
create or replace function public.my_send_message(p_patient_id uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.patients := private.my_patient(p_patient_id);
  v_phone text;
begin
  if (select count(*) from public.support_messages s
       where right(regexp_replace(s.phone, '\D', '', 'g'), 10) = private.my_phone() and s.is_incoming
         and s.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have sent many messages today. Please call reception.' using errcode = 'P0001';
  end if;
  -- Reception groups a conversation by the number exactly as first written.
  select s.phone into v_phone from public.support_messages s
   where right(regexp_replace(s.phone, '\D', '', 'g'), 10) = private.my_phone() order by s.created_at limit 1;
  insert into public.support_messages (patient_name, phone, channel, message)
  values (p.full_name, coalesce(v_phone, p.phone), 'Patient app', left(btrim(p_text), 2000));
end;
$$;

create or replace function public.my_request_new_time(p_appointment_id uuid, p_date date, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment_id;
  perform private.my_patient(a.patient_id);
  if a.appointment_status not in ('Pending', 'Confirmed', 'Rescheduled') or a.appointment_date < private.local_now()::date then
    raise exception 'This visit can no longer be moved. Please call reception.' using errcode = 'P0001';
  end if;
  if p_date < private.local_now()::date or p_date > private.local_now()::date + 90 then
    raise exception 'Choose a date in the next 90 days.' using errcode = 'P0001';
  end if;
  perform public.my_send_message(a.patient_id, 'Please move ' || a.booking_ref || ' (' || a.doctor_name || ', ' || private.day(a.appointment_date)
    || ' at ' || a.time_slot || ') to ' || private.day(p_date) || '.' || coalesce(' ' || nullif(left(btrim(p_note), 300), ''), ''));
end;
$$;

create or replace function public.my_update_profile(
  p_patient_id uuid, p_email text, p_language text, p_notify_whatsapp boolean, p_notify_email boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.my_patient(p_patient_id);
  if nullif(btrim(p_email), '') is not null and btrim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Check the email address.' using errcode = 'P0001';
  end if;
  update public.patients
     set email = nullif(lower(btrim(p_email)), ''), language = p_language, notify_whatsapp = p_notify_whatsapp, notify_email = p_notify_email
   where id = p_patient_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sender and webhook: service role only
-- ---------------------------------------------------------------------------
drop function public.claim_whatsapp_messages(int);
-- Messages older than a day are stale, so they are failed instead of sent.
create function public.claim_messages(p_channel text, p_limit int default 20)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications set delivery_status = 'Failed', error_message = 'Not sent within a day'
   where delivery_status = 'Queued' and channel = p_channel and created_at < now() - interval '1 day';
  -- Claimed rows are skipped by other runs; a crashed run frees them after 5 minutes.
  return query
    update public.notifications n set claimed_at = now()
     where n.id in (
       select q.id from public.notifications q
        where q.delivery_status = 'Queued' and q.channel = p_channel
          and (q.claimed_at is null or q.claimed_at < now() - interval '5 minutes')
        order by q.created_at
        limit least(p_limit, 50)
        for update skip locked)
    returning n.*;
end;
$$;

-- WhatsApp reports Sent, Delivered and Read, sometimes out of order.
create or replace function public.set_delivery_status(p_provider_id text, p_status text, p_error text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications set delivery_status = p_status, error_message = left(p_error, 300)
   where provider_message_id = p_provider_id and p_status in ('Delivered', 'Read', 'Failed')
     and array_position(array['Queued', 'Sent', 'Failed', 'Delivered', 'Read'], delivery_status)
       < array_position(array['Queued', 'Sent', 'Failed', 'Delivered', 'Read'], p_status);
$$;

alter table public.support_messages add column provider_message_id text unique;

-- A patient answered on WhatsApp: show it in Support.
create or replace function public.receive_whatsapp(p_phone text, p_name text, p_text text, p_message_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ten text := right(regexp_replace(p_phone, '\D', '', 'g'), 10);
  v_phone text;
  v_name text;
begin
  select s.phone, s.patient_name into v_phone, v_name from public.support_messages s
   where right(regexp_replace(s.phone, '\D', '', 'g'), 10) = v_ten order by s.created_at limit 1;
  if v_phone is null then
    select p.phone, p.full_name into v_phone, v_name from public.patients p
     where right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_ten order by p.created_at limit 1;
  end if;
  insert into public.support_messages (patient_name, phone, channel, message, provider_message_id)
  values (coalesce(v_name, nullif(left(btrim(p_name), 120), ''), 'WhatsApp user'), coalesce(v_phone, '+91 ' || v_ten), 'WhatsApp',
          left(coalesce(nullif(btrim(p_text), ''), '(Sent a file or voice note. Open WhatsApp to see it.)'), 2000), p_message_id)
  on conflict (provider_message_id) do nothing;
end;
$$;

-- Supabase Auth calls this before it creates any account (Authentication >
-- Hooks > Before User Created). Patients get an account the first time they ask
-- for a code, but only for a number reception has registered. Nobody can sign
-- up with an email address: staff accounts are made in the Supabase dashboard.
create or replace function public.before_user_created(event jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce(event -> 'user' ->> 'email', '') = '' and exists (
      select 1 from public.patients p
       where right(regexp_replace(p.phone, '\D', '', 'g'), 10) = right(regexp_replace(coalesce(event -> 'user' ->> 'phone', ''), '\D', '', 'g'), 10)
         and char_length(regexp_replace(coalesce(event -> 'user' ->> 'phone', ''), '\D', '', 'g')) = 12)
    then '{}'::jsonb
    else jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'This account cannot be created here.'))
  end;
$$;
revoke all on function public.before_user_created(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.before_user_created(jsonb) to supabase_auth_admin;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges and policies
-- ---------------------------------------------------------------------------
alter table public.app_settings      enable row level security;
alter table public.message_events    enable row level security;
alter table public.message_templates enable row level security;
alter table public.invoices          enable row level security;
alter table public.consultations     enable row level security;

revoke all on public.app_settings, public.message_events, public.message_templates, public.invoices, public.consultations from anon, authenticated;
revoke all on sequence public.invoice_ref_seq from anon, authenticated;
grant select on public.app_settings, public.message_events, public.message_templates, public.invoices, public.consultations to authenticated;
grant update (value, updated_at) on public.app_settings to authenticated;
grant update (enabled) on public.message_events to authenticated;

create policy "doctor reads own notes" on public.consultations for select to authenticated
  using (doctor_id = (select private.my_doctor_id()));

do $$
declare t text;
begin
  foreach t in array array['app_settings', 'message_events', 'message_templates', 'invoices'] loop
    execute format('create policy "reception read" on public.%I for select to authenticated using ((select private.is_reception()))', t);
  end loop;
  -- The founder sees the directory, bills, messages and the activity log, but
  -- no consultation notes.
  foreach t in array array['app_settings', 'message_events', 'message_templates', 'invoices', 'patients', 'notifications', 'audit_logs'] loop
    execute format('create policy "founder read" on public.%I for select to authenticated using ((select private.is_founder()))', t);
  end loop;
  foreach t in array array['app_settings', 'message_events'] loop
    execute format('create policy "founder update" on public.%I for update to authenticated
                    using ((select private.is_founder())) with check ((select private.is_founder()))', t);
  end loop;
end $$;

alter table public.app_settings add constraint patient_app_url_check
  check (key <> 'patient_app_url' or value is null or value ~ '^(https://[a-z0-9.-]+|http://localhost:[0-9]+)(/[A-Za-z0-9/_-]*)?$');

do $$
declare f record;
begin
  -- Helpers and triggers: nobody calls these directly.
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'private'::regnamespace
              and p.proname in ('notify', 'notify_patient', 'notify_staff', 'link_payment', 'audit_consultation', 'bookings_between', 'refresh_availability',
                                'queue_reminder', 'queue_scheduled_messages', 'my_phone', 'my_patient', 'money', 'day', 'on_enquiry', 'on_patient',
                                'on_appointment', 'on_leave', 'on_invoice', 'on_payment', 'on_admission', 'on_consultation', 'on_support_message') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
  -- Signed-in people; each function checks who is asking.
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('create_invoice', 'collect_invoice_payment', 'cancel_invoice', 'save_consultation', 'doctor_set_visit_status',
                                'record_doctor_absence', 'mark_doctor_present', 'request_leave', 'withdraw_leave', 'decide_leave', 'founder_today', 'founder_report',
                                'reschedule_appointment', 'cancel_appointment', 'send_reminders', 'send_patient_message', 'my_dashboard', 'my_cancel_appointment',
                                'my_send_message', 'my_request_new_time', 'my_update_profile') loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
  -- Server only.
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('claim_messages', 'set_delivery_status', 'receive_whatsapp') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
