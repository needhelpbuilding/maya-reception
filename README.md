# Maya Hospital reception

Reception desk for Maya Hospital: appointments, patients, admissions, billing,
inquiries and patient messages.

## Security

- Staff sign in with email and password, then a 6-digit code from an
  authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).
  The first sign-in sets the app up by QR code.
- All data lives in Supabase. Every table has row-level security that requires
  BOTH a row in `public.reception_users` AND a session verified with the
  authenticator code (`aal2`). The anon key alone, a password-only session, or a
  page modified in the browser reads and writes nothing.
- Nothing is deleted through the API, payments cannot be edited, reference
  numbers come from the database, and every change is written to `audit_logs`.
- Sessions live in the tab (sessionStorage) and end after 15 minutes idle.

## Setup

1. In the Supabase project, open the SQL editor and run the files in
   `supabase/migrations/` in order: `20261211000000_reception.sql`, then
   `20261212000000_booking_enquiries.sql` (adds the hospital's five doctors,
   their schedules and website booking enquiries).
2. Authentication → Sign In / Providers: turn **off** "Allow new users to sign up".
3. Authentication → Multi-Factor: enable **TOTP (App Authenticator)**.
4. For each staff member, Authentication → Users → Add user (email + strong
   password, auto-confirm), then in the SQL editor:

   ```sql
   insert into public.reception_users (user_id, email, full_name)
   select id, email, 'Full Name' from auth.users where email = 'staff@example.com';
   ```

   Remove access with `delete from public.reception_users where email = '…';`.
5. Add further doctors from the SQL editor: a row in `public.doctors` and their
   days in `public.doctor_schedules`. Without a schedule no slot is offered.
6. In Vercel (project "reception") set `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, then redeploy.
   **Never** add the service_role / secret key anywhere in this app.

## Website booking enquiries

1. The website (`lander`) calls `submit_booking_enquiry`. The public key can do
   only that: it cannot read or change any table. The function checks the input,
   ignores repeats and limits how many enquiries one phone can send.
   Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the website's Vercel project.
2. The patient's WhatsApp acknowledgement is queued in `notifications`.
3. The enquiry appears under Inquiries and on the Overview. Opening it proposes
   the free slot nearest to the requested time. "Confirm booking" registers the
   patient if needed, books the slot and queues the confirmation message.
4. Payment is taken at the hospital, from the appointment.

## WhatsApp sending

Messages stay **Queued** until this is set up. Until then reception can send
each one by hand with "Open in WhatsApp".

1. Create a WhatsApp Business Platform app at developers.facebook.com, add the
   hospital's number, and create a permanent (system user) access token.
2. In WhatsApp Manager create these templates (category Utility), each in
   English (`en`) and Hindi (`hi`), and wait for approval:

   | Name | Body |
   | --- | --- |
   | `maya_enquiry_received` | Maya Hospital: your booking enquiry {{1}} has been conveyed to our reception. We will reach out to you shortly. In an emergency, call +91 9839752108. |
   | `maya_booking_confirmed` | Maya Hospital: your appointment {{1}} is confirmed with {{2}} on {{3}} at {{4}}. Please arrive 15 minutes early. |
   | `maya_update` | Message from Maya Hospital: {{1}} Reply here if you need help. |

3. Deploy the sender and its secrets (stored in Supabase, never in Vercel):

   ```bash
   npx supabase link --project-ref <ref>
   npx supabase secrets set WHATSAPP_TOKEN=… WHATSAPP_PHONE_NUMBER_ID=… CRON_SECRET=…
   npx supabase functions deploy send-whatsapp --no-verify-jwt
   ```

4. Run it every minute (Database → Extensions: enable `pg_cron` and `pg_net`):

   ```sql
   select vault.create_secret('<the same CRON_SECRET>', 'whatsapp_cron_secret');
   select cron.schedule('send-whatsapp', '* * * * *', $$
     select net.http_post(
       url := 'https://<ref>.supabase.co/functions/v1/send-whatsapp',
       headers := jsonb_build_object('x-cron-secret',
         (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_cron_secret'))
     );
   $$);
   ```

5. Set `WHATSAPP_CONNECTED=true` in the website's Vercel project, so the last
   booking step tells patients to expect a WhatsApp message.

To reset a lost authenticator: Authentication → Users → the user → remove the
MFA factor; they set it up again at the next sign-in.

## Local development

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```

`supabase/seed.sql` holds demo records for a local `supabase start` stack only.

`npm test` checks the booking rules and the WhatsApp messages. It needs no Docker.
