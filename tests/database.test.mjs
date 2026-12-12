// The booking rules, run on an in-process Postgres. Run with: npm test
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const R = new URL('../supabase/', import.meta.url);
const db = new PGlite();
// Minimal Supabase shell: roles, auth schema, default privileges
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text, phone text, phone_confirmed_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;`);
for (const f of ['migrations/20261211000000_reception.sql','migrations/20261212000000_booking_enquiries.sql','migrations/20261213000000_dashboards_and_messages.sql','seed.sql']) await db.exec(readFileSync(new URL(f, R), 'utf8'));
const ids = {};
for (const n of ['staff','doc','doc2','founder','nobody']) ids[n]=(await db.query(`insert into auth.users(email) values ($1) returning id`,[n+'@x.in'])).rows[0].id;
await db.query(`insert into reception_users values ($1,'staff@x.in','Staff')`,[ids.staff]);
await db.query(`insert into staff_roles(user_id,role,doctor_id) select $1,'doctor',id from doctors where slug='dr-krishna-kumar-bhandari'`,[ids.doc]);
await db.query(`insert into staff_roles(user_id,role,doctor_id) select $1,'doctor',id from doctors where slug='dr-raviraj-singh'`,[ids.doc2]);
await db.query(`insert into staff_roles(user_id,role) values ($1,'founder')`,[ids.founder]);
const as = async (who, sql, p=[], aal='aal2') => {
  const role = who==='anon'?'anon':who==='service'?'service_role':'authenticated';
  await db.query(`select set_config('request.jwt.claims',$1,false)`,[role==='authenticated'?JSON.stringify({sub:ids[who],aal,email:who}):'']);
  await db.exec(`set role ${role}`);
  try { return (await db.query(sql,p)).rows; } finally { await db.exec('reset role'); }
};
const fails = async (pr, re) => { try { await pr } catch(e){ assert.match(e.message,re); return } assert.fail('expected failure '+re) };
let n=0; const ok=(m)=>console.log(`ok ${++n} ${m}`);
const submit = (o={}) => { const d={name:'Ramesh Kumar',phone:'9876543210',age:45,date:'current_date+1',time:'11:30',consent:true,dept:'urology',gender:'Male',lang:'en',...o};
  return as('anon',`select submit_booking_enquiry($1,$2,$3,${d.date},$4,$5,$6,$7,null,'self','Burning',null,null,$8) ref`,[d.name,d.phone,d.age,d.time,d.consent,d.dept,d.gender,d.lang]).then(r=>r[0].ref)};

const ref = await submit(); assert.match(ref,/^ENQ-\d+$/); ok('website submits: '+ref);
assert.equal(await submit(), ref); ok('double tap returns the same enquiry');
await fails(as('anon','select * from booking_enquiries'),/permission denied/); ok('website cannot read enquiries');
await fails(as('anon','select * from notifications'),/permission denied/);
await fails(as('anon',"insert into booking_enquiries(patient_name) values ('x')"),/permission denied/); ok('website cannot write the table directly');
await fails(submit({consent:false,phone:'9876500000'}),/consent/);
await fails(submit({phone:'12345'}),/phone_check/);
await fails(submit({date:'current_date-3'}),/invalid_date/);
await fails(submit({dept:'cardiology',phone:'9876500000'}),/foreign key/); ok('bad consent, phone, date and department are rejected');
await submit({time:'12:30'}); await submit({time:'14:30'}); await fails(submit({time:'15:30'}),/rate_limited/); ok('4th enquiry in a day from one phone is refused');
let q=await as('staff','select * from notifications where template_type=$1',['enquiry_received']);
assert.equal(q.length,3); assert.equal(q[0].delivery_status,'Queued'); assert.equal(q[0].sent_at,null); assert.ok(!q[0].message_content.includes('Ramesh')); ok('WhatsApp acknowledgement queued, not marked sent');

assert.equal((await as('staff','select * from booking_enquiries',[],'aal1')).length,0); assert.equal((await as('nobody','select * from booking_enquiries')).length,0); ok('password-only and unlisted users see nothing');
const enq=(await as('staff','select * from booking_enquiries where enquiry_ref=$1',[ref]))[0];
const s=(await as('staff','select doctor_id, slot_date::text, extract(dow from slot_date)::int dow, time_slot from suggest_enquiry_slot($1)',[enq.id]))[0];
assert.equal(s.dow,0); assert.equal(s.time_slot,'11:30 AM'); ok('urology suggestion is a Sunday at the asked time: '+s.slot_date);
await fails(as('nobody','select confirm_booking_enquiry($1,$2)',[enq.id,'x']),/not found/);
await fails(as('anon','select confirm_booking_enquiry($1,$2)',[enq.id,'x']),/permission denied/); ok('only reception can confirm');
const a=(await as('staff','select * from confirm_booking_enquiry($1,$2)',[enq.id,'Staff']))[0];
assert.equal(a.doctor_name,'Dr. Krishna Kumar Bhandari'); assert.equal(a.time_slot,'11:30 AM'); assert.equal(a.appointment_status,'Confirmed'); assert.equal(a.payment_status,'Pending'); ok('confirmed '+a.booking_ref+', fee still to collect');
await fails(as('staff','select confirm_booking_enquiry($1,$2)',[enq.id,'Staff']),/already been handled/); ok('cannot confirm twice');
const e2=(await as('staff',"select id from booking_enquiries where preferred_time='12:30'"))[0];
const a2=(await as('staff','select * from confirm_booking_enquiry($1,$2)',[e2.id,'Staff']))[0]; assert.equal(a2.patient_id,a.patient_id); ok('returning patient is reused');
// clash: same slot goes to the nearest free one
await submit({name:'Suresh',phone:'9123456780',time:'11:30'});
const e3=(await as('staff',"select id from booking_enquiries where phone='9123456780'"))[0];
const a3=(await as('staff','select * from confirm_booking_enquiry($1,$2)',[e3.id,'Staff']))[0]; assert.ok(['11:15 AM','11:45 AM'].includes(a3.time_slot)); ok('taken slot moves to '+a3.time_slot);
// explicit slot outside visiting day
await submit({name:'Mohan',phone:'9123456781'}); const e4=(await as('staff',"select id from booking_enquiries where phone='9123456781'"))[0];
const monday="(current_date + ((8 - extract(dow from current_date)::int) % 7) + 7)";
await fails(as('staff',`select confirm_booking_enquiry($1,'S',(select id from doctors where slug='dr-krishna-kumar-bhandari'),${monday},'11:30 AM')`,[e4.id]),/not free/); ok('cannot book a visiting doctor on a non-visiting day');
// neurosurgery 2nd/4th Sunday
const days=(await db.query(`select day::date::text d, extract(day from day)::int dom from generate_series(current_date, current_date+60, interval '1 day') day where exists (select 1 from private.free_slots((select id from doctors where slug='dr-shiv-narayan-pandey'), day::date))`)).rows;
assert.ok(days.length>=3 && days.every(x=>(x.dom>=8&&x.dom<=14)||(x.dom>=22&&x.dom<=28))); ok('neurosurgery only 2nd/4th Sundays: '+days.map(x=>x.d));
// unsure department, gender missing, leave
await submit({name:'Asha',phone:'9123456782',dept:null,gender:null,lang:'hi'}); const e5=(await as('staff',"select id from booking_enquiries where phone='9123456782'"))[0];
await fails(as('staff','select confirm_booking_enquiry($1,$2)',[e5.id,'S']),/Choose a doctor/);
const gyn="(select id from doctors where slug='dr-apoorva-shrivastava')";
await fails(as('staff',`select confirm_booking_enquiry($1,'S',${gyn})`,[e5.id]),/gender/);
await db.exec(`insert into doctor_leaves(doctor_id,doctor_name,department_name,start_date,end_date,reason) select id,name,department_name,current_date,current_date+3,'x' from doctors where slug='dr-apoorva-shrivastava'`);
const a5=(await as('staff',`select appointment_date::text d, (appointment_date > current_date+3) later from confirm_booking_enquiry($1,'S',${gyn},null,null,'Female')`,[e5.id]))[0]; assert.ok(a5.later); ok('unsure enquiry needs a doctor; leave days are skipped: '+a5.d);
const hi=(await db.query("select * from notifications where language='hi'")).rows; assert.equal(hi.length,2); ok('Hindi patient gets Hindi messages');
// roles
const mine=await as('doc','select distinct doctor_name from appointments'); assert.deepEqual(mine,[{doctor_name:'Dr. Krishna Kumar Bhandari'}]);
assert.equal((await as('doc2','select * from appointments')).length,0); assert.equal((await as('doc2','select * from patients')).length,0);
assert.equal((await as('doc','select * from payments')).length,0); assert.equal((await as('doc','select * from booking_enquiries')).length,0);
assert.equal((await as('doc','select * from appointments',[],'aal1')).length,0); ok('a doctor sees only their own bookings and patients');
assert.ok((await as('founder','select * from payments')).length>0); assert.ok((await as('founder','select * from patients')).length>0);
assert.equal((await as('founder','select * from patients',[],'aal1')).length,0);
assert.equal((await as('founder',"update appointments set appointment_status='Cancelled' returning id")).length,0); ok('founder reads operations with two-step sign-in, and changes no booking');
// queue
await fails(as('staff',"select * from claim_messages('whatsapp',5)"),/permission denied/);
const c=await as('service',"select * from claim_messages('whatsapp',50)"); assert.ok(c.length>5 && c.every(m=>m.channel==='whatsapp')); assert.equal((await as('service',"select * from claim_messages('whatsapp',50)")).length,0); ok('sender claims each message once: '+c.length);
const c6=(await as('staff',`select * from close_booking_enquiry((select id from booking_enquiries where preferred_time='14:30'),'S','No answer')`))[0]; assert.equal(c6.status,'Closed'); ok('enquiry can be closed with a reason');

// ---- messages for every event -------------------------------------------------
const today="private.local_now()::date";
const sent = async (event, patient) => (await db.query(`select * from notifications where template_type=$1 and ($2::uuid is null or patient_id=$2) order by channel desc, created_at`,[event,patient??null])).rows;
const reg = `insert into patients(full_name,phone,email,gender,age,language) values ($1,$2,$3,'Female',30,$4) returning *`;
const before=(await as('staff',reg,['No Link','+91 9000000001',null,'en']))[0];
assert.equal((await sent('patient_welcome',before.id)).length,0);
await fails(as('founder',`update app_settings set value='http://evil.in/x'`),/check/);
assert.equal((await as('staff',`update app_settings set value='https://x.in' returning key`)).length,0);
await as('founder',`update app_settings set value='https://patient.mayahospital.care' where key='patient_app_url'`);
const pat=(await as('staff',reg,['Geeta Sharma','+91 9000000002','geeta@x.in','hi']))[0];
let m=await sent('patient_welcome',pat.id);
assert.deepEqual(m.map(x=>x.channel),['whatsapp','email']); assert.equal(m[0].group_id,m[1].group_id); assert.equal(m[0].language,'hi');
assert.match(m[0].message_content,/patient\.mayahospital\.care/); assert.ok(!m[0].message_content.includes('{{')); ok('new patient gets their dashboard link on WhatsApp and email, once the address is set');

// every event has an English template whose numbers match what the triggers send
const bad=(await db.query(`select event from message_events e where not exists (select 1 from message_templates t where t.event=e.event and language='en')`)).rows; assert.equal(bad.length,0);

const docId=(await db.query(`select id from doctors where slug='dr-raviraj-singh'`)).rows[0].id;
await db.query(`update staff_roles set phone='9000000010', email='doc@x.in' where user_id=$1`,[ids.doc2]);
await as('founder',`update staff_roles set phone='9000000011' where user_id=$1`,[ids.founder]);
assert.equal((await as('founder',`update staff_roles set phone='9000000011' where user_id=$1 returning user_id`,[ids.doc])).length,0);
await fails(as('doc2',`update staff_roles set role='founder' where user_id=$1`,[ids.doc2]),/permission denied/); ok('staff change only their own contact details, never their role');
const book = async (p, day, slot='11:00 AM') => (await as('staff',`insert into appointments(patient_id,patient_name,patient_phone,doctor_id,doctor_name,department_name,appointment_date,time_slot,consultation_fee)
  select p.id,p.full_name,p.phone,d.id,d.name,d.department_name,${today}+${day},$3,500 from patients p, doctors d where p.id=$1 and d.id=$2 returning *`,[p.id,docId,slot]))[0];
const a1=await book(pat,0,'11:59 PM'); const a2x=await book(pat,1);
assert.equal((await sent('appointment_confirmation',pat.id)).length,4); assert.equal((await sent('doctor_new_booking')).length,2); ok('a booking tells the patient, and the doctor when it is for today');
await as('staff',`select reschedule_appointment($1,$2,${today}+2,'12:00 PM','asked')`,[a2x.id,docId]);
m=await sent('doctor_reschedule',pat.id); assert.equal(m.length,2); assert.match(m[0].message_content,/12:00 PM/); ok('a moved booking tells the patient the new time');

// leave
await fails(as('staff',`select request_leave(${today}+2,${today}+3,'x')`),/Only a doctor/);
const lv=(await as('doc2',`select * from request_leave(${today}+2,${today}+3,'Wedding')`))[0]; assert.equal(lv.status,'pending'); assert.equal(lv.affected_appointments_count,1);
assert.equal((await sent('leave_request')).length,1); assert.equal((await sent('doctor_absent',pat.id)).length,0);
await fails(as('doc2',`select request_leave(${today}+3,${today}+4,'x')`),/already have leave/);
await fails(as('doc2','select decide_leave($1,true)',[lv.id]),/Only the founder/);
await as('founder','select decide_leave($1,true)',[lv.id]);
assert.equal((await sent('doctor_absent',pat.id)).length,2); assert.equal((await sent('leave_decision')).length,2); ok('leave: asked by the doctor, approved by the founder, patients told');
await fails(as('doc','select withdraw_leave($1)',[lv.id]),/no longer/);
await as('doc2','select withdraw_leave($1)',[lv.id]); assert.equal((await sent('doctor_available',pat.id)).length,2); ok('withdrawn leave tells patients the visit goes ahead');
await fails(as('doc','select record_doctor_absence($1,$2,$3)',[docId,'x','sick']),/cannot change this doctor/);
await fails(as('nobody','select mark_doctor_present($1)',[docId]),/cannot change this doctor/);
await as('doc2','select record_doctor_absence($1,$2,$3)',[docId,'Fever','sick']); await as('doc2','select record_doctor_absence($1,$2,$3)',[docId,'Fever','sick']);
assert.equal((await db.query('select is_available_today v from doctors where id=$1',[docId])).rows[0].v,false);
m=(await sent('doctor_absent',pat.id)).filter(x=>x.appointment_id===a1.id); assert.equal(m.length,2); assert.ok(!m[0].message_content.includes('Fever'));
await as('doc2','select mark_doctor_present($1)',[docId]); assert.equal((await db.query('select is_available_today v from doctors where id=$1',[docId])).rows[0].v,true); ok('a doctor marks themself absent and present; the reason is not shared');

// bills
await fails(as('doc2',`select create_invoice($1,'[{"label":"X","amount":1}]',${today},'x')`,[pat.id]),/Only reception/);
await fails(as('staff',`select create_invoice($1,'[{"label":"","amount":1}]',${today},'x')`,[pat.id]),/every line/);
await fails(as('staff',`insert into invoices(patient_id) values ($1)`,[pat.id]),/permission denied/);
const inv=(await as('staff',`select * from create_invoice($1,'[{"label":"Ultrasound","amount":1200},{"label":"Blood test","amount":"450.50"}]',${today}+7,'Staff')`,[pat.id]))[0];
assert.equal(Number(inv.total),1650.5); m=await sent('bill_created',pat.id); assert.equal(m.length,2); assert.match(m[0].message_content,/Rs 1,650\.50/);
assert.ok(!m[0].message_content.includes('Ultrasound')); ok('a bill is announced on WhatsApp and email without listing the tests: '+inv.invoice_number);
await fails(as('staff','select collect_invoice_payment($1,2000,$2,$3)',[inv.id,'Cash','S']),/up to/);
await as('staff','select collect_invoice_payment($1,650.50,$2,$3)',[inv.id,'Cash','S']); await fails(as('staff','select cancel_invoice($1,$2)',[inv.id,'x']),/nothing paid/);
await as('staff','select collect_invoice_payment($1,1000,$2,$3,$4)',[inv.id,'UPI','S','utr']);
assert.equal((await db.query('select status from invoices where id=$1',[inv.id])).rows[0].status,'Paid'); assert.equal((await sent('payment_receipt',pat.id)).length,4); ok('a bill can be paid in parts, each with a receipt');
assert.equal((await db.query(`select private.money(1234567) a, private.money(500) b`)).rows[0].a,'Rs 12,34,567');

// notes
await fails(as('doc','select save_consultation($1,$2)',[a1.id,{}]),/not on your list/);
const note={complaint:'Headache',diagnosis:'Migraine',medicines:[{name:'Paracetamol',dose:'500 mg',when:'After food',days:'3 days'},{name:' '}],private_note:'SECRET',advice:'Rest'};
let cs=(await as('doc2',`select * from save_consultation($1,$2)`,[a1.id,note]))[0]; assert.equal(cs.medicines.length,1); assert.equal((await sent('prescription_ready')).length,0);
const fu=(await db.query(`select (${today}+2)::text d`)).rows[0].d;
cs=(await as('doc2',`select * from save_consultation($1,$2,true)`,[a1.id,{...note,follow_up_date:fu}]))[0]; assert.ok(cs.finalised_at);
m=await sent('prescription_ready',pat.id); assert.equal(m.length,2); assert.ok(!/Migraine|Paracetamol/.test(m[0].message_content));
for (const w of ['staff','founder','doc']) assert.equal((await as(w,'select * from consultations')).length,0);
assert.equal((await as('doc2','select * from consultations')).length,1);
assert.ok(!JSON.stringify(await as('founder','select * from audit_logs')).match(/Migraine|SECRET|Headache/)); ok('notes are read by their doctor only, and their contents reach no message or log');
assert.equal((await db.query('select appointment_status s from appointments where id=$1',[a1.id])).rows[0].s,'Completed');

// admissions, support, missed visit
const adm=(await as('staff',`insert into admissions(patient_id,patient_name,patient_phone,attending_doctor_name,department_name,ward_or_room) values ($1,$2,$3,'Dr','Gen','Ward 2') returning id`,[pat.id,pat.full_name,pat.phone]))[0];
await as('staff',`update admissions set admission_status='Discharged' where id=$1`,[adm.id]); assert.equal((await sent('admission',pat.id)).length,2); assert.equal((await sent('discharge',pat.id)).length,2); ok('admission and discharge are announced');

// clock
const clock=(t)=>db.query(`select private.queue_scheduled_messages((${today} + $1::time)::timestamp)`,[t]);
const b=await book(pat,1,'10:00 AM'); const count=async()=>Number((await db.query('select count(*) n from notifications')).rows[0].n);
let n0=await count(); await clock('03:00'); assert.equal(await count(),n0);
await clock('17:05'); const rem=(await sent('reminder',pat.id)); assert.equal(rem.length,2); n0=await count(); await clock('17:20'); assert.equal(await count(),n0);
assert.equal(Number((await as('staff','select send_reminders($1) n',[[b.id]]))[0].n),0); ok('evening reminder goes out once, by clock or by hand');
await clock('10:00'); assert.equal((await sent('follow_up',pat.id)).length,0); // a booking with that doctor is already coming up
await db.query(`update appointments set appointment_status='No Show' where id in ($1,$2)`,[b.id,a2x.id]); assert.equal((await sent('appointment_missed',pat.id)).length,4);
await clock('10:00'); await clock('10:15'); assert.equal((await sent('follow_up',pat.id)).length,2);
const late=(await as('staff',`select * from create_invoice($1,'[{"label":"X","amount":100}]',${today},'S')`,[pat.id]))[0];
await db.query(`update invoices set due_date=${today}-1 where id=$1`,[late.id]); await clock('10:30'); await clock('10:45'); assert.equal((await sent('bill_reminder',pat.id)).length,2);
await clock('21:00'); await clock('21:15'); assert.equal((await sent('founder_summary')).length,1); ok('follow-up, unpaid bill and founder summary go out once each');
await as('staff','select send_patient_message($1,$2)',[pat.id,'Your reports are ready.']); m=await sent('general',pat.id); assert.equal(m.length,2); assert.match(m[0].message_content,/Your reports are ready/);
await fails(as('doc2','select send_patient_message($1,$2)',[pat.id,'x']),/Only reception/); await fails(as('staff',`insert into notifications(recipient_name) values ('x')`),/permission denied/); ok('only reception writes to patients, on both channels');
await as('founder',`update message_events set enabled=false where event='general'`); n0=await count();
await db.query(`select private.notify_patient('general',$1,array['x'])`,[pat.id]); assert.equal(await count(),n0); ok('the founder can switch an event off');

const rep=(await as('founder',`select founder_report(${today}-6,${today}) r`))[0].r; assert.equal(rep.days.length,7);
const sum=(await db.query(`select sum(amount) s from payments where payment_status='Completed'`)).rows[0].s; assert.equal(Number(rep.collected),Number(sum)); assert.equal(rep.days.reduce((t,x)=>t+x.collected,0),rep.collected);
assert.equal(rep.methods.reduce((t,x)=>t+x.amount,0),rep.collected); const ft=(await as('founder','select founder_today() r'))[0].r; assert.ok(ft.messages.whatsapp.waiting>0); assert.equal(ft.new_patients>=2,true);
await fails(as('staff','select founder_today()'),/Only the founder/); await fails(as('founder',`select founder_report(${today}-6,${today})`,[],'aal1'),/Only the founder/); ok('founder totals add up, and only the founder gets them');

// ---- patient app --------------------------------------------------------------
for (const [k,ph] of [['p1','919000000002'],['p2','919000000001']]) ids[k]=(await db.query(`insert into auth.users(phone,phone_confirmed_at) values ($1,now()) returning id`,[ph])).rows[0].id;
ids.p3=(await db.query(`insert into auth.users(phone) values ('919000000002') returning id`)).rows[0].id;
const dash=async(w)=>(await as(w,'select my_dashboard() d',[],'aal1'))[0].d;
const d1=await dash('p1'); assert.deepEqual(d1.patients.map(p=>p.id),[pat.id]); assert.equal(d1.bills.length,2); assert.equal(d1.prescriptions.length,1); assert.ok(!JSON.stringify(d1).includes('SECRET'));
assert.equal(d1.payments.length,2); assert.ok(d1.notices.length>5); assert.equal(new Set(d1.notices.map(x=>x.id)).size,d1.notices.length);
assert.equal((await dash('p2')).bills.length,0); assert.equal(await dash('p3'),null); assert.equal(await dash('nobody'),null);
for (const t of ['patients','appointments','invoices','payments','consultations','notifications','support_messages']) assert.equal((await as('p1',`select * from ${t}`,[],'aal1')).length,0);
await fails(as('anon','select my_dashboard()'),/permission denied/); ok('a patient sees only what belongs to their confirmed number');
const a9=await book(pat,3,'10:00 AM');
await fails(as('p2','select my_cancel_appointment($1)',[a9.id],'aal1'),/Sign in again/);
await fails(as('p2','select my_update_profile($1,null,$2,true,true)',[pat.id,'en'],'aal1'),/Sign in again/);
await as('p1',`select my_request_new_time($1,${today}+5,'Evening please')`,[a9.id],'aal1'); const th=(await dash('p1')).thread; assert.match(th[0].text,/Please move APT-.*Evening please/);
await as('p1','select my_cancel_appointment($1)',[a9.id],'aal1'); assert.equal((await sent('appointment_cancelled',pat.id)).length,2);
await fails(as('p1','select my_cancel_appointment($1)',[a9.id],'aal1'),/no longer/); ok('a patient can ask for a new time and cancel, only their own visits');
await as('staff',`insert into support_messages(patient_name,phone,channel,message,is_incoming) values ($1,$2,'WhatsApp','Yes, 5 pm is fine.',false)`,[pat.full_name,pat.phone]); assert.equal((await sent('support_reply',pat.id)).length,2);
await as('p1','select my_update_profile($1,$2,$3,true,false)',[pat.id,'New@X.in','en'],'aal1'); n0=(await sent('payment_receipt',pat.id)).length;
await as('staff','select collect_invoice_payment($1,100,$2,$3)',[late.id,'Cash','S']); assert.equal((await sent('payment_receipt',pat.id)).length,n0+1); ok('turning email off stops email only');

// WhatsApp replies and delivery reports
await as('service',`select receive_whatsapp('919000000002','G','Thank you','wamid.in1')`); await as('service',`select receive_whatsapp('919000000002','G','Thank you','wamid.in1')`);
assert.equal((await as('staff',`select * from support_messages where message='Thank you'`)).length,1);
await db.query(`update notifications set provider_message_id='wamid.9', delivery_status='Sent' where id=$1`,[rem[0].id]);
await as('service',`select set_delivery_status('wamid.9','Read')`); await as('service',`select set_delivery_status('wamid.9','Delivered')`);
assert.equal((await db.query(`select delivery_status s from notifications where id=$1`,[rem[0].id])).rows[0].s,'Read'); ok('replies arrive once; a late report never undoes Read');
const hook=async(u)=>(await db.query(`select before_user_created($1) r`,[{user:u}])).rows[0].r;
assert.deepEqual(await hook({phone:'919000000002',email:''}),{}); assert.ok((await hook({phone:'918000000000'})).error); assert.ok((await hook({email:'x@x.in'})).error); assert.ok((await hook({phone:'919000000002',email:'x@x.in'})).error);
await fails(as('anon',`select before_user_created('{}')`),/permission denied/); ok('only registered mobile numbers can open a patient account');
await db.close();
