-- =============================================================================
-- Maya Hospital: shared roles, doctor schedules and website booking enquiries.
--
-- Booking flow:
--   1. The website calls submit_booking_enquiry(). It stores the enquiry and
--      queues a WhatsApp message telling the patient it has been received.
--      The website can never read an enquiry back.
--   2. Reception reviews it and calls confirm_booking_enquiry(). The database
--      picks the free slot nearest to what the patient asked for, registers the
--      patient if needed, books the slot and queues the confirmation message.
--   3. The fee is collected at the desk with collect_appointment_payment().
--
-- WhatsApp messages start as 'Queued'. Only the sender
-- (supabase/functions/send-whatsapp) marks them 'Sent'.
-- =============================================================================

-- The hospital's calendar day and clock, whatever the server's time zone.
create or replace function private.local_now()
returns timestamp
language sql
stable
set search_path = ''
as $$ select now() at time zone 'Asia/Kolkata' $$;

-- ---------------------------------------------------------------------------
-- Departments and doctors: the one list every Maya app uses
-- ---------------------------------------------------------------------------
create table public.departments (
  slug       text primary key check (slug ~ '^[a-z0-9-]{2,60}$'),
  name       text not null,
  sort_order int not null default 0
);

insert into public.departments (slug, name, sort_order) values
  ('general-surgery', 'General Surgery', 1),
  ('gynecology-obstetrics', 'Gynecology and Obstetrics', 2),
  ('urology', 'Urology', 3),
  ('neurosurgery', 'Neurosurgery', 4),
  ('anorectal-surgery', 'Anorectal Surgery', 5);

alter table public.doctors add column department_slug text references public.departments (slug);

-- Same people, fees and hours as the hospital website.
insert into public.doctors (slug, name, degrees, short_degrees, designation, department_name, department_slug, image, phone, consultation_fee, opd_timings) values
  ('dr-brijendra-verma', 'Dr. Brijendra Kumar Verma', 'M.S. (General Surgeon)', 'M.S. (General Surgery)', 'Founder, Managing Director & Senior Consultant General Surgeon', 'General Surgery', 'general-surgery', '/hospital-assets/doctors/brijendraverma.jpeg', '+91 9839752108', 500, '09:00 AM - 06:00 PM'),
  ('dr-apoorva-shrivastava', 'Dr. Apoorva Shrivastava', 'M.B.B.S.', 'M.B.B.S.', 'Consultant Obstetrician & Gynecologist', 'Gynecology and Obstetrics', 'gynecology-obstetrics', '/hospital-assets/doctors/apoorvasrivastava.jpeg', '+91 9161103325', 400, '09:30 AM - 05:00 PM'),
  ('dr-surbhi-mishra', 'Dr. Surbhi Mishra', 'B.A.M.S.', 'B.A.M.S.', 'Consultant Women''s Health & Gynaecological Care', 'Gynecology and Obstetrics', 'gynecology-obstetrics', '/hospital-assets/doctors/surbhimishra.jpeg', '+91 9161103325', 350, '10:00 AM - 04:30 PM'),
  ('dr-krishna-kumar-bhandari', 'Dr. Krishna Kumar Bhandari', 'M.B.B.S. (Grant Medical College Mumbai), M.S., M.Ch (Gold Medal) Urology, KGMU Lucknow', 'MBBS, MS, M.Ch Urology (KGMU)', 'Chief Consultant Urologist & Andrologist', 'Urology', 'urology', '/hospital-assets/doctors/krishnakumarbhandari.jpeg', '+91 9161103325', 500, '10:00 AM - 04:00 PM'),
  ('dr-shiv-narayan-pandey', 'Dr. Shiv Narayan Pandey', 'MBBS, DrNB Neurosurgery, Neuro Endoscopy (Brain and Spine), FMISS, Global Spine Diploma (AO Spine)', 'MBBS, DrNB Neurosurgery, FMISS, AO Spine', 'Consultant Brain and Spine Surgeon, Neurosurgeon', 'Neurosurgery', 'neurosurgery', '/hospital-assets/doctors/shivnarayanpandey.jpeg', '+91 9161103325', 600, '10:00 AM - 04:00 PM'),
  ('dr-raviraj-singh', 'Dr. Raviraj Singh', 'M.S., Anorectal Surgeon', 'M.S. (Anorectal Surgery)', 'Senior Consultant Anorectal Surgeon & Proctologist', 'Anorectal Surgery', 'anorectal-surgery', '/hospital-assets/doctors/rajivsingh.jpeg', '+91 9161103325', 450, '10:00 AM - 05:00 PM')
on conflict (slug) do update set department_slug = excluded.department_slug;

