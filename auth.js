(() => {
  "use strict";
  const cfg = window.STUDYSPRINT_SUPABASE || {};
  const $ = id => document.getElementById(id);
  const screen = $("auth-screen"), app = $("app-shell");
  const message = $("auth-message");
  let mode = "signin";
  let client = null;

  function say(text, kind = "") {
    message.textContent = text;
    message.className = `form-message ${kind}`.trim();
  }
  function showAuth() {
    screen.hidden = false;
    app.hidden = true;
  }
  function showApp(user) {
    screen.hidden = true;
    app.hidden = false;
    const label = user.user_metadata?.username || user.email || "My account";
    $("account-chip").textContent = label;
    window.StudySprintUser = user;
    $("logout-button").addEventListener("click", async () => {
      $("logout-button").disabled = true;
      const { error } = await client.auth.signOut();
      if (error) alert(`Could not log out: ${error.message}`);
      else location.reload();
    }, { once: true });
  }
  function setMode(next) {
    mode = next;
    const signup = mode === "signup";
    $("auth-heading").textContent = signup ? "Create your account" : "Welcome back!";
    $("auth-subtitle").textContent = signup ? "Create an account to keep your study progress with you." : "Sign in to continue your learning journey.";
    $("username-field").hidden = !signup;
    $("auth-username").required = signup;
    $("auth-password").autocomplete = signup ? "new-password" : "current-password";
    $("auth-submit").textContent = signup ? "Create account ↗" : "Sign in ↗";
    $("forgot-password").hidden = signup;
    $("auth-switch").innerHTML = signup
      ? 'Already have an account? <button type="button" id="toggle-auth">Sign in</button>'
      : 'New to StudySprint? <button type="button" id="toggle-auth">Create an account</button>';
    $("toggle-auth").addEventListener("click", () => { say(""); setMode(signup ? "signin" : "signup"); });
    say("");
  }
  async function fetchCloudData(user) {
    const [sessionsResult, settingsResult] = await Promise.all([
      client.from("study_sessions").select("id,date,subject,minutes,confidence,notes,created_at").eq("user_id", user.id),
      client.from("user_settings").select("goal,theme,exam_name,exam_date").eq("user_id", user.id).maybeSingle()
    ]);
    if (sessionsResult.error) throw sessionsResult.error;
    if (settingsResult.error) throw settingsResult.error;
    const cloudSessions = (sessionsResult.data || []).map(s => ({
      id: String(s.id), date: s.date, subject: s.subject, minutes: s.minutes,
      confidence: s.confidence, notes: s.notes || "", createdAt: Number(s.created_at) || Date.now()
    }));
    const localOwner = localStorage.getItem("studysprint.local.owner");
    const localBelongsToThisUser = !localOwner || localOwner === user.id;
    const localSessions = JSON.parse(localStorage.getItem("studysprint.sessions.v1") || "[]");
    // One-time migration of legacy browser-only data, only when it is not tied to another account.
    if (cloudSessions.length === 0 && localBelongsToThisUser && Array.isArray(localSessions) && localSessions.length) {
      const rows = localSessions.map(s => ({
        id: String(s.id), user_id: user.id, date: s.date, subject: s.subject,
        minutes: Number(s.minutes), confidence: Number(s.confidence),
        notes: s.notes || "", created_at: Number(s.createdAt) || Date.now()
      }));
      const { error } = await client.from("study_sessions").upsert(rows, { onConflict: "id" });
      if (error) throw error;
      cloudSessions.push(...localSessions);
    }
    localStorage.setItem("studysprint.sessions.v1", JSON.stringify(cloudSessions));
    const cloudSettings = settingsResult.data;
    if (cloudSettings) {
      localStorage.setItem("studysprint.settings.v1", JSON.stringify({
        goal: Number(cloudSettings.goal), theme: cloudSettings.theme,
        examName: cloudSettings.exam_name || "", examDate: cloudSettings.exam_date || ""
      }));
    } else {
      const localSettings = localBelongsToThisUser
        ? JSON.parse(localStorage.getItem("studysprint.settings.v1") || "{}") : {};
      const row = {
        user_id: user.id, goal: Number(localSettings.goal) || 10,
        theme: localSettings.theme === "light" ? "light" : "dark",
        exam_name: localSettings.examName || "", exam_date: localSettings.examDate || null
      };
      const { error } = await client.from("user_settings").upsert(row, { onConflict: "user_id" });
      if (error) throw error;
      localStorage.setItem("studysprint.settings.v1", JSON.stringify({
        goal: row.goal, theme: row.theme, examName: row.exam_name, examDate: row.exam_date || ""
      }));
    }
    localStorage.setItem("studysprint.local.owner", user.id);
  }
  function installCloudBridge(user) {
    window.StudySprintCloud = {
      async updatePassword(password) { const { error } = await client.auth.updateUser({ password }); return { error: error?.message || null }; },
      userId: user.id,
      async syncSessions(sessions) {
        const rows = sessions.map(s => ({
          id: String(s.id), user_id: user.id, date: s.date, subject: s.subject,
          minutes: Number(s.minutes), confidence: Number(s.confidence),
          notes: s.notes || "", created_at: Number(s.createdAt) || Date.now()
        }));
        if (rows.length) {
          const { error } = await client.from("study_sessions").upsert(rows, { onConflict: "id" });
          if (error) { console.error("Study session sync failed", error); window.dispatchEvent(new CustomEvent("studysprint:sync-error")); return; }
        }
        const { data: existing, error: readError } = await client.from("study_sessions").select("id").eq("user_id", user.id);
        if (readError) { console.error(readError); return; }
        const keep = new Set(rows.map(r => r.id));
        const remove = (existing || []).map(x => x.id).filter(id => !keep.has(String(id)));
        if (remove.length) {
          const { error } = await client.from("study_sessions").delete().eq("user_id", user.id).in("id", remove);
          if (error) console.error("Study session delete sync failed", error);
        }
      },
      async syncSettings(settings) {
        const { error } = await client.from("user_settings").upsert({
          user_id: user.id, goal: Number(settings.goal) || 10,
          theme: settings.theme === "light" ? "light" : "dark",
          exam_name: settings.examName || "", exam_date: settings.examDate || null
        }, { onConflict: "user_id" });
        if (error) { console.error("Settings sync failed", error); window.dispatchEvent(new CustomEvent("studysprint:sync-error")); }
      }
    };
  }
  async function startApp(user) {
    try {
      say("Loading your saved study data…");
      await fetchCloudData(user);
      installCloudBridge(user);
      showApp(user);
      const script = document.createElement("script");
      script.src = "app.js";
      script.onerror = () => { app.hidden = true; showAuth(); say("StudySprint could not load. Please refresh and try again."); };
      document.body.appendChild(script);
    } catch (error) {
      console.error(error);
      showAuth();
      say(`We couldn't load your cloud data. Check your Supabase setup and try again. (${error.message})`);
    }
  }

  async function init() {
    if (!cfg.url || cfg.url.includes("YOUR-PROJECT-REF") || !cfg.anonKey || cfg.anonKey.includes("YOUR_SUPABASE")) {
      showAuth();
      say("Setup needed: add your Supabase Project URL and publishable/anon key in supabase-config.js.");
      $("auth-submit").disabled = true;
      $("google-signin").disabled = true;
      return;
    }
    if (!window.supabase?.createClient) {
      showAuth(); say("Supabase library did not load. Check your internet connection and refresh."); return;
    }
    client = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data: { session }, error } = await client.auth.getSession();
    if (error) { showAuth(); say(error.message); return; }
    if (session?.user) { await startApp(session.user); return; }
    showAuth();
    setMode("signin");

    $("auth-form").addEventListener("submit", async e => {
      e.preventDefault(); say("");
      const email = $("auth-email").value.trim();
      const password = $("auth-password").value;
      const username = $("auth-username").value.trim();
      $("auth-submit").disabled = true;
      try {
        if (mode === "signup") {
          if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) throw new Error("Username must be 3–24 characters and use only letters, numbers or underscores.");
          const { data, error } = await client.auth.signUp({
            email, password, options: { data: { username } }
          });
          if (error) throw error;
          if (data.session) await startApp(data.session.user);
          else say("Account created. Check your email to confirm it, then sign in.");
        } else {
          const { data, error } = await client.auth.signInWithPassword({ email, password });
          if (error) throw error;
          await startApp(data.user);
        }
      } catch (err) { say(err.message); }
      finally { $("auth-submit").disabled = false; }
    });
    $("google-signin").addEventListener("click", async () => {
      say("");
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: location.origin + location.pathname }
      });
      if (error) say(error.message);
    });
    $("forgot-password").addEventListener("click", async () => {
      const email = $("auth-email").value.trim();
      if (!email) { say("Enter your email address first."); return; }
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: location.origin + location.pathname
      });
      say(error ? error.message : "If an account exists for that email, a password-reset link has been sent.", error ? "" : "success");
    });
    client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") location.reload();
    });
  }
  init();
})();