# StudySprint 2.0 — Cloud Study Planner

StudySprint is a responsive study planner with account sign-in and cloud-synchronised study records. Made by Open AI - ChatGpt.

## Included features

- Supabase email/password registration and sign-in.
- Google sign-in (after Google OAuth is configured in Supabase).
- Username chosen at registration and stored as profile metadata.
- Password reset by email.
- Private per-user study sessions and settings using Supabase Row Level Security.
- Cloud sync when a user saves, edits or deletes a session; the same account loads its saved records on another device.
- One-time migration of the previous browser-only StudySprint records when the first account signs in on that browser.
- Existing dashboard, study history, filters, weekly goals, subject chart, confidence insights, streak, focus timer, Study Coach, exam countdown, themes and responsive aurora/glass design.
- Smart Alerts removed.

## Important login detail

Supabase's built-in password sign-in uses **email + password**. The username entered during registration is saved as the account's display username, but this starter does not implement username-only sign-in. Do not label the sign-in field "username or email" unless a separate secure username-lookup service is added.

## Project files

- `index.html`, `styles.css`, `app.js` — original app with the login gate and cloud persistence.
- `auth.js` — Supabase sign-up, sign-in, Google OAuth, password reset and cloud bootstrap.
- `supabase-config.js` — your public Supabase project URL and publishable/anon key.
- `supabase-config.example.js` — configuration template.
- `supabase-setup.sql` — database tables, profile trigger and Row Level Security policies.
- `manifest.json`, `favicon.svg` — app metadata and icon.

## 1. Create the Supabase project

Create a project at https://supabase.com/dashboard.

In **Project Settings → API** (or the API Keys page), copy:
- Project URL
- Publishable key (or legacy anon/public key)

Open `supabase-config.js` and replace the placeholders:

```js
window.STUDYSPRINT_SUPABASE = {
  url: "https://YOUR-PROJECT-REF.supabase.co",
  anonKey: "YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY"
};
```

The publishable/anon key is intended for browser use when Row Level Security is correctly configured. **Never use a `service_role` or secret key in this website.**

## 2. Create the database and security policies

In Supabase:
1. Open **SQL Editor**.
2. Choose **New query**.
3. Copy the entire contents of `supabase-setup.sql`.
4. Run the query.
5. Confirm that `study_sessions`, `user_settings` and `profiles` tables exist.

The SQL enables Row Level Security. The policies scope each operation to `auth.uid() = user_id`. Do not disable RLS.

## 3. Enable email authentication

In Supabase:
1. Open **Authentication → Sign In / Providers**.
2. Enable **Email**.
3. For a public launch, keep email confirmation enabled.
4. Under **Authentication → URL Configuration**, set the Site URL to your deployed Vercel URL.
5. Add the local development URL and production URL to the Redirect URLs allow-list, for example:
   - `http://localhost:8000/**`
   - `https://YOUR-PROJECT.vercel.app/**`

## 4. Enable Google sign-in

1. Open Google Cloud Console: https://console.cloud.google.com/.
2. Create/select a Google Cloud project.
3. Configure the OAuth consent screen.
4. Create an OAuth Client ID for a Web application.
5. In Supabase **Authentication → Providers → Google**, copy the callback URL shown by Supabase.
6. Add your website origin to Google's authorised JavaScript origins.
7. Add the Supabase callback URL to Google's authorised redirect URIs.
8. Paste the Google Client ID and Client Secret into the Supabase Google provider settings and enable the provider.
9. Add your Vercel URL to Supabase's redirect URL allow-list.

Never commit the Google Client Secret to GitHub. It belongs only in Supabase's provider configuration.

## 5. Test locally

Use Python's simple static server (no Flask backend is needed):

```bash
python -m http.server 8000
```

Open `http://localhost:8000`.

Before testing, configure `supabase-config.js` and complete the Supabase SQL/provider setup. Test:
- Create an account and confirm the email.
- Sign in and sign out.
- Add, edit and delete a study session.
- Change the weekly goal and exam date.
- Refresh the page and confirm the data remains.
- Sign in to the same account in a second browser/device and verify the records load.
- Create a second account and verify it cannot see the first account's data.
- Test Google login after OAuth setup.

## 6. Deploy on Vercel from GitHub

1. Push the complete project folder to your GitHub repository.
2. Open https://vercel.com/ and sign in with GitHub.
3. Select **Add New → Project**.
4. Import the StudySprint repository.
5. Framework preset: **Other**.
6. Build command: leave blank.
7. Output directory: leave blank (the project root contains `index.html`).
8. Click **Deploy**.
9. Copy the Vercel URL and add it to Supabase **Authentication → URL Configuration** and Google OAuth authorised origins/redirect settings as appropriate.
10. Redeploy after any code or configuration changes.

Vercel hosts the static files; Supabase provides authentication and the database. No Render server is required.

## Data behaviour and limitations

- Full study entries and settings are stored in Supabase and scoped to the signed-in account by RLS.
- Supabase Auth maintains the browser session; a user usually remains signed in on that browser until signing out, clearing site data or the session needs renewal.
- On another device, signing in to the same account loads that account's cloud data.
- Changes are uploaded when saved. This starter fetches the latest cloud state on login/page load; it does not yet implement live real-time updates between two browser tabs that are already open simultaneously. Refresh/reopen the other device to fetch the latest saved records.
- The first login on a browser can migrate old local StudySprint sessions if the browser cache has not already been associated with another account. Local records are not automatically merged into an account that already has cloud records.
- The browser keeps a local working copy for the existing dashboard code. Do not use shared/public devices for sensitive notes; always log out.
- Supabase Free plan limits and inactivity/pause policies can change. Check the current plan terms before a public launch.
- This is a starter implementation and must be tested in your own Supabase project before public use. No software can be guaranteed fault-free.

## Username note

A username is collected at sign-up and stored in the user's metadata/profile. Supabase's standard password login is email/password. Username-only login requires a separate carefully secured lookup/authentication flow and is not included here.

## Tech stack

HTML5, CSS3, vanilla JavaScript, Supabase JS v2, Supabase Auth, PostgreSQL with Row Level Security, Chart.js, Google Fonts, GitHub and Vercel.

## AI Tools Used
- OpenAI ChatGPT — project planning, code generation,
  debugging, feature development and documentation.

## Libraries and Technologies
- HTML5
- CSS3
- JavaScript
- Supabase JS v2
- Supabase Auth
- PostgreSQL
- Chart.js
- Google Fonts
- Vercel
- GitHub