-- ---------------------------------------------------------------------------
-- When each doctor sees patients
-- ---------------------------------------------------------------------------
create table public.doctor_schedules (
  id             uuid primary key default gen_random_uuid(),
  doctor_id      uuid not null references public.doctors (id) on delete cascade,
  weekday        smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  -- null = every week; {2,4} = the 2nd and 4th such weekday of the month.
  weeks_of_month smallint[] check (weeks_of_month <@ array[1, 2, 3, 4, 5]::smallint[] and cardinality(weeks_of_month) > 0),
  start_time     time not null,
  end_time       time not null check (end_time > start_time),
  slot_minutes   int not null default 15 check (slot_minutes between 5 and 120),
  unique (doctor_id, weekday, start_time)
);

-- Every-day doctors
insert into public.doctor_schedules (doctor_id, weekday, start_time, end_time)
select d.id, day, h.start_time, h.end_time
from (values
  ('dr-brijendra-verma', time '09:00', time '18:00'),
  ('dr-apoorva-shrivastava', time '09:30', time '17:00'),
  ('dr-surbhi-mishra', time '10:00', time '16:30'),
  ('dr-raviraj-singh', time '10:00', time '17:00')
) as h (slug, start_time, end_time)
join public.doctors d using (slug)
cross join generate_series(0, 6) as day;

-- Visiting specialists
insert into public.doctor_schedules (doctor_id, weekday, weeks_of_month, start_time, end_time)
select d.id, 0, v.weeks, time '10:00', time '16:00'
from (values
  ('dr-krishna-kumar-bhandari', null::smallint[]),
  ('dr-shiv-narayan-pandey', array[2, 4]::smallint[])
) as v (slug, weeks)
join public.doctors d using (slug);

-- ---------------------------------------------------------------------------
-- Shared roles for the doctor and founder apps. Like reception_users, rows are
-- added only from the SQL editor, and both roles need the second factor.
-- ---------------------------------------------------------------------------
create table public.staff_roles (
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('doctor', 'founder')),
  doctor_id  uuid references public.doctors (id),
  created_at timestamptz not null default now(),
  primary key (user_id, role),
  check ((role = 'doctor') = (doctor_id is not null))
);

-- The signed-in doctor, or null.
create or replace function private.my_doctor_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.doctor_id from public.staff_roles r
  where r.user_id = (select auth.uid()) and r.role = 'doctor'
    and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;

create or replace function private.is_founder()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and exists (select 1 from public.staff_roles r where r.user_id = (select auth.uid()) and r.role = 'founder');
$$;

-- ---------------------------------------------------------------------------
-- Booking enquiries from the website
-- ---------------------------------------------------------------------------
create sequence public.enquiry_ref_seq start 1001;

