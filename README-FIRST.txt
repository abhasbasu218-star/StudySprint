STUDYSPRINT 2.0
Public access build — guest-first with optional account access

OVERVIEW
StudySprint is a browser-based study planner. Visitors can open the website and use its main study features immediately without signing in. Visitors may optionally sign in or create an account from the top-right header button or from the My Account section.

GUEST ACCESS
- The dashboard opens without a login screen.
- Guest study sessions and preferences are saved in that browser using localStorage.
- Guest data is local to the current browser and is not shared across devices.
- New browsers may receive sample sessions to demonstrate the dashboard. Existing local data is not overwritten.
- Account-only settings are shown after a user signs in.

OPTIONAL ACCOUNT ACCESS
- Email/password sign-up and sign-in use Supabase Auth.
- Google sign-in uses Supabase OAuth and requests the Google account chooser.
- When an account signs in, the app loads the user's existing study_sessions and user_settings records.
- If the account has no saved study sessions, the current browser's guest sessions can be migrated to that account.
- If the account already has cloud sessions, the cloud account data is loaded; the previous guest browser data is kept as a local backup.
- Password reset is available through Supabase's email flow.
- To enable account access, configure the real Supabase Project URL and publishable/anon key in supabase-config.js. Do not use a service_role or secret key in browser code.
- Google OAuth redirect URLs and email confirmation settings must be configured in the Supabase dashboard.

DEPLOYMENT
1. Extract the ZIP.
2. Copy the contents of the StudySprint-2.0 folder into the root of your existing GitHub repository.
3. Keep your real supabase-config.js locally. This archive retains the placeholder value that was present in the uploaded public build; replace it with your own project publishable key before deployment if you want optional account access.
4. Commit and push the files to GitHub.
5. Wait for Vercel to deploy, then test the public URL in a private/incognito browser window.
6. Verify guest dashboard access first. Then test email sign-up/sign-in and Google sign-in if Supabase is configured.

SECURITY AND DATA
- Never put a Supabase service_role/secret key in frontend files.
- Existing cloud accounts and records are not deleted by this build.
- Guest localStorage data is separate from Supabase account data.
- Account deletion, full remote device/session management, WhatsApp delivery and reliable background push notifications still require their secure backend integrations; this build does not claim those features are complete.

AI DEVELOPMENT ACKNOWLEDGEMENT
StudySprint was developed with assistance from OpenAI ChatGPT (AI-assisted planning, code generation, debugging and documentation). The project owner reviewed, configured, tested and adapted the application and remains responsible for the final implementation and submission. AI assistance is acknowledged transparently; it does not replace human review or testing.

PROJECT NOTE
This is a public-access build, not a separate product edition. The website title and interface use the StudySprint name without a hackathon/demo label.
