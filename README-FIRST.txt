STUDYSPRINT 2.0 — SETUP

1. Keep your original live website untouched. This folder is a separate redesign.
2. Open supabase-config.js and add the SAME Supabase project URL and public publishable/anon key used by your existing site. Never paste a service_role key.
3. Ensure your existing Supabase tables and Row Level Security policies remain enabled. This build uses study_sessions and user_settings with the same columns as the previous version.
4. Deploy this folder to a separate Vercel project or test with a local HTTPS server. Camera QR scanning and notifications require HTTPS or localhost.
5. QR scanner uses html5-qrcode; QR generation uses qrcodejs; charts use Chart.js. Internet is required for these CDN libraries.
6. Android install QR: after building and hosting your APK, set window.STUDYSPRINT_ANDROID_APK_URL to the public HTTPS APK URL in supabase-config.js (or before app.js initializes). Until then it intentionally shows a placeholder.
7. Smart alerts: in-app recommendations are generated from the user's study records. Browser notification permission and a foreground reminder are included. True background push when browser/app is closed requires a push provider (e.g. Firebase Cloud Messaging), a server-side scheduler and VAPID/service credentials. This package does not falsely claim that infrastructure is configured.
8. Password change uses Supabase Auth updateUser. Google sign-in continues to use the existing web redirect. Capacitor native OAuth deep-link allow-listing must be configured separately for Android.

FILES: index.html, styles.css, app.js, auth.js, supabase-config.js, sw.js, manifest.json, favicon.svg.