create table public.booking_enquiries (
  id              uuid primary key default gen_random_uuid(),
  enquiry_ref     text not null unique default ('ENQ-' || nextval('public.enquiry_ref_seq')),
  patient_name    text not null check (char_length(patient_name) between 2 and 120),
  phone           text not null check (phone ~ '^[6-9][0-9]{9}$'),
  email           text check (char_length(email) <= 254),
  age             int not null check (age between 0 and 120),
  gender          text check (gender in ('Male', 'Female', 'Other')),
  booked_for      text not null default 'self' check (booked_for in ('self', 'other')),
  -- null = the patient is not sure which department they need
  department_slug text references public.departments (slug),
  concern         text check (char_length(concern) <= 600),
  duration        text check (char_length(duration) <= 40),
  severity        text check (char_length(severity) <= 40),
  preferred_date  date not null,
  preferred_time  time not null,
  language        text not null default 'en' check (language in ('en', 'hi')),
  consent_at      timestamptz not null default now(),
  status          text not null default 'New' check (status in ('New', 'Contacted', 'Confirmed', 'Closed')),
  handled_by      text,
  closed_reason   text check (char_length(closed_reason) <= 300),
  appointment_id  uuid references public.appointments (id),
  created_at      timestamptz not null default now()
);
create index booking_enquiries_status_idx on public.booking_enquiries (status, created_at desc);
create index booking_enquiries_phone_idx on public.booking_enquiries (phone, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['booking_enquiries', 'doctor_schedules'] loop
    execute format('create trigger audit_%1$s after insert or update on public.%1$I
                    for each row execute function private.audit_row()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- WhatsApp queue: nothing is 'Sent' until the sender has really sent it
-- ---------------------------------------------------------------------------
alter table public.notifications
  alter column delivery_status set default 'Queued',
  alter column sent_at drop default,
  add column template_params jsonb check (jsonb_typeof(template_params) = 'array'),
  add column language text not null default 'en' check (language in ('en', 'hi')),
  add column provider_message_id text,
  add column claimed_at timestamptz,
  drop constraint notifications_template_type_check,
  add constraint notifications_template_type_check
    check (template_type in ('enquiry_received', 'appointment_confirmation', 'reminder', 'doctor_reschedule', 'general'));
create index notifications_queue_idx on public.notifications (created_at) where delivery_status = 'Queued';

comment on column public.notifications.delivery_status is
  'Queued until supabase/functions/send-whatsapp hands the message to WhatsApp.';

-- ---------------------------------------------------------------------------
-- Privileges and policies
-- ---------------------------------------------------------------------------
alter table public.departments       enable row level security;
alter table public.doctor_schedules  enable row level security;
alter table public.staff_roles       enable row level security;
alter table public.booking_enquiries enable row level security;

revoke all on public.departments, public.doctor_schedules, public.staff_roles, public.booking_enquiries from anon, authenticated;
revoke all on sequence public.enquiry_ref_seq from anon, authenticated;

grant select on public.departments, public.doctor_schedules, public.staff_roles, public.booking_enquiries to authenticated;
grant update (status, handled_by, closed_reason, appointment_id) on public.booking_enquiries to authenticated;
grant insert (template_params, language) on public.notifications to authenticated;

revoke all on function private.local_now(), private.my_doctor_id(), private.is_founder() from public;
grant execute on function private.local_now(), private.my_doctor_id(), private.is_founder() to authenticated;

create policy "own role rows" on public.staff_roles
  for select to authenticated using (user_id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['departments', 'doctor_schedules', 'booking_enquiries'] loop
    execute format('create policy "reception read" on public.%I for select to authenticated
                    using ((select private.is_reception()))', t);
  end loop;

  -- Shared, non-personal lists
  foreach t in array array['departments', 'doctors', 'doctor_schedules', 'doctor_leaves'] loop
    execute format('create policy "doctor read" on public.%I for select to authenticated
                    using ((select private.my_doctor_id()) is not null)', t);
  end loop;

  -- The founder sees operations and money, not patient files or messages.
  foreach t in array array['departments', 'doctors', 'doctor_schedules', 'doctor_leaves', 'appointments',
                           'admissions', 'payments', 'booking_enquiries'] loop
    execute format('create policy "founder read" on public.%I for select to authenticated
                    using ((select private.is_founder()))', t);
  end loop;
end $$;

create policy "reception update" on public.booking_enquiries for update to authenticated
  using ((select private.is_reception())) with check ((select private.is_reception()));

-- A doctor sees only their own bookings and the patients in them.
create policy "doctor reads own bookings" on public.appointments for select to authenticated
  using (doctor_id = (select private.my_doctor_id()));
create policy "doctor reads own patients" on public.patients for select to authenticated
  using (exists (select 1 from public.appointments a
                 where a.patient_id = patients.id and a.doctor_id = (select private.my_doctor_id())));
create index appointments_patient_idx on public.appointments (patient_id);

-- ---------------------------------------------------------------------------
-- Free slots
-- ---------------------------------------------------------------------------
create or replace function private.free_slots(p_doctor_id uuid, p_date date)
returns table (slot time)
language sql
stable
security invoker
set search_path = ''
as $$
  select g::time
  from public.doctors d
  join public.doctor_schedules s on s.doctor_id = d.id
  cross join lateral generate_series(
    p_date + s.start_time,
    p_date + s.end_time - make_interval(mins => s.slot_minutes),
    make_interval(mins => s.slot_minutes)) as g
  where d.id = p_doctor_id
    and s.weekday = extract(dow from p_date)
    and (s.weeks_of_month is null or (extract(day from p_date)::int - 1) / 7 + 1 = any (s.weeks_of_month))
    and g > private.local_now()
    and (d.is_available_today or p_date <> private.local_now()::date)
    and not exists (select 1 from public.doctor_leaves l
                    where l.doctor_id = d.id and l.status = 'approved' and p_date between l.start_date and l.end_date)
    and not exists (select 1 from public.appointments a
                    where a.doctor_id = d.id and a.appointment_date = p_date
                      and a.time_slot = to_char(g, 'HH12:MI AM')
                      and a.appointment_status not in ('Cancelled', 'No Show'));
$$;

-- The free slot nearest to the asked time, on the first possible day from the
-- asked date. With a doctor given, only that doctor is considered.
create or replace function private.nearest_slot(p_department text, p_doctor_id uuid, p_date date, p_time time)
returns table (doctor_id uuid, slot_date date, slot_time time)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.id, day::date, f.slot
  from generate_series(
         greatest(p_date, private.local_now()::date)::timestamp,
         greatest(p_date, private.local_now()::date) + interval '45 days',
         interval '1 day') as day
  join public.doctors d
    on case when p_doctor_id is null then d.department_slug = p_department else d.id = p_doctor_id end
  cross join lateral private.free_slots(d.id, day::date) f
  order by day, abs(extract(epoch from (f.slot - p_time))), f.slot, d.name
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Website: send an enquiry. Returns only the reference number.
-- ---------------------------------------------------------------------------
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

  -- The text has nothing the sender typed, so the form cannot be used to send
  -- someone else a message of their choosing.
  insert into public.notifications (recipient_name, phone_number, template_type, message_content, template_params, language)
  values (v_name, '+91 ' || p_phone, 'enquiry_received',
    case p_language
      when 'hi' then 'माया हॉस्पिटल: आपकी बुकिंग पूछताछ ' || v_ref || ' हमें मिल गई है। हम जल्द ही आपसे संपर्क करेंगे। आपात स्थिति में +91 9839752108 पर कॉल करें।'
      else 'Maya Hospital: your booking enquiry ' || v_ref || ' has been conveyed to our reception. We will reach out to you shortly. In an emergency, call +91 9839752108.'
    end,
    jsonb_build_array(v_ref), p_language);

  return v_ref;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reception: see the slot the enquiry would get, then confirm it
-- ---------------------------------------------------------------------------
create or replace function public.suggest_enquiry_slot(p_enquiry_id uuid, p_doctor_id uuid default null, p_date date default null)
returns table (doctor_id uuid, slot_date date, time_slot text)
language sql
stable
security invoker
set search_path = ''
as $$
  select n.doctor_id, n.slot_date, to_char(n.slot_time, 'HH12:MI AM')
  from public.booking_enquiries e
  cross join lateral private.nearest_slot(e.department_slug, p_doctor_id, coalesce(p_date, e.preferred_date), e.preferred_time) n
  where e.id = p_enquiry_id;
$$;

-- Leave p_date and p_slot empty to let the database pick the slot.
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
  v_when text;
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
    insert into public.patients (full_name, phone, email, gender, age)
    values (e.patient_name, '+91 ' || e.phone, e.email, v_gender, e.age)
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

  v_when := to_char(v_date, 'FMDD Mon YYYY');
  insert into public.notifications (recipient_name, phone_number, template_type, message_content, template_params, language)
  values (a.patient_name, a.patient_phone, 'appointment_confirmation',
    case e.language
      when 'hi' then 'माया हॉस्पिटल: आपका अपॉइंटमेंट ' || a.booking_ref || ' पक्का हो गया है। ' || d.name || ', ' || v_when || ', ' || v_slot || '। कृपया 15 मिनट पहले पहुँचें।'
      else 'Maya Hospital: your appointment ' || a.booking_ref || ' is confirmed with ' || d.name || ' on ' || v_when || ' at ' || v_slot || '. Please arrive 15 minutes early.'
    end,
    jsonb_build_array(a.booking_ref, d.name, v_when, v_slot), e.language);

  return a;
end;
$$;

create or replace function public.close_booking_enquiry(p_enquiry_id uuid, p_handled_by text, p_reason text)
returns public.booking_enquiries
language plpgsql
security invoker
set search_path = ''
as $$
declare e public.booking_enquiries;
begin
  update public.booking_enquiries set status = 'Closed', handled_by = p_handled_by, closed_reason = p_reason
   where id = p_enquiry_id and status in ('New', 'Contacted')
  returning * into e;
  if not found then
    raise exception 'This enquiry has already been handled.' using errcode = 'P0001';
  end if;
  return e;
end;
$$;

revoke all on function private.free_slots(uuid, date), private.nearest_slot(text, uuid, date, time) from public;
grant execute on function private.free_slots(uuid, date), private.nearest_slot(text, uuid, date, time) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.suggest_enquiry_slot(uuid, uuid, date)',
    'public.confirm_booking_enquiry(uuid, text, uuid, date, text, text)',
    'public.close_booking_enquiry(uuid, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

revoke all on function public.submit_booking_enquiry(text, text, int, date, time, boolean, text, text, text, text, text, text, text, text) from public;
grant execute on function public.submit_booking_enquiry(text, text, int, date, time, boolean, text, text, text, text, text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- WhatsApp sender (runs with the service role only)
-- ---------------------------------------------------------------------------
-- Messages older than a day are stale, so they are failed instead of sent.
create or replace function public.claim_whatsapp_messages(p_limit int default 20)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications set delivery_status = 'Failed', error_message = 'Not sent within a day'
   where delivery_status = 'Queued' and created_at < now() - interval '1 day';
  -- Claimed rows are skipped by other runs; a crashed run frees them after 5 minutes.
  return query
    update public.notifications n set claimed_at = now()
     where n.id in (
       select q.id from public.notifications q
        where q.delivery_status = 'Queued'
          and (q.claimed_at is null or q.claimed_at < now() - interval '5 minutes')
        order by q.created_at
        limit least(p_limit, 50)
        for update skip locked)
    returning n.*;
end;
$$;
revoke all on function public.claim_whatsapp_messages(int) from public, anon, authenticated;
grant execute on function public.claim_whatsapp_messages(int) to service_role;
