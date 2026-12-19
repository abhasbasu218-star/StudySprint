
/* =========================================================
   STUDYSPRINT 2.0
   GUEST-FIRST AUTHENTICATION + SUPABASE CLOUD SYNC

   - Dashboard opens in Guest mode when no account is signed in.
   - Existing Supabase sessions are restored BEFORE app.js loads.
   - Google login supports the account chooser.
   - No automatic reload loop.
   - Guest data is backed up before account data is loaded.
========================================================= */

(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const cfg = window.STUDYSPRINT_SUPABASE || {};
  const app = $("app-shell");

  let client = null;
  let mode = "signin";
  let appLoaded = false;
  let signedInUser = null;
  let authBusy = false;

  const today = new Date();

  const toISO = date =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  const shiftDate = days => {
    const date = new Date(today);
    date.setDate(date.getDate() + days);
    return toISO(date);
  };

  // --------------------------------------------------
  // MESSAGE HELPERS
  // --------------------------------------------------

  function setMessage(text, kind = "") {
    const el = $("optional-auth-message");
    if (!el) return;

    el.textContent = text;
    el.className = `form-message auth-modal-message ${kind}`.trim();
  }

  // --------------------------------------------------
  // GUEST ACCOUNT
  // --------------------------------------------------

  function guestUser() {
    return {
      id: "guest-local-visitor",
      email: "",
      isDemo: true,
      app_metadata: {
        provider: "guest"
      },
      user_metadata: {
        username: "Guest Student",
        full_name: "Guest Student",
        name: "Guest Student"
      }
    };
  }

  // --------------------------------------------------
  // UPDATE ACCOUNT INFORMATION IN THE UI
  // --------------------------------------------------

  function updateIdentity(user) {
    const metadata = user?.user_metadata || {};

    const name =
      metadata.username ||
      metadata.full_name ||
      metadata.name ||
      user?.email?.split("@")[0] ||
      "Guest Student";

    const email =
      user?.email ||
      "Your data is saved in this browser";

    [
      "sidebar-user-name",
      "topbar-name",
      "welcome-name",
      "account-display-name"
    ].forEach(id => {
      const el = $(id);
      if (el) el.textContent = name;
    });

    [
      "sidebar-avatar",
      "topbar-avatar",
      "account-avatar"
    ].forEach(id => {
      const el = $(id);
      if (el) {
        el.textContent = name.charAt(0).toUpperCase();
      }
    });

    if ($("sidebar-user-email")) {
      $("sidebar-user-email").textContent =
        user?.email || "Guest access";
    }

    if ($("account-display-email")) {
      $("account-display-email").textContent = email;
    }

    if ($("account-provider")) {
      $("account-provider").textContent =
        user?.isDemo
          ? "Guest access"
          : (user?.app_metadata?.provider || "Email account");
    }

    if ($("profile-name")) {
      $("profile-name").value = name;
    }

    if ($("profile-email")) {
      $("profile-email").value = user?.email || "";
    }

    if ($("header-auth-label")) {
      $("header-auth-label").textContent =
        user?.isDemo ? "Login / Sign up" : "Account";
    }

    if ($("header-auth-button")) {
      $("header-auth-button").hidden = !user?.isDemo;
    }

    if ($("account-auth-card")) {
      $("account-auth-card").hidden = !user?.isDemo;
    }

    const accountOnlyIds = [
      "profile-form",
      "password-form",
      "delete-account-button",
      "signout-other-devices",
      "signout-button"
    ];

    accountOnlyIds.forEach(id => {
      const el = $(id);
      if (!el) return;

      const container =
        id === "profile-form" || id === "password-form"
          ? el
          : (el.closest("article") || el);

      container.hidden = !!user?.isDemo;
    });
  }

  // --------------------------------------------------
  // AUTHENTICATION MODAL
  // --------------------------------------------------

  function openAuth(nextMode = "signin") {
    setMode(nextMode);

    const backdrop = $("auth-modal-backdrop");

    if (backdrop) {
      backdrop.hidden = false;
    }

    document.body.classList.add("auth-modal-open");

    setTimeout(() => {
      $("optional-auth-email")?.focus();
    }, 50);
  }

  function closeAuth() {
    const backdrop = $("auth-modal-backdrop");

    if (backdrop) {
      backdrop.hidden = true;
    }

    document.body.classList.remove("auth-modal-open");
    setMessage("");
  }

  function setMode(nextMode) {
    mode = nextMode === "signup" ? "signup" : "signin";

    const signup = mode === "signup";

    if ($("auth-modal-title")) {
      $("auth-modal-title").textContent =
        signup ? "Create your account" : "Welcome back";
    }

    if ($("auth-modal-subtitle")) {
      $("auth-modal-subtitle").textContent =
        signup
          ? "Create an account to keep your study progress with you."
          : "Sign in to sync your study progress across devices.";
    }

    if ($("optional-auth-name-wrap")) {
      $("optional-auth-name-wrap").hidden = !signup;
    }

    if ($("optional-auth-confirm-wrap")) {
      $("optional-auth-confirm-wrap").hidden = !signup;
    }

    if ($("optional-auth-name")) {
      $("optional-auth-name").required = signup;
    }

    if ($("optional-auth-confirm")) {
      $("optional-auth-confirm").required = signup;
    }

    if ($("optional-auth-password")) {
      $("optional-auth-password").autocomplete =
        signup ? "new-password" : "current-password";
    }

    if ($("optional-auth-submit")) {
      $("optional-auth-submit").textContent =
        signup ? "Create account" : "Sign in";
    }

    if ($("optional-auth-forgot")) {
      $("optional-auth-forgot").hidden = signup;
    }

    $("auth-modal-signin-tab")?.classList.toggle(
      "active",
      !signup
    );

    $("auth-modal-signup-tab")?.classList.toggle(
      "active",
      signup
    );

    $("auth-modal-signin-tab")?.setAttribute(
      "aria-selected",
      String(!signup)
    );

    $("auth-modal-signup-tab")?.setAttribute(
      "aria-selected",
      String(signup)
    );

    setMessage("");
  }

  // --------------------------------------------------
  // INITIALISE GUEST DATA
  // --------------------------------------------------

  function initGuestData() {
    try {
      if (
        localStorage.getItem("studysprint.sessions.v1") === null
      ) {
        const samples = [
          [-6, "Mathematics", 55, 4, "Practised algebra and equations."],
          [-6, "English", 35, 4, "Reading comprehension and vocabulary."],
          [-5, "Science", 50, 3, "Reviewed the chapter and key concepts."],
          [-4, "History", 40, 3, "Summarised important events."],
          [-3, "Mathematics", 65, 5, "Solved practice problems."],
          [-3, "Bengali", 30, 4, "Reading and writing practice."],
          [-2, "Science", 45, 4, "Revision with short notes."],
          [-2, "English", 40, 3, "Grammar exercises."],
          [-1, "Mathematics", 50, 4, "Worked on challenging questions."],
          [-1, "History", 35, 3, "Revised lesson notes."],
          [0, "Science", 45, 4, "Quick revision and self-assessment."],
          [0, "English", 30, 5, "Reading practice."]
        ].map((item, index) => ({
          id: `guest-session-${index + 1}`,
          date: shiftDate(item[0]),
          subject: item[1],
          minutes: item[2],
          confidence: item[3],
          notes: item[4],
          createdAt: Date.now() - (11 - index) * 3600000
        }));

        localStorage.setItem(
          "studysprint.sessions.v1",
          JSON.stringify(samples)
        );
      }

      if (
        localStorage.getItem("studysprint.settings.v1") === null
      ) {
        localStorage.setItem(
          "studysprint.settings.v1",
          JSON.stringify({
            goal: 10,
            theme: "dark",
            examName: "",
            examDate: ""
          })
        );
      }

    } catch (error) {
      console.warn(
        "Could not initialise local StudySprint data:",
        error
      );
    }
  }

  // --------------------------------------------------
  // LOAD APP.JS ONLY ONCE
  // --------------------------------------------------

  function loadApp() {
    if (
      appLoaded ||
      document.querySelector('script[data-studysprint-app="true"]')
    ) {
      return;
    }

    appLoaded = true;

    const script = document.createElement("script");

    script.src = "app.js";
    script.dataset.studysprintApp = "true";

    script.onerror = () => {
      appLoaded = false;
      console.error("StudySprint app.js could not be loaded.");
    };

    document.body.appendChild(script);
  }

  // --------------------------------------------------
  // BACK UP GUEST DATA WITHOUT OVERWRITING IT ON
  // EVERY SIGNED-IN PAGE REFRESH
  // --------------------------------------------------

  function backupGuestDataIfNeeded(user) {
    const currentOwner =
      localStorage.getItem("studysprint.local.owner");

    // Same account is already active. Do not replace
    // the original Guest backup with account data.
    if (currentOwner === user.id) {
      return;
    }

    // Only back up data that is not already owned by
    // another signed-in account.
    if (!currentOwner || currentOwner === "guest-local-visitor") {
      const sessions =
        localStorage.getItem("studysprint.sessions.v1") || "[]";

      const settings =
        localStorage.getItem("studysprint.settings.v1") || "{}";

      localStorage.setItem(
        "studysprint.guest.sessions.backup.v1",
        sessions
      );

      localStorage.setItem(
        "studysprint.guest.settings.backup.v1",
        settings
      );
    }
  }

  // --------------------------------------------------
  // RESTORE GUEST DATA AFTER SIGN OUT
  // --------------------------------------------------

  function restoreGuestData() {
    try {
      const guestSessions = localStorage.getItem(
        "studysprint.guest.sessions.backup.v1"
      );

      const guestSettings = localStorage.getItem(
        "studysprint.guest.settings.backup.v1"
      );

      if (guestSessions !== null) {
        localStorage.setItem(
          "studysprint.sessions.v1",
          guestSessions
        );
      }

      if (guestSettings !== null) {
        localStorage.setItem(
          "studysprint.settings.v1",
          guestSettings
        );
      }

      localStorage.removeItem("studysprint.local.owner");

    } catch (error) {
      console.warn("Could not restore Guest data:", error);
    }
  }

  // --------------------------------------------------
  // FETCH USER DATA FROM SUPABASE
  // --------------------------------------------------

  async function fetchCloudData(user) {
    backupGuestDataIfNeeded(user);

    const localSessionsRaw =
      localStorage.getItem("studysprint.sessions.v1") || "[]";

    const localSettingsRaw =
      localStorage.getItem("studysprint.settings.v1") || "{}";

    const [sessionsResult, settingsResult] = await Promise.all([
      client
        .from("study_sessions")
        .select("id,date,subject,minutes,confidence,notes,created_at")
        .eq("user_id", user.id),

      client
        .from("user_settings")
        .select("goal,theme,exam_name,exam_date")
        .eq("user_id", user.id)
        .maybeSingle()
    ]);

    if (sessionsResult.error) {
      throw sessionsResult.error;
    }

    if (settingsResult.error) {
      throw settingsResult.error;
    }

    let cloudSessions = (sessionsResult.data || []).map(s => ({
      id: String(s.id),
      date: s.date,
      subject: s.subject,
      minutes: s.minutes,
      confidence: s.confidence,
      notes: s.notes || "",
      createdAt: Number(s.created_at) || Date.now()
    }));

    // Migrate Guest sessions only if this account
    // does not already have any cloud sessions.
    if (!cloudSessions.length) {
      let guestSessions = [];

      try {
        guestSessions = JSON.parse(localSessionsRaw);
      } catch {
        guestSessions = [];
      }

      if (
        Array.isArray(guestSessions) &&
        guestSessions.length
      ) {
        const rows = guestSessions.map(s => ({
          id: String(s.id),
          user_id: user.id,
          date: s.date,
          subject: s.subject,
          minutes: Number(s.minutes),
          confidence: Number(s.confidence),
          notes: s.notes || "",
          created_at: Number(s.createdAt) || Date.now()
        }));

        const { error } = await client
          .from("study_sessions")
          .upsert(rows, { onConflict: "id" });

        if (error) {
          throw error;
        }

        cloudSessions = guestSessions;
      }
    }

    localStorage.setItem(
      "studysprint.sessions.v1",
      JSON.stringify(cloudSessions)
    );

    const cloudSettings = settingsResult.data;

    if (cloudSettings) {
      localStorage.setItem(
        "studysprint.settings.v1",
        JSON.stringify({
          goal: Number(cloudSettings.goal) || 10,
          theme: cloudSettings.theme,
          examName: cloudSettings.exam_name || "",
          examDate: cloudSettings.exam_date || ""
        })
      );

    } else {
      let localSettings = {};

      try {
        localSettings = JSON.parse(localSettingsRaw);
      } catch {
        localSettings = {};
      }

      const row = {
        user_id: user.id,
        goal: Number(localSettings.goal) || 10,
        theme:
          localSettings.theme === "light" ? "light" : "dark",
        exam_name: localSettings.examName || "",
        exam_date: localSettings.examDate || null
      };

      const { error } = await client
        .from("user_settings")
        .upsert(row, { onConflict: "user_id" });

      if (error) {
        throw error;
      }

      localStorage.setItem(
        "studysprint.settings.v1",
        JSON.stringify({
          goal: row.goal,
          theme: row.theme,
          examName: row.exam_name,
          examDate: row.exam_date || ""
        })
      );
    }

    localStorage.setItem(
      "studysprint.local.owner",
      user.id
    );
  }

  // --------------------------------------------------
  // CLOUD SYNC BRIDGE
  // --------------------------------------------------

  function installCloudBridge(user) {
    window.StudySprintCloud = {
      userId: user.id,

      async updatePassword(password) {
        const { error } = await client.auth.updateUser({
          password
        });

        return {
          error: error?.message || null
        };
      },

      async syncSessions(sessions) {
        const rows = sessions.map(s => ({
          id: String(s.id),
          user_id: user.id,
          date: s.date,
          subject: s.subject,
          minutes: Number(s.minutes),
          confidence: Number(s.confidence),
          notes: s.notes || "",
          created_at: Number(s.createdAt) || Date.now()
        }));

        if (rows.length) {
          const { error } = await client
            .from("study_sessions")
            .upsert(rows, { onConflict: "id" });

          if (error) {
            console.error("Study session sync failed", error);
            return;
          }
        }

        const {
          data: existing,
          error: readError
        } = await client
          .from("study_sessions")
          .select("id")
          .eq("user_id", user.id);

        if (readError) {
          console.error(readError);
          return;
        }

        const keep = new Set(rows.map(r => r.id));

        const remove = (existing || [])
          .map(x => String(x.id))
          .filter(id => !keep.has(id));

        if (remove.length) {
          const { error } = await client
            .from("study_sessions")
            .delete()
            .eq("user_id", user.id)
            .in("id", remove);

          if (error) {
            console.error(
              "Study session delete sync failed",
              error
            );
          }
        }
      },

      async syncSettings(settings) {
        const { error } = await client
          .from("user_settings")
          .upsert({
            user_id: user.id,
            goal: Number(settings.goal) || 10,
            theme:
              settings.theme === "light" ? "light" : "dark",
            exam_name: settings.examName || "",
            exam_date: settings.examDate || null
          }, { onConflict: "user_id" });

        if (error) {
          console.error("Settings sync failed", error);
        }
      }
    };
  }

  // --------------------------------------------------
  // ACTIVATE ACCOUNT AFTER MANUAL LOGIN
  // --------------------------------------------------

  async function activateAccount(
    user,
    reloadAfterLoad = false
  ) {
    if (authBusy) return;

    authBusy = true;

    try {
      await fetchCloudData(user);

      signedInUser = user;
      window.StudySprintUser = user;

      installCloudBridge(user);
      updateIdentity(user);
      closeAuth();

      window.dispatchEvent(
        new CustomEvent("studysprint:account-ready")
      );

      // A single reload is used after manual login so
      // app.js starts with the account's cloud data.
      // Automatic session restoration NEVER calls this.
      if (reloadAfterLoad) {
        window.location.reload();
      }

    } catch (error) {
      console.error("Account activation failed:", error);

      setMessage(
        `Signed in, but cloud data could not load: ${error.message}. Check your Supabase tables and RLS policies.`,
        "error"
      );

    } finally {
      authBusy = false;
    }
  }

  // --------------------------------------------------
  // EVENT LISTENERS
  // --------------------------------------------------

  function bindEvents() {
    $("header-auth-button")?.addEventListener(
      "click",
      () => openAuth("signin")
    );

    $("account-auth-open")?.addEventListener(
      "click",
      () => openAuth("signin")
    );

    $("auth-modal-signin-tab")?.addEventListener(
      "click",
      () => setMode("signin")
    );

    $("auth-modal-signup-tab")?.addEventListener(
      "click",
      () => setMode("signup")
    );

    $("auth-modal-close")?.addEventListener(
      "click",
      closeAuth
    );

    $("auth-modal-backdrop")?.addEventListener(
      "click",
      event => {
        if (event.target === $("auth-modal-backdrop")) {
          closeAuth();
        }
      }
    );

    document.addEventListener("keydown", event => {
      if (
        event.key === "Escape" &&
        $("auth-modal-backdrop") &&
        !$("auth-modal-backdrop").hidden
      ) {
        closeAuth();
      }
    });

    // ----------------------------------------------
    // EMAIL SIGN UP / SIGN IN
    // ----------------------------------------------

    $("optional-auth-form")?.addEventListener(
      "submit",
      async event => {
        event.preventDefault();

        setMessage("");

        if (!client) {
          setMessage(
            "Account access is not configured yet. Add your Supabase publishable key in supabase-config.js, then refresh."
          );
          return;
        }

        const email =
          $("optional-auth-email")?.value.trim() || "";

        const password =
          $("optional-auth-password")?.value || "";

        const name =
          $("optional-auth-name")?.value.trim() || "";

        const confirm =
          $("optional-auth-confirm")?.value || "";

        const submit = $("optional-auth-submit");

        if (!email || !password) {
          return setMessage(
            "Enter your email address and password."
          );
        }

        if (submit) {
          submit.disabled = true;
        }

        try {
          if (mode === "signup") {
            if (!name) {
              throw new Error("Please enter your name.");
            }

            if (password.length < 6) {
              throw new Error(
                "Password must contain at least 6 characters."
              );
            }

            if (password !== confirm) {
              throw new Error(
                "Your passwords do not match."
              );
            }

            const { data, error } =
              await client.auth.signUp({
                email,
                password,
                options: {
                  data: {
                    username: name,
                    full_name: name,
                    name
                  }
                }
              });

            if (error) {
              throw error;
            }

            if (data.session && data.user) {
              await activateAccount(data.user, true);
            } else {
              setMessage(
                "Account created. Check your email to confirm it, then sign in.",
                "success"
              );
            }

          } else {
            const { data, error } =
              await client.auth.signInWithPassword({
                email,
                password
              });

            if (error) {
              throw error;
            }

            await activateAccount(data.user, true);
          }

        } catch (error) {
          console.error(
            "Optional account authentication failed:",
            error
          );

          setMessage(
            error.message || "Could not complete account access."
          );

        } finally {
          if (submit) {
            submit.disabled = false;
          }
        }
      }
    );

    // ----------------------------------------------
    // GOOGLE SIGN IN
    // ----------------------------------------------

    $("optional-auth-google")?.addEventListener(
      "click",
      async () => {
        if (!client) {
          return setMessage(
            "Add your Supabase publishable key in supabase-config.js before using Google sign-in."
          );
        }

        try {
          const { error } =
            await client.auth.signInWithOAuth({
              provider: "google",
              options: {
                redirectTo:
                  location.origin + location.pathname,

                queryParams: {
                  prompt: "select_account"
                }
              }
            });

          if (error) {
            throw error;
          }

        } catch (error) {
          setMessage(
            error.message || "Google sign-in failed."
          );
        }
      }
    );

    // ----------------------------------------------
    // FORGOT PASSWORD
    // ----------------------------------------------

    $("optional-auth-forgot")?.addEventListener(
      "click",
      async () => {
        if (!client) {
          return setMessage(
            "Account access is not configured yet. Add your Supabase publishable key first."
          );
        }

        const email =
          $("optional-auth-email")?.value.trim() || "";

        if (!email) {
          return setMessage(
            "Enter your email address first."
          );
        }

        try {
          const { error } =
            await client.auth.resetPasswordForEmail(
              email,
              {
                redirectTo:
                  location.origin + location.pathname
              }
            );

          if (error) {
            throw error;
          }

          setMessage(
            "If an account exists for that email, a password-reset link has been sent.",
            "success"
          );

        } catch (error) {
          setMessage(error.message);
        }
      }
    );

    // ----------------------------------------------
    // SIGN OUT
    // ----------------------------------------------

    $("signout-button")?.addEventListener(
      "click",
      async () => {
        if (!client) return;

        const button = $("signout-button");

        if (button) {
          button.disabled = true;
        }

        try {
          const { error } =
            await client.auth.signOut();

          if (error) {
            throw error;
          }

          signedInUser = null;

          window.StudySprintCloud = null;
          window.StudySprintUser = guestUser();

          // Bring back the saved Guest data instead
          // of displaying the previous account's data.
          restoreGuestData();

          location.reload();

        } catch (error) {
          if (button) {
            button.disabled = false;
          }

          alert(`Could not sign out: ${error.message}`);
        }
      }
    );
  }

  // --------------------------------------------------
  // STARTUP — RESTORE SESSION BEFORE LOADING APP.JS
  // --------------------------------------------------

  async function init() {
    if (!app) {
      console.error("StudySprint app shell is missing.");
      return;
    }

    document.body.classList.add("studysprint-public");

    // Keep dashboard hidden while checking the session.
    // This prevents the Guest screen flashing first.
    app.hidden = true;

    bindEvents();

    const hasConfig =
      cfg.url &&
      cfg.anonKey &&
      !String(cfg.anonKey).toLowerCase().includes("cant share") &&
      !String(cfg.anonKey).toLowerCase().includes("your_") &&
      !String(cfg.anonKey).toLowerCase().includes("placeholder");

    // ----------------------------------------------
    // STEP 1: CREATE CLIENT AND RESTORE SESSION
    // ----------------------------------------------

    if (
      hasConfig &&
      window.supabase?.createClient
    ) {
      try {
        client = window.supabase.createClient(
          cfg.url,
          cfg.anonKey,
          {
            auth: {
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: true
            }
          }
        );

        const {
          data,
          error
        } = await client.auth.getSession();

        if (error) {
          throw error;
        }

        const existingUser = data?.session?.user;

        // ------------------------------------------
        // STEP 2: EXISTING ACCOUNT FOUND
        // ------------------------------------------

        if (existingUser) {
          // IMPORTANT:
          // Fetch cloud data before app.js starts.
          await fetchCloudData(existingUser);

          signedInUser = existingUser;

          window.StudySprintUser = existingUser;

          installCloudBridge(existingUser);

          updateIdentity(existingUser);

          // Now reveal and start the dashboard once.
          app.hidden = false;

          loadApp();

          return;
        }

      } catch (error) {
        console.error(
          "Session restoration failed:",
          error
        );

        // If cloud data cannot be restored, do not
        // reload repeatedly. Continue with Guest mode.
        client = client || null;
      }

    } else {
      console.warn(
        "Supabase is not configured. StudySprint will open in Guest mode."
      );
    }

    // ----------------------------------------------
    // STEP 3: NO ACCOUNT SESSION — GUEST MODE
    // ----------------------------------------------

    signedInUser = null;

    window.StudySprintCloud = null;

    initGuestData();

    window.StudySprintUser = guestUser();

    updateIdentity(window.StudySprintUser);

    app.hidden = false;

    loadApp();
  }

  // Start StudySprint.
  init().catch(error => {
    console.error(
      "StudySprint initialisation failed:",
      error
    );

    // Last-resort fallback: do not leave the dashboard
    // permanently hidden if initialisation encounters an error.
    initGuestData();

    signedInUser = null;

    window.StudySprintCloud = null;
    window.StudySprintUser = guestUser();

    updateIdentity(window.StudySprintUser);

    if (app) {
      app.hidden = false;
    }

    loadApp();
  });

})();
