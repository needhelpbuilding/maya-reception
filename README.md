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

1. In the Supabase project, open the SQL editor and run
   `supabase/migrations/20261211000000_reception.sql`.
2. Authentication → Sign In / Providers: turn **off** "Allow new users to sign up".
3. Authentication → Multi-Factor: enable **TOTP (App Authenticator)**.
4. For each staff member, Authentication → Users → Add user (email + strong
   password, auto-confirm), then in the SQL editor:

   ```sql
   insert into public.reception_users (user_id, email, full_name)
   select id, email, 'Full Name' from auth.users where email = 'staff@example.com';
   ```

   Remove access with `delete from public.reception_users where email = '…';`.
5. Add doctors from the SQL editor (`insert into public.doctors …`).
6. In Vercel (project "reception") set `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, then redeploy.
   **Never** add the service_role / secret key anywhere in this app.

To reset a lost authenticator: Authentication → Users → the user → remove the
MFA factor; they set it up again at the next sign-in.

## Local development

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```

`supabase/seed.sql` holds demo records for a local `supabase start` stack only.
