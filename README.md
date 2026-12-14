# BODY CHANNEL PT Operations

## Trainer account setup

Trainer applications use Supabase Auth for email/password signup. The password is never written to `trainer_applications`. A database trigger records the application and marks its profile inactive; approving it enables the profile and sets trusted Auth `app_metadata`. The admin-only Edge Function performs account listing, edits, approval, revocation, and password-reset requests. The service-role key must remain in Supabase and must never be added to these static pages.

Deploy the backend before publishing the updated HTML:

1. Link the Supabase CLI to project `thquswbstnhplqyxwdum`.
2. Apply `supabase/migrations/20261214000000_secure_trainer_management.sql`.
3. Apply `supabase/migrations/20261214150000_secure_branch_evaluations.sql` before publishing the updated pages. It moves evaluations out of the publicly readable `app_state`, restricts the new table to admins with RLS, and strips evaluation data from future `app_state` writes.
4. Deploy `supabase/functions/trainer-management` with `supabase/config.toml`. The gateway JWT check is disabled only to allow unauthenticated CORS preflight; the function verifies the bearer token itself and permits management actions only for the designated admin. The function uses the Supabase-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment values; if the service-role value is not available in the function environment, set it only in Supabase Dashboard → Edge Functions → Secrets.
5. In Supabase Auth URL Configuration, allow both `https://whothatso.github.io/whothatso/` for signup confirmation and `https://whothatso.github.io/whothatso/reset-password.html` for password recovery.
6. Publish the repository to GitHub Pages.

Only the designated administrator email (`eic000123@gmail.com`) can call management actions. Passwords cannot be viewed; admins send a reset email instead. Applications created before this migration have no linked Auth account and must be submitted again before they can be approved.
