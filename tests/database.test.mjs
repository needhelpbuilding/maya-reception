// The booking rules, run on an in-process Postgres. Run with: npm test
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const R = new URL('../supabase/', import.meta.url);
const db = new PGlite();
// Minimal Supabase shell: roles, auth schema, default privileges
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;`);
for (const f of ['migrations/20261211000000_reception.sql','migrations/20261212000000_booking_enquiries.sql','seed.sql']) await db.exec(readFileSync(new URL(f, R), 'utf8'));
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
assert.ok((await as('founder','select * from payments')).length>0); assert.equal((await as('founder','select * from patients')).length,0);
assert.equal((await as('founder',"update appointments set appointment_status='Cancelled' returning id")).length,0); ok('founder reads operations, not patient files, and changes nothing');
// queue
await fails(as('staff','select * from claim_whatsapp_messages(5)'),/permission denied/);
const c=await as('service','select * from claim_whatsapp_messages(50)'); assert.ok(c.length>5); assert.equal((await as('service','select * from claim_whatsapp_messages(50)')).length,0); ok('sender claims each message once: '+c.length);
const c6=(await as('staff',`select * from close_booking_enquiry((select id from booking_enquiries where preferred_time='14:30'),'S','No answer')`))[0]; assert.equal(c6.status,'Closed'); ok('enquiry can be closed with a reason');
await db.close();
