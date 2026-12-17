
(() => {
  "use strict";

  const cfg = window.STUDYSPRINT_SUPABASE || {};
  const $ = (id) => document.getElementById(id);

  const screen = $("auth-screen");
  const app = $("app-shell");
  const message = $("auth-message");

  let client = null;
  let mode = "signin";
  let appScriptLoaded = false;

  // --------------------------------------------------
  // SAFE UI HELPERS
  // --------------------------------------------------

  function say(text, kind = "") {
    if (!message) return;

    message.textContent = text;
    message.className = `form-message ${kind}`.trim();
  }

  function showAuth() {
    if (screen) screen.hidden = false;
    if (app) app.hidden = true;
  }

  function showApp(user) {
    if (screen) screen.hidden = true;
    if (app) app.hidden = false;

    window.StudySprintUser = user;

    const name =
      user.user_metadata?.username ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Student";

    if ($("sidebar-user-name")) {
      $("sidebar-user-name").textContent = name;
    }

    if ($("sidebar-user-email")) {
      $("sidebar-user-email").textContent = user.email || "";
    }

    if ($("sidebar-avatar")) {
      $("sidebar-avatar").textContent = name.charAt(0).toUpperCase();
    }

    const signoutButton = $("signout-button");

    if (signoutButton && !signoutButton.dataset.authBound) {
      signoutButton.dataset.authBound = "true";

      signoutButton.addEventListener("click", async () => {
        signoutButton.disabled = true;
        signoutButton.textContent = "Signing out...";

        try {
          const { error } = await client.auth.signOut();

          if (error) throw error;

          location.reload();
        } catch (error) {
          alert("Could not sign out: " + error.message);
          signoutButton.disabled = false;
          signoutButton.textContent = "↗ Sign out";
        }
      });
    }
  }

  // --------------------------------------------------
  // SIGN IN / SIGN UP MODE
  // --------------------------------------------------

  function setMode(nextMode) {
    mode = nextMode;

    const signup = mode === "signup";

    const title = $("auth-title");
    const subtitle = $("auth-subtitle");
    const nameField = $("name-field");
    const nameInput = $("auth-name");
    const confirmField = $("confirm-password-field");
    const confirmInput = $("auth-confirm-password");
    const passwordInput = $("auth-password");
    const submitText = $("auth-submit-text");
    const submitButton = $("auth-submit");
    const forgotButton = $("forgot-password");
    const signinTab = $("signin-tab");
    const signupTab = $("signup-tab");

    if (title) {
      title.textContent = signup
        ? "Create your account"
        : "Welcome back!";
    }

    if (subtitle) {
      subtitle.textContent = signup
        ? "Create an account to keep your study progress with you."
        : "Sign in to continue your learning journey.";
    }

    if (nameField) nameField.hidden = !signup;
    if (nameInput) nameInput.required = signup;

    if (confirmField) confirmField.hidden = !signup;
    if (confirmInput) {
      confirmInput.required = signup;
      confirmInput.value = "";
    }

    if (passwordInput) {
      passwordInput.autocomplete = signup
        ? "new-password"
        : "current-password";
    }

    if (submitText) {
      submitText.textContent = signup
        ? "Create account"
        : "Sign in";
    }

    if (submitButton) {
      submitButton.disabled = false;
    }

    if (forgotButton) {
      forgotButton.hidden = signup;
    }

    if (signinTab) {
      signinTab.classList.toggle("active", !signup);
    }

    if (signupTab) {
      signupTab.classList.toggle("active", signup);
    }

    say("");
  }

  // --------------------------------------------------
  // LOAD EXISTING CLOUD DATA
  // --------------------------------------------------

  async function fetchCloudData(user) {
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

    if (sessionsResult.error) throw sessionsResult.error;
    if (settingsResult.error) throw settingsResult.error;

    const cloudSessions = (sessionsResult.data || []).map((s) => ({
      id: String(s.id),
      date: s.date,
      subject: s.subject,
      minutes: s.minutes,
      confidence: s.confidence,
      notes: s.notes || "",
      createdAt: Number(s.created_at) || Date.now()
    }));

    const localOwner = localStorage.getItem(
      "studysprint.local.owner"
    );

    const localBelongsToThisUser =
      !localOwner || localOwner === user.id;

    let localSessions = [];

    try {
      localSessions = JSON.parse(
        localStorage.getItem("studysprint.sessions.v1") || "[]"
      );
    } catch {
      localSessions = [];
    }

    // Migrate old local sessions only when safe.
    if (
      cloudSessions.length === 0 &&
      localBelongsToThisUser &&
      Array.isArray(localSessions) &&
      localSessions.length
    ) {
      const rows = localSessions.map((s) => ({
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

      if (error) throw error;

      cloudSessions.push(...localSessions);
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
          goal: Number(cloudSettings.goal),
          theme: cloudSettings.theme,
          examName: cloudSettings.exam_name || "",
          examDate: cloudSettings.exam_date || ""
        })
      );
    } else {
      let localSettings = {};

      if (localBelongsToThisUser) {
        try {
          localSettings = JSON.parse(
            localStorage.getItem("studysprint.settings.v1") || "{}"
          );
        } catch {
          localSettings = {};
        }
      }

      const row = {
        user_id: user.id,
        goal: Number(localSettings.goal) || 10,
        theme: localSettings.theme === "light" ? "light" : "dark",
        exam_name: localSettings.examName || "",
        exam_date: localSettings.examDate || null
      };

      const { error } = await client
        .from("user_settings")
        .upsert(row, { onConflict: "user_id" });

      if (error) throw error;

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

    localStorage.setItem("studysprint.local.owner", user.id);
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

      async updateProfile(name) {
        const cleanName = String(name || "").trim();
        if (!cleanName) return { error: "Enter a display name." };

        const { data, error } = await client.auth.updateUser({
          data: {
            username: cleanName,
            full_name: cleanName,
            name: cleanName
          }
        });

        if (error) return { error: error.message };

        user = data.user || user;
        window.StudySprintUser = user;

        [
          "sidebar-user-name",
          "topbar-name",
          "welcome-name",
          "account-display-name"
        ].forEach(id => {
          const element = $(id);
          if (element) element.textContent = cleanName;
        });

        [
          "sidebar-avatar",
          "topbar-avatar",
          "account-avatar"
        ].forEach(id => {
          const element = $(id);
          if (element) element.textContent = cleanName.charAt(0).toUpperCase();
        });

        return { error: null };
      },

      async syncSessions(sessions) {
        const rows = sessions.map((s) => ({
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
            window.dispatchEvent(
              new CustomEvent("studysprint:sync-error")
            );
            return;
          }
        }

        const { data: existing, error: readError } =
          await client
            .from("study_sessions")
            .select("id")
            .eq("user_id", user.id);

        if (readError) {
          console.error(readError);
          return;
        }

        const keep = new Set(rows.map((r) => r.id));

        const remove = (existing || [])
          .map((x) => String(x.id))
          .filter((id) => !keep.has(id));

        if (remove.length) {
          const { error } = await client
            .from("study_sessions")
            .delete()
            .eq("user_id", user.id)
            .in("id", remove);

          if (error) {
            console.error("Study session delete sync failed", error);
          }
        }
      },

      async syncSettings(settings) {
        const { error } = await client
          .from("user_settings")
          .upsert(
            {
              user_id: user.id,
              goal: Number(settings.goal) || 10,
              theme: settings.theme === "light" ? "light" : "dark",
              exam_name: settings.examName || "",
              exam_date: settings.examDate || null
            },
            { onConflict: "user_id" }
          );

        if (error) {
          console.error("Settings sync failed", error);
          window.dispatchEvent(
            new CustomEvent("studysprint:sync-error")
          );
        }
      }
    };
  }

  // --------------------------------------------------
  // START APPLICATION
  // --------------------------------------------------

  async function startApp(user) {
    try {
      say("Loading your saved study data...");

      await fetchCloudData(user);
      installCloudBridge(user);
      showApp(user);

      if (appScriptLoaded) return;

      appScriptLoaded = true;

      const existingScript = document.querySelector(
        'script[data-studysprint-app="true"]'
      );

      if (existingScript) return;

      const script = document.createElement("script");

      script.src = "app.js";
      script.dataset.studysprintApp = "true";

      script.onerror = () => {
        appScriptLoaded = false;
        showAuth();
        say(
          "StudySprint could not load. Please refresh and try again."
        );
      };

      document.body.appendChild(script);

    } catch (error) {
      console.error("StudySprint startup error:", error);

      showAuth();

      say(
        "We couldn't load your cloud data. Check your Supabase setup and try again. (" +
        error.message +
        ")"
      );
    }
  }

  // --------------------------------------------------
  // AUTHENTICATION INITIALIZATION
  // --------------------------------------------------

  async function init() {
    if (!screen || !app || !message) {
      console.error("StudySprint authentication HTML elements are missing.");
      return;
    }

    showAuth();

    if (
      !cfg.url ||
      !cfg.anonKey ||
      cfg.url.includes("YOUR-PROJECT-REF") ||
      cfg.anonKey.includes("YOUR_SUPABASE") ||
      cfg.anonKey === "I CANT SHARE"
    ) {
      say(
        "Setup needed: add your real Supabase Project URL and publishable/anon key in supabase-config.js."
      );

      if ($("auth-submit")) $("auth-submit").disabled = true;
      if ($("google-auth")) $("google-auth").disabled = true;

      return;
    }

    if (!window.supabase?.createClient) {
      say(
        "Supabase library did not load. Check your internet connection and refresh."
      );
      return;
    }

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
      data: { session },
      error
    } = await client.auth.getSession();

    if (error) {
      say(error.message);
      return;
    }

    // Existing logged-in account.
    if (session?.user) {
      await startApp(session.user);
      return;
    }

    setMode("signin");

    // Sign-in tab.
    $("signin-tab")?.addEventListener("click", () => {
      setMode("signin");
    });

    // Create-account tab.
    $("signup-tab")?.addEventListener("click", () => {
      setMode("signup");
    });

    // Email/password form.
    $("auth-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      say("");

      const email = $("auth-email")?.value.trim() || "";
      const password = $("auth-password")?.value || "";
      const name = $("auth-name")?.value.trim() || "";
      const confirmPassword =
        $("auth-confirm-password")?.value || "";

      const submitButton = $("auth-submit");

      if (!email || !password) {
        say("Please enter your email address and password.");
        return;
      }

      if (submitButton) submitButton.disabled = true;

      try {
        if (mode === "signup") {
          if (!name) {
            throw new Error("Please enter your name.");
          }

          if (password.length < 6) {
            throw new Error("Password must contain at least 6 characters.");
          }

          if (password !== confirmPassword) {
            throw new Error("Your passwords do not match.");
          }

          const { data, error } = await client.auth.signUp({
            email,
            password,
            options: {
              data: {
                username: name,
                full_name: name,
                name: name
              }
            }
          });

          if (error) throw error;

          if (data.session && data.user) {
            await startApp(data.user);
          } else {
            say(
              "Your account has been created. Please check your email to confirm it, then sign in.",
              "success"
            );
          }

        } else {
          const { data, error } =
            await client.auth.signInWithPassword({
              email,
              password
            });

          if (error) throw error;

          await startApp(data.user);
        }

      } catch (error) {
        console.error("Authentication error:", error);
        say(error.message || "Authentication failed. Please try again.");

      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });

    // Google authentication.
    $("google-auth")?.addEventListener("click", async () => {
      say("");

      const googleButton = $("google-auth");

      if (googleButton) googleButton.disabled = true;

      try {
        const { error } = await client.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: location.origin + location.pathname,
            queryParams: {
              prompt: "select_account"
            }
          }
        });

        if (error) throw error;

      } catch (error) {
        say(error.message || "Google sign-in failed.");

        if (googleButton) googleButton.disabled = false;
      }
    });

    // Forgot password.
    $("forgot-password")?.addEventListener("click", async () => {
      const email = $("auth-email")?.value.trim() || "";

      if (!email) {
        say("Please enter your email address first.");
        return;
      }

      try {
        const { error } =
          await client.auth.resetPasswordForEmail(email, {
            redirectTo: location.origin + location.pathname
          });

        if (error) throw error;

        say(
          "If an account exists for that email, a password-reset link has been sent.",
          "success"
        );

      } catch (error) {
        say(error.message);
      }
    });

    // Handle sign-out from another part of the application.
    client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        location.reload();
      }
    });
  }

  init().catch((error) => {
    console.error("StudySprint authentication initialization failed:", error);
    showAuth();
    say("Something went wrong while starting StudySprint. Please refresh the page.");
  });

})();
