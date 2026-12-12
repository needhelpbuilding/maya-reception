// Submits the hospital's message templates to WhatsApp Manager for approval.
// The words come from the database migrations, so both always match.
//
//   node scripts/whatsapp-templates.mjs            prints what would be sent
//   node scripts/whatsapp-templates.mjs --submit   sends it to Meta
//
// --submit needs WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in the environment.
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261213000000_dashboards_and_messages.sql', import.meta.url), 'utf8');
const block = sql.split('insert into public.message_templates')[1].split(';\n')[0];
const rows = [...block.matchAll(/\('([a-z_]+)', '(en|hi)', '((?:[^']|'')*)',\s*'((?:[^']|'')*)'\)/g)];

const SAMPLE = {
  enquiry_received: ['ENQ-1001'],
  patient_welcome: ['Sunita', 'MH-2026-0105', 'https://patient.mayahospital.care'],
  appointment_confirmation: ['APT-9401', 'Dr. Apoorva Shrivastava', '14 Dec 2026', '11:00 AM'],
  bill_created: ['INV-5001', 'Rs 1,650', '20 Dec 2026'],
  bill_reminder: ['INV-5001', 'Rs 1,650', '20 Dec 2026'],
  payment_receipt: ['Rs 500', 'REC-8301'],
  admission: ['Sunita Devi', 'ADM-2026-083', 'Ward 2, Bed 4'],
  discharge: ['Sunita Devi', 'ADM-2026-083'],
  follow_up: ['Dr. Apoorva Shrivastava', '21 Dec 2026'],
  support_reply: ['Yes, your reports are ready at the desk.'],
  general: ['Your reports are ready at the desk.'],
  doctor_day: ['8 visits', '14 Dec 2026', '10:00 AM'],
  doctor_new_booking: ['11:00 AM', 'APT-9401'],
  leave_decision: ['20 Dec 2026', '22 Dec 2026', 'approved'],
  leave_request: ['Dr. Apoorva Shrivastava', '20 Dec 2026', '22 Dec 2026'],
  founder_summary: ['14 Dec 2026', '24', '21', '5', 'Rs 18,400'],
};

export const templates = rows.map(([, event, language, , body]) => {
  const count = Math.max(0, ...[...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])));
  const example = (SAMPLE[event] ?? SAMPLE.appointment_confirmation).slice(0, count);
  return { name: `maya_${event}`, language, category: 'UTILITY', components: [{ type: 'BODY', text: body.replaceAll("''", "'"), example: { body_text: [example] } }] };
});
templates.push({
  name: 'maya_login_code',
  language: 'en',
  category: 'AUTHENTICATION',
  components: [
    { type: 'BODY', add_security_recommendation: true },
    { type: 'FOOTER', code_expiration_minutes: 10 },
    { type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE' }] },
  ],
});

if (process.argv[1]?.endsWith('whatsapp-templates.mjs')) {
  if (!process.argv.includes('--submit')) {
    console.log(JSON.stringify(templates, null, 2));
    console.log(`\n${templates.length} templates. Nothing was sent; add --submit to send them to Meta.`);
  } else {
    const { WHATSAPP_TOKEN: token, WHATSAPP_BUSINESS_ACCOUNT_ID: account, WHATSAPP_API_VERSION: version = 'v23.0' } = process.env;
    if (!token || !account) throw new Error('Set WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID first.');
    for (const t of templates) {
      const res = await fetch(`https://graph.facebook.com/${version}/${account}/message_templates`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(t),
      });
      const body = await res.json().catch(() => ({}));
      console.log(`${t.name} (${t.language}): ${res.ok ? body.status : (body.error?.error_user_msg ?? body.error?.message ?? res.status)}`);
    }
  }
}
