
/* StudySprint 2.0 — Main Application
   Works with the newer StudySprint HTML structure.
   Loaded after authentication by auth.js.
*/
(() => {
  "use strict";

  if (window.__STUDYSPRINT_APP_LOADED__) return;
  window.__STUDYSPRINT_APP_LOADED__ = true;

  const $ = id => document.getElementById(id);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const STORAGE = {
    sessions: "studysprint.sessions.v1",
    settings: "studysprint.settings.v1",
    alerts: "studysprint.alerts.v1",
    qr: "studysprint.qr-history.v1"
  };

  const read = (key, fallback) => {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value == null ? fallback : value;
    } catch {
      return fallback;
    }
  };

  const write = (key, value) =>
    localStorage.setItem(key, JSON.stringify(value));

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const uid = () => crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);

  const formatTime = minutes => {
    minutes = Math.max(0, Number(minutes) || 0);
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return hours
      ? `${hours}h ${mins ? `${mins}m` : ""}`.trim()
      : `${mins}m`;
  };

  const formatDate = value => {
    if (!value) return "—";
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric"
        });
  };

  let sessions = read(STORAGE.sessions, []);
  if (!Array.isArray(sessions)) sessions = [];

  sessions = sessions.map(s => ({
    id: String(s.id ?? uid()),
    date: s.date || today(),
    subject: s.subject || "General",
    minutes: Math.max(0, Number(s.minutes) || 0),
    confidence: Math.min(5, Math.max(1, Number(s.confidence) || 3)),
    notes: s.notes || "",
    createdAt: Number(s.createdAt) || Date.now()
  }));

  let settings = {
    goal: 10,
    theme: "dark",
    examName: "",
    examDate: "",
    ...read(STORAGE.settings, {})
  };

  let editingSession = null;
  let charts = {};
  let scanner = null;
  let scannerRunning = false;

  let timerMode = "study";
  let timerRunning = false;
  let timerInterval = null;
  let timerCycle = 0;

  let timerConfig = {
    study: 25,
    short: 5,
    long: 15,
    interval: 4
  };

  let timerRemaining = 25 * 60;

  /* --------------------------------------------------
     Notifications and utility functions
  -------------------------------------------------- */

  function toast(message, type = "info") {
    let element = $("app-toast");

    if (!element) {
      element = document.createElement("div");
      element.id = "app-toast";
      element.className = "app-toast";

      Object.assign(element.style, {
        position: "fixed",
        bottom: "25px",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: "99999",
        padding: "13px 20px",
        borderRadius: "14px",
        background: "#202536",
        color: "#ffffff",
        boxShadow: "0 12px 36px #0004",
        fontSize: "14px",
        maxWidth: "90%",
        transition: "opacity .2s ease"
      });

      document.body.appendChild(element);
    }

    element.textContent = message;
    element.dataset.type = type;
    element.style.opacity = "1";

    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
      element.style.opacity = "0";
    }, 3000);
  }


  let soundContext = null;
  let serviceWorkerRegistration = null;
  let reminderInterval = null;

  function playSound(kind = "tap") {
    if (!read("studysprint.sound", false)) return;

    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      soundContext ||= new AudioContextClass();
      if (soundContext.state === "suspended") soundContext.resume();

      const frequencies = kind === "complete" ? [660, 880] : [520];
      frequencies.forEach((frequency, index) => {
        const oscillator = soundContext.createOscillator();
        const gain = soundContext.createGain();
        const startAt = soundContext.currentTime + index * 0.13;

        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.075, startAt + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);

        oscillator.connect(gain);
        gain.connect(soundContext.destination);
        oscillator.start(startAt);
        oscillator.stop(startAt + 0.24);
      });
    } catch (error) {
      console.warn("StudySprint sound could not play:", error);
    }
  }

  async function copyText(value) {
    const text = String(value ?? "");
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const field = document.createElement("textarea");
        field.value = text;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Clipboard access was denied.");
      }
      return true;
    } catch (error) {
      console.warn("Clipboard copy failed:", error);
      return false;
    }
  }

  function safeHttpUrl(value) {
    try {
      const url = new URL(String(value));
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  async function notifyUser(title, body, tag = "studysprint") {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      return false;
    }

    try {
      if (navigator.serviceWorker?.controller || serviceWorkerRegistration) {
        const registration = serviceWorkerRegistration ||
          await navigator.serviceWorker.ready;
        await registration.showNotification(title, {
          body,
          icon: "./favicon.png",
          badge: "./favicon.png",
          tag,
          renotify: false
        });
      } else {
        new Notification(title, { body, icon: "./favicon.png", tag });
      }
      return true;
    } catch (error) {
      console.warn("Notification could not be displayed:", error);
      return false;
    }
  }

  async function setupBrowserNotifications() {
    if ("serviceWorker" in navigator) {
      try {
        serviceWorkerRegistration = await navigator.serviceWorker.register("./sw.js");
      } catch (error) {
        console.warn("Service worker registration failed:", error);
      }
    }

    if (reminderInterval) clearInterval(reminderInterval);
    reminderInterval = setInterval(async () => {
      if (!read("studysprint.browser.reminder.enabled", false)) return;
      if (!("Notification" in window) || Notification.permission !== "granted") return;

      const time = $("browser-reminder-time")?.value || "18:00";
      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const todayKey = `studysprint.browser.reminder.sent.${today()}`;

      if (currentTime === time && !read(todayKey, false)) {
        const sent = await notifyUser(
          "Time for your study session",
          "A little progress today can make a big difference. Open StudySprint to begin.",
          "daily-study-reminder"
        );
        if (sent) write(todayKey, true);
      }
    }, 30000);
  }

  function saveSessions() {
    write(STORAGE.sessions, sessions);

    if (window.StudySprintCloud?.syncSessions) {
      window.StudySprintCloud.syncSessions(sessions);
    }

    renderAll();
  }

  function saveSettings() {
    write(STORAGE.settings, settings);

    if (window.StudySprintCloud?.syncSettings) {
      window.StudySprintCloud.syncSettings(settings);
    }
  }

  function totalMinutes(list = sessions) {
    return list.reduce(
      (total, session) => total + Number(session.minutes || 0),
      0
    );
  }

  function subjectTotals(list = sessions) {
    const totals = {};

    list.forEach(session => {
      totals[session.subject] =
        (totals[session.subject] || 0) + Number(session.minutes || 0);
    });

    return totals;
  }

  function startOfWeek(date = new Date()) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }

  function weekSessions() {
    const start = startOfWeek();
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    return sessions.filter(session => {
      const date = new Date(`${session.date}T00:00:00`);
      return date >= start && date < end;
    });
  }

  function getStreak() {
    const dates = new Set(
      sessions.filter(s => s.minutes > 0).map(s => s.date)
    );

    let date = new Date(`${today()}T00:00:00`);

    if (!dates.has(today())) {
      date.setDate(date.getDate() - 1);
    }

    let streak = 0;

    while (dates.has(toISO(date))) {
      streak++;
      date.setDate(date.getDate() - 1);
    }

    return streak;
  }

  function toISO(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  /* --------------------------------------------------
     Navigation
  -------------------------------------------------- */

  function showPage(page) {
    const validPages = [
      "dashboard",
      "sessions",
      "history",
      "analytics",
      "goals",
      "timer",
      "scanner",
      "alerts",
      "android",
      "account",
      "settings"
    ];

    if (!validPages.includes(page)) page = "dashboard";

    $$(".page-section").forEach(section => {
      const active = section.dataset.pageSection === page;
      section.hidden = !active;
      section.classList.toggle("active", active);
    });

    $$("[data-page]").forEach(button => {
      const active = button.dataset.page === page;
      button.classList.toggle("active", active);
      button.setAttribute("aria-current", active ? "page" : "false");
    });

    if ($("page-heading")) {
      $("page-heading").textContent =
        page.charAt(0).toUpperCase() + page.slice(1);
    }

    if (page === "analytics") renderAnalytics();
    if (page === "timer") updateTimerUI();
    if (page === "scanner") updateScannerUI();

    document.body.classList.remove("sidebar-open");
  }

  function initNavigation() {
    $$("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        showPage(button.dataset.page);
        playSound("tap");
      });
    });

    const sidebar = $("sidebar");
    const sidebarToggle = $("sidebar-toggle");

    function closeSidebar() {
      sidebar?.classList.remove("open");
      document.body.classList.remove("sidebar-open");
      sidebarToggle?.setAttribute("aria-expanded", "false");
      document.querySelector(".sidebar-backdrop")?.remove();
    }

    function toggleSidebar() {
      if (!sidebar) return;

      if (!window.matchMedia("(max-width: 780px)").matches) {
        document.body.classList.toggle("sidebar-collapsed");
        sidebarToggle?.setAttribute(
          "aria-expanded",
          document.body.classList.contains("sidebar-collapsed") ? "false" : "true"
        );
        return;
      }

      const opening = !sidebar.classList.contains("open");
      closeSidebar();
      if (!opening) return;

      sidebar.classList.add("open");
      document.body.classList.add("sidebar-open");
      sidebarToggle?.setAttribute("aria-expanded", "true");

      if (window.matchMedia("(max-width: 780px)").matches) {
        const backdrop = document.createElement("button");
        backdrop.type = "button";
        backdrop.className = "sidebar-backdrop";
        backdrop.setAttribute("aria-label", "Close navigation menu");
        backdrop.addEventListener("click", closeSidebar);
        document.body.appendChild(backdrop);
      }
    }

    sidebarToggle?.setAttribute("aria-expanded", "false");
    sidebarToggle?.addEventListener("click", toggleSidebar);

    sidebar?.querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", closeSidebar);
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closeSidebar();
    });

    $("notification-button")?.addEventListener("click", () => {
      showPage("alerts");
      closeSidebar();
      playSound("tap");
    });

    $$("[data-go-page]").forEach(button => {
      button.addEventListener("click", () => {
        showPage(button.dataset.goPage);
      });
    });
  }

  /* --------------------------------------------------
     User profile
  -------------------------------------------------- */

  function getUsername() {
    const user = window.StudySprintUser || {};

    return user.user_metadata?.username ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Student";
  }

  function initProfile() {
    const user = window.StudySprintUser || {};
    const name = getUsername();

    [
      "sidebar-user-name",
      "topbar-name",
      "welcome-name",
      "account-display-name",
      "profile-name"
    ].forEach(id => {
      const element = $(id);
      if (!element) return;

      if (element.tagName === "INPUT") {
        if (!element.value) element.value = name;
      } else {
        element.textContent = name;
      }
    });

    [
      "sidebar-user-email",
      "account-display-email",
      "profile-email"
    ].forEach(id => {
      const element = $(id);
      if (!element) return;

      const emailText = user.isDemo
        ? "Local demo · saved in this browser"
        : (user.email || "");
      if (element.tagName === "INPUT") {
        element.value = user.isDemo ? "" : (user.email || "");
      } else {
        element.textContent = emailText;
      }
    });

    [
      "sidebar-avatar",
      "topbar-avatar",
      "account-avatar"
    ].forEach(id => {
      if ($(id)) {
        $(id).textContent = name.charAt(0).toUpperCase();
      }
    });

    if ($("account-provider")) {
      $("account-provider").textContent = user.isDemo
        ? "Guest access"
        : (user.app_metadata?.provider || "Email");
    }
  }

  /* --------------------------------------------------
     Dashboard
  -------------------------------------------------- */

  function renderDashboard() {
    const total = totalMinutes();
    const weekly = totalMinutes(weekSessions());
    const streak = getStreak();

    if ($("stat-total-time")) {
      $("stat-total-time").textContent = formatTime(total);
    }

    if ($("stat-sessions")) {
      $("stat-sessions").textContent = sessions.length;
    }

    if ($("stat-streak")) {
      $("stat-streak").textContent = `${streak} day${streak === 1 ? "" : "s"}`;
    }

    if ($("stat-goal")) {
      $("stat-goal").textContent =
        `${formatTime(weekly)} / ${settings.goal || 10}h`;
    }

    const recent = [...sessions]
      .sort((a, b) =>
        b.date.localeCompare(a.date) || b.createdAt - a.createdAt
      )
      .slice(0, 5);

    if ($("recent-sessions")) {
      $("recent-sessions").innerHTML = recent.length
        ? recent.map(session => `
          <div class="recent-session-item">
            <span class="session-dot"></span>
            <div class="recent-session-info">
              <strong>${escapeHTML(session.subject)}</strong>
              <small>${formatDate(session.date)}</small>
            </div>
            <b>${formatTime(session.minutes)}</b>
          </div>
        `).join("")
        : `<p class="empty-state">No study sessions yet. Add your first session.</p>`;
    }

    const best = Object.entries(subjectTotals())
      .sort((a, b) => b[1] - a[1])[0];

    const insight = $("dashboard-insights");

    if (insight) {
      const todayMinutes = totalMinutes(
        sessions.filter(s => s.date === today())
      );

      insight.innerHTML = `
        <div class="insight-item">
          <strong>${todayMinutes ? `Today's focus: ${formatTime(todayMinutes)}` : "Your next step"}</strong>
          <p>${best
            ? `You have studied ${best[0]} the most. Keep your study routine balanced.`
            : "Add study sessions to unlock your personal insights."}</p>
        </div>
      `;
    }

    renderOverviewChart();
    renderSubjectChart();
  }

  /* --------------------------------------------------
     Charts
  -------------------------------------------------- */

  function drawChart(id, config) {
    const canvas = $(id);

    if (!canvas || !window.Chart) return;

    if (charts[id]) charts[id].destroy();

    charts[id] = new Chart(canvas, config);
  }

  function renderOverviewChart() {
    const labels = [];
    const values = [];

    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);

      const key = toISO(date);

      labels.push(date.toLocaleDateString(undefined, {
        weekday: "short"
      }));

      values.push(
        totalMinutes(sessions.filter(s => s.date === key))
      );
    }

    drawChart("overview-chart", {
      type: "line",
      data: {
        labels,
        datasets: [{
          label: "Study minutes",
          data: values,
          tension: 0.4,
          fill: true,
          borderWidth: 3,
          pointRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 900 },
        plugins: { legend: { display: false } },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { callback: value => `${value}m` }
          }
        }
      }
    });
  }

  function renderSubjectChart() {
    const entries = Object.entries(subjectTotals())
      .sort((a, b) => b[1] - a[1]);

    drawChart("subject-chart", {
      type: "doughnut",
      data: {
        labels: entries.map(entry => entry[0]),
        datasets: [{
          data: entries.map(entry => entry[1]),
          borderWidth: 0,
          hoverOffset: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "68%",
        animation: { duration: 900 },
        plugins: { legend: { position: "bottom" } }
      }
    });
  }

  function renderAnalytics() {
    const weekly = totalMinutes(weekSessions());

    const monthStart = new Date();
    monthStart.setDate(1);

    const monthly = totalMinutes(
      sessions.filter(s =>
        new Date(`${s.date}T00:00:00`) >= monthStart
      )
    );

    if ($("analytics-weekly")) {
      $("analytics-weekly").textContent = formatTime(weekly);
    }

    if ($("analytics-monthly")) {
      $("analytics-monthly").textContent = formatTime(monthly);
    }

    if ($("analytics-average")) {
      $("analytics-average").textContent = sessions.length
        ? formatTime(Math.round(totalMinutes() / sessions.length))
        : "0m";
    }

    const best = Object.entries(subjectTotals())
      .sort((a, b) => b[1] - a[1])[0];

    if ($("analytics-best")) {
      $("analytics-best").textContent = best ? best[0] : "—";
    }

    const labels = [];
    const weeklyValues = [];

    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i * 7);

      const start = startOfWeek(date);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);

      labels.push(start.toLocaleDateString(undefined, {
        day: "numeric",
        month: "short"
      }));

      weeklyValues.push(totalMinutes(sessions.filter(s => {
        const d = new Date(`${s.date}T00:00:00`);
        return d >= start && d < end;
      })));
    }

    drawChart("weekly-chart", {
      type: "bar",
      data: {
        labels,
        datasets: [{
          label: "Study minutes",
          data: weeklyValues,
          borderRadius: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 900 },
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } }
      }
    });

    const subjects = Object.entries(subjectTotals())
      .sort((a, b) => b[1] - a[1]);

    drawChart("performance-chart", {
      type: "bar",
      data: {
        labels: subjects.map(x => x[0]),
        datasets: [{
          label: "Study minutes",
          data: subjects.map(x => x[1]),
          borderRadius: 8
        }]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 900 },
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true } }
      }
    });
  }

  /* --------------------------------------------------
     Study sessions and history
  -------------------------------------------------- */

  function clearSessionForm() {
    $("session-form")?.reset();

    if ($("session-date")) {
      $("session-date").value = today();
    }

    editingSession = null;

    const button = $("session-form")?.querySelector('[type="submit"]');

    if (button) button.textContent = "Save session";
  }

  function editSession(id) {
    const session = sessions.find(s => s.id === id);
    if (!session) return;

    editingSession = id;

    if ($("session-subject")) {
      $("session-subject").value = session.subject;
    }

    if ($("session-date")) {
      $("session-date").value = session.date;
    }

    if ($("session-duration")) {
      $("session-duration").value = session.minutes;
    }

    if ($("session-confidence")) {
      $("session-confidence").value = session.confidence;
    }

    if ($("session-notes")) {
      $("session-notes").value = session.notes;
    }

    const button = $("session-form")?.querySelector('[type="submit"]');

    if (button) button.textContent = "Update session";

    showPage("sessions");
    $("session-form")?.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
  }

  function renderHistory() {
    const body = $("history-table-body");
    if (!body) return;

    const query = ($("history-search")?.value || "")
      .trim().toLowerCase();

    const filter = $("history-filter")?.value || "all";

    let rows = [...sessions].sort((a, b) =>
      b.date.localeCompare(a.date) || b.createdAt - a.createdAt
    );

    if (query) {
      rows = rows.filter(s =>
        `${s.subject} ${s.notes} ${s.date}`.toLowerCase().includes(query)
      );
    }

    if (filter !== "all") {
      rows = rows.filter(s => s.subject === filter);
    }

    body.innerHTML = rows.length
      ? rows.map(s => `
        <tr>
          <td>${formatDate(s.date)}</td>
          <td>${escapeHTML(s.subject)}</td>
          <td>${formatTime(s.minutes)}</td>
          <td>${"★".repeat(s.confidence)}${"☆".repeat(5 - s.confidence)}</td>
          <td>${escapeHTML(s.notes || "—")}</td>
          <td>
            <button type="button" data-edit-session="${escapeHTML(s.id)}">Edit</button>
            <button type="button" data-delete-session="${escapeHTML(s.id)}">Delete</button>
          </td>
        </tr>
      `).join("")
      : `<tr><td colspan="6">No matching study sessions.</td></tr>`;

    const select = $("history-filter");

    if (select) {
      const current = select.value || "all";
      const subjects = [...new Set(sessions.map(s => s.subject))].sort();

      select.innerHTML =
        `<option value="all">All subjects</option>` +
        subjects.map(s =>
          `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`
        ).join("");

      select.value = subjects.includes(current) ? current : "all";
    }
  }

  function initSessions() {
    if ($("session-date")) {
      $("session-date").value = today();
    }

    $("session-form")?.addEventListener("submit", event => {
      event.preventDefault();

      const subject = $("session-subject")?.value.trim();
      const date = $("session-date")?.value || today();
      const minutes = Number($("session-duration")?.value);

      if (!subject || !Number.isFinite(minutes) || minutes <= 0) {
        toast("Enter a subject and a valid study duration.", "error");
        return;
      }

      const record = {
        id: editingSession || uid(),
        date,
        subject,
        minutes: Math.round(minutes),
        confidence: Number($("session-confidence")?.value) || 3,
        notes: $("session-notes")?.value.trim() || "",
        createdAt: Date.now()
      };

      if (editingSession) {
        sessions = sessions.map(s =>
          s.id === editingSession ? record : s
        );
      } else {
        sessions.push(record);
      }

      saveSessions();
      clearSessionForm();
      toast("Study session saved successfully.", "success");
    });

    $("history-search")?.addEventListener("input", renderHistory);
    $("history-filter")?.addEventListener("change", renderHistory);

    $("history-table-body")?.addEventListener("click", event => {
      const edit = event.target.closest("[data-edit-session]");
      const remove = event.target.closest("[data-delete-session]");

      if (edit) {
        editSession(edit.dataset.editSession);
      }

      if (remove) {
        const id = remove.dataset.deleteSession;

        if (confirm("Delete this study session?")) {
          sessions = sessions.filter(s => s.id !== id);
          saveSessions();
          toast("Study session deleted.");
        }
      }
    });
  }

  /* --------------------------------------------------
     Goals and achievements
  -------------------------------------------------- */

  function renderGoals() {
    const weekly = totalMinutes(weekSessions());
    const goal = Math.max(1, Number(settings.goal) || 10);
    const target = goal * 60;
    const percentage = Math.min(100, Math.round(weekly / target * 100));

    if ($("daily-goal")) {
      $("daily-goal").value = goal;
    }

    if ($("goal-progress-text")) {
      $("goal-progress-text").textContent =
        `${formatTime(weekly)} of ${goal}h this week (${percentage}%)`;
    }

    if ($("goal-progress-bar")) {
      $("goal-progress-bar").style.width = `${percentage}%`;
      $("goal-progress-bar").setAttribute("aria-valuenow", percentage);
    }

    const achievements = [
      ["First steps", sessions.length >= 1, "Log your first study session"],
      ["Five sessions", sessions.length >= 5, "Complete five sessions"],
      ["Ten-hour learner", totalMinutes() >= 600, "Study for ten hours"],
      ["Three-day streak", getStreak() >= 3, "Study three consecutive days"],
      ["Weekly target", weekly >= target, "Reach your weekly goal"]
    ];

    if ($("achievement-list")) {
      $("achievement-list").innerHTML = achievements.map(
        ([name, unlocked, description]) => `
          <div class="achievement-item ${unlocked ? "unlocked" : ""}">
            <span>${unlocked ? "✓" : "☆"}</span>
            <div>
              <strong>${name}</strong>
              <small>${description}</small>
            </div>
          </div>
        `
      ).join("");
    }
  }

  function initGoals() {
    $("save-goal")?.addEventListener("click", () => {
      const goal = Number($("daily-goal")?.value);

      if (!Number.isFinite(goal) || goal < 1 || goal > 24) {
        toast("Choose a weekly goal between 1 and 24 hours.", "error");
        return;
      }

      settings.goal = goal;
      saveSettings();
      renderGoals();
      renderDashboard();
      toast("Weekly goal saved.", "success");
    });
  }

  /* --------------------------------------------------
     Pomodoro timer
  -------------------------------------------------- */

  function timerMinutes(mode) {
    return Math.max(1, Number(timerConfig[mode]) || 25);
  }

  function timerName() {
    return timerMode === "study"
      ? "Focus time"
      : timerMode === "short"
        ? "Short break"
        : "Long break";
  }

  function updateTimerUI() {
    const minutes = Math.floor(timerRemaining / 60);
    const seconds = timerRemaining % 60;

    if ($("timer-display")) {
      $("timer-display").textContent =
        `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    }

    if ($("timer-label")) {
      $("timer-label").textContent = timerName();
    }

    if ($("timer-status")) {
      $("timer-status").textContent =
        timerRunning ? "Timer running" : "Ready when you are";
    }

    const circle = $("timer-progress-circle");

    if (circle) {
      const circumference = 2 * Math.PI * 45;
      const total = timerMinutes(timerMode) * 60;
      const progress = Math.max(0, Math.min(1, timerRemaining / total));

      circle.style.strokeDasharray = circumference;
      circle.style.strokeDashoffset =
        circumference * (1 - progress);
    }

    if ($("timer-start")) {
      $("timer-start").textContent = timerRunning ? "Pause" : "Start";
    }

    $$("[data-timer-mode]").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.timerMode === timerMode
      );
    });
  }

  function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    timerRunning = false;
    updateTimerUI();
  }

  function setTimerMode(mode) {
    stopTimer();
    timerMode = mode;
    timerRemaining = timerMinutes(mode) * 60;
    updateTimerUI();
  }

  function finishTimer() {
    stopTimer();

    if (timerMode === "study") {
      timerCycle++;

      const nextBreak =
        timerCycle % timerConfig.interval === 0 ? "long" : "short";

      toast("Focus session complete! Take a break.", "success");

      notifyUser("StudySprint", "Your focus session is complete. Time for a break!", "focus-complete");
      playSound("complete");

      setTimerMode(nextBreak);
    } else {
      toast("Break finished. Ready to focus again?");
      notifyUser("StudySprint", "Your break is over. Ready to focus again?", "break-complete");
      playSound("complete");
      setTimerMode("study");
    }
  }

  function startTimer() {
    if (timerRunning) {
      stopTimer();
      return;
    }

    timerRunning = true;

    timerInterval = setInterval(() => {
      timerRemaining--;

      if (timerRemaining <= 0) {
        finishTimer();
      } else {
        updateTimerUI();
      }
    }, 1000);

    updateTimerUI();
  }

  function initTimer() {
    timerConfig = {
      ...timerConfig,
      ...read("studysprint.timer.v1", {})
    };

    $("study-minutes") && ($("study-minutes").value = timerConfig.study);
    $("short-break-minutes") && ($("short-break-minutes").value = timerConfig.short);
    $("long-break-minutes") && ($("long-break-minutes").value = timerConfig.long);
    $("long-break-interval") && ($("long-break-interval").value = timerConfig.interval);

    timerRemaining = timerMinutes("study") * 60;

    $$("[data-timer-mode]").forEach(button => {
      button.addEventListener("click", () => {
        setTimerMode(button.dataset.timerMode);
      });
    });

    $("timer-start")?.addEventListener("click", startTimer);

    $("timer-reset")?.addEventListener("click", () => {
      setTimerMode(timerMode);
    });

    $("timer-skip")?.addEventListener("click", () => {
      if (timerMode === "study") {
        setTimerMode(
          timerCycle % timerConfig.interval === 0 ? "long" : "short"
        );
      } else {
        setTimerMode("study");
      }
    });

    $("timer-settings-form")?.addEventListener("submit", event => {
      event.preventDefault();

      const config = {
        study: Number($("study-minutes")?.value),
        short: Number($("short-break-minutes")?.value),
        long: Number($("long-break-minutes")?.value),
        interval: Number($("long-break-interval")?.value)
      };

      if (Object.values(config).some(value =>
        !Number.isFinite(value) || value < 1 || value > 180
      )) {
        toast("Timer values must be between 1 and 180 minutes.", "error");
        return;
      }

      timerConfig = config;
      write("studysprint.timer.v1", timerConfig);
      setTimerMode(timerMode);
      toast("Timer settings saved.", "success");
    });

    updateTimerUI();
  }

  /* --------------------------------------------------
     QR scanner
  -------------------------------------------------- */

  function updateScannerUI() {
    if ($("scanner-placeholder")) {
      $("scanner-placeholder").hidden = scannerRunning;
    }

    if ($("scanner-overlay")) {
      $("scanner-overlay").hidden = !scannerRunning;
    }

    if ($("scanner-start")) {
      $("scanner-start").disabled = scannerRunning;
    }

    if ($("scanner-stop")) {
      $("scanner-stop").disabled = !scannerRunning;
    }

    const flashButton = $("scanner-flash");
    if (flashButton) {
      const track = scanner?.getRunningTrack?.();
      const capabilities = track?.getCapabilities?.();
      flashButton.disabled = !scannerRunning || !capabilities?.torch;
      if (!capabilities?.torch) flashButton.classList.remove("active");
    }
  }

  function renderQRHistory() {
    const history = read(STORAGE.qr, []);
    const container = $("qr-history");
    if (!container) return;

    container.innerHTML = history.length
      ? history.map((item, index) => {
          const url = safeHttpUrl(item.value);
          return `
            <div class="qr-history-item">
              <span>${escapeHTML(item.value)}</span>
              <small>${new Date(item.date).toLocaleString()}</small>
              ${url ? `<a class="qr-open-link" href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Open link ↗</a>` : ""}
              <button type="button" data-copy-qr="${index}">Copy</button>
            </div>
          `;
        }).join("")
      : `<p class="empty-state">Your scanned QR codes will appear here.</p>`;
  }

  function addQRResult(value) {
    const history = read(STORAGE.qr, []);
    const result = String(value);

    history.unshift({
      value: result,
      date: new Date().toISOString()
    });

    write(STORAGE.qr, history.slice(0, 20));

    const resultElement = $("qr-result");
    if (resultElement) {
      const url = safeHttpUrl(result);
      resultElement.hidden = false;
      resultElement.innerHTML = `
        <div class="qr-result-value">${escapeHTML(result)}</div>
        ${url ? `<a class="qr-open-link" href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Open link ↗</a>` : ""}
        <button type="button" class="secondary-button qr-copy-result" id="copy-current-qr">Copy result</button>
      `;

      $("copy-current-qr")?.addEventListener("click", async () => {
        const copied = await copyText(result);
        toast(copied ? "Copied to clipboard." : "Could not copy this result.", copied ? "success" : "error");
      });
    }

    renderQRHistory();
    toast("QR code scanned successfully.", "success");
    playSound("tap");
  }

  async function startScanner() {
    if (!window.Html5Qrcode) {
      toast("QR scanner library did not load.", "error");
      return;
    }

    try {
      if (!scanner) {
        scanner = new Html5Qrcode("qr-reader");
      }

      await scanner.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: (width, height) => ({
            width: Math.min(260, width * 0.8),
            height: Math.min(260, height * 0.8)
          })
        },
        decodedText => {
          addQRResult(decodedText);
          stopScanner();
        },
        () => {}
      );

      scannerRunning = true;
      updateScannerUI();
    } catch (error) {
      toast(
        `Camera unavailable: ${error.message || error}. Allow camera access and use HTTPS.`,
        "error"
      );
    }
  }

  async function stopScanner() {
    if (scanner && scannerRunning) {
      try {
        await scanner.stop();
      } catch (error) {
        console.warn("Scanner stop:", error);
      }
    }

    scannerRunning = false;
    updateScannerUI();
  }

  async function scanQRImage(file) {
    if (!file || !window.Html5Qrcode) {
      toast("Select an image and make sure the QR library loaded.", "error");
      return;
    }

    let imageScanner;

    try {
      imageScanner = new Html5Qrcode("qr-reader");
      const result = await imageScanner.scanFile(file, true);

      addQRResult(result);

      try {
        await imageScanner.clear();
      } catch {}
    } catch {
      toast("No readable QR code was found in that image.", "error");
    }
  }

  function initScanner() {
    $("scanner-start")?.addEventListener("click", startScanner);
    $("scanner-stop")?.addEventListener("click", stopScanner);

    $("qr-image-upload")?.addEventListener("change", event => {
      scanQRImage(event.target.files?.[0]);
      event.target.value = "";
    });

    $("clear-scan-history")?.addEventListener("click", () => {
      if (!confirm("Clear all scanned QR history?")) return;

      write(STORAGE.qr, []);

      if ($("qr-result")) {
        $("qr-result").hidden = true;
      }

      renderQRHistory();
    });

    $("qr-history")?.addEventListener("click", event => {
      const button = event.target.closest("[data-copy-qr]");
      if (!button) return;

      const item = read(STORAGE.qr, [])[Number(button.dataset.copyQr)];
      if (!item) return;

      copyText(item.value).then(copied => {
        toast(copied ? "Copied to clipboard." : "Could not copy this QR result.", copied ? "success" : "error");
      });
    });

    $("scanner-flash")?.addEventListener("click", async () => {
      try {
        const track = scanner?.getRunningTrack?.();
        if (!track || typeof track.applyConstraints !== "function") {
          toast("The active camera does not expose flashlight controls.", "error");
          return;
        }

        const capabilities = track.getCapabilities?.();
        if (!capabilities || !("torch" in capabilities) || !capabilities.torch) {
          toast("Flashlight is not supported by this camera or browser.", "error");
          return;
        }

        const enabled = !$("scanner-flash").classList.contains("active");

        await track.applyConstraints({
          advanced: [{ torch: enabled }]
        });

        $("scanner-flash").classList.toggle("active", enabled);
      } catch {
        toast("Could not change flashlight setting.");
      }
    });

    renderQRHistory();
    updateScannerUI();
  }

  /* --------------------------------------------------
     Alerts and insights
  -------------------------------------------------- */

  function renderAlerts() {
    const alerts = read(STORAGE.alerts, {
      study: true,
      goals: true,
      streak: true,
      revision: false,
      weekly: true
    });

    const controls = {
      study: "alert-study",
      goals: "alert-goals",
      streak: "alert-streak",
      revision: "alert-revision",
      weekly: "alert-weekly"
    };

    Object.entries(controls).forEach(([key, id]) => {
      if ($(id)) $(id).checked = alerts[key] !== false;
    });

    const remaining = Math.max(
      0,
      (Number(settings.goal) || 10) * 60 -
      totalMinutes(weekSessions())
    );

    if ($("smart-insights")) {
      $("smart-insights").innerHTML = `
        <div class="insight-item">
          <strong>Weekly study insight</strong>
          <p>${remaining
            ? `${formatTime(remaining)} remaining to reach your weekly goal.`
            : "You have reached your weekly study goal!"}</p>
        </div>
      `;
    }

    if ($("notification-list")) {
      $("notification-list").innerHTML = `
        <div class="notification-item">
          <strong>StudySprint insights</strong>
          <p>Your personal progress insights update when you log study sessions.</p>
        </div>
      `;
    }
  }

  function initAlerts() {
    $("alert-settings-form")?.addEventListener("submit", event => {
      event.preventDefault();

      write(STORAGE.alerts, {
        study: $("alert-study")?.checked,
        goals: $("alert-goals")?.checked,
        streak: $("alert-streak")?.checked,
        revision: $("alert-revision")?.checked,
        weekly: $("alert-weekly")?.checked
      });

      renderAlerts();
      toast("Alert preferences saved.", "success");
    });
  }

  /* --------------------------------------------------
     Theme and preferences
  -------------------------------------------------- */

  function initSettings() {
    const theme = $("dark-theme");
    const animations = $("animations-enabled");
    const sound = $("sound-enabled");

    function applyTheme() {
      const light = settings.theme === "light";

      document.documentElement.dataset.theme =
        light ? "light" : "dark";

      document.body.classList.toggle("light-theme", light);

      if (theme) theme.checked = !light;
    }

    applyTheme();

    theme?.addEventListener("change", () => {
      settings.theme = theme.checked ? "dark" : "light";
      applyTheme();
      saveSettings();
    });

    if (animations) {
      animations.checked = read("studysprint.animations", true);

      document.body.classList.toggle(
        "reduce-motion",
        !animations.checked
      );

      animations.addEventListener("change", () => {
        write("studysprint.animations", animations.checked);

        document.body.classList.toggle(
          "reduce-motion",
          !animations.checked
        );
      });
    }

    if (sound) {
      sound.checked = read("studysprint.sound", false);

      sound.addEventListener("change", () => {
        write("studysprint.sound", sound.checked);
        if (sound.checked) playSound("tap");
      });
    }

    const notificationButton = $("enable-browser-notifications");
    if (notificationButton) {
      notificationButton.addEventListener("click", async () => {
        if (!("Notification" in window)) {
          toast("This browser does not support notifications.", "error");
          return;
        }

        try {
          const permission = Notification.permission === "default"
            ? await Notification.requestPermission()
            : Notification.permission;

          if (permission !== "granted") {
            toast("Allow notifications in your browser settings, then try again.", "error");
            return;
          }

          write("studysprint.browser.reminder.enabled", true);
          await setupBrowserNotifications();
          await notifyUser("StudySprint notifications enabled", "You can now receive timer completion and scheduled study reminders.", "notifications-enabled");
          notificationButton.textContent = "Browser notifications enabled";
          toast("Browser notifications enabled.", "success");
        } catch (error) {
          console.error(error);
          toast("Could not enable browser notifications.", "error");
        }
      });
    }

    $("browser-reminder-time")?.addEventListener("change", event => {
      write("studysprint.browser.reminder.time", event.target.value);
      toast("Daily reminder time saved.", "success");
    });

    if ($("browser-reminder-time")) {
      $("browser-reminder-time").value =
        read("studysprint.browser.reminder.time", "18:00");
    }

    if (read("studysprint.browser.reminder.enabled", false) &&
        "Notification" in window && Notification.permission === "granted") {
      setupBrowserNotifications();
      if (notificationButton) notificationButton.textContent = "Browser notifications enabled";
    }
  }

  /* --------------------------------------------------
     Account management
  -------------------------------------------------- */

  function initAccount() {
    $("password-form")?.addEventListener("submit", async event => {
      event.preventDefault();

      const password = $("new-password")?.value || "";
      const confirmation = $("confirm-new-password")?.value || "";

      if (password.length < 8) {
        toast("Password must contain at least 8 characters.", "error");
        return;
      }

      if (password !== confirmation) {
        toast("Passwords do not match.", "error");
        return;
      }

      if (!window.StudySprintCloud?.updatePassword) {
        toast("Password update is unavailable.", "error");
        return;
      }

      const result =
        await window.StudySprintCloud.updatePassword(password);

      if (result?.error) {
        toast(result.error, "error");
        return;
      }

      $("password-form").reset();
      toast("Password updated successfully.", "success");
    });

    $("profile-form")?.addEventListener("submit", async event => {
      event.preventDefault();

      const name = $("profile-name")?.value.trim();

      if (!name) {
        toast("Enter a display name.", "error");
        return;
      }

      if (!window.StudySprintCloud?.updateProfile) {
        toast("Profile editing needs an update to auth.js.", "error");
        return;
      }

      const result =
        await window.StudySprintCloud.updateProfile(name);

      if (result?.error) {
        toast(result.error, "error");
        return;
      }

      toast("Profile updated.", "success");
    });

    $("delete-account-button")?.addEventListener("click", () => {
      toast("Account deletion requires a secure server-side function. No data has been deleted.");
    });

    $("signout-other-devices")?.addEventListener("click", () => {
      toast("Remote device management requires additional server-side session management.");
    });
  }

  /* --------------------------------------------------
     WhatsApp integration interface
  -------------------------------------------------- */

  function initWhatsApp() {
    $("whatsapp-form")?.addEventListener("submit", event => {
      event.preventDefault();

      if (!$("whatsapp-consent")?.checked) {
        toast("Please provide consent before enabling WhatsApp reminders.", "error");
        return;
      }

      const preferences = {
        number: $("whatsapp-number")?.value.trim(),
        alerts: $("whatsapp-alerts")?.checked,
        reminderTime: $("whatsapp-reminder-time")?.value,
        quietStart: $("whatsapp-quiet-start")?.value,
        quietEnd: $("whatsapp-quiet-end")?.value,
        consent: true
      };

      write("studysprint.whatsapp.preferences.v1", preferences);

      toast(
        "Preferences saved. Actual WhatsApp messages require a verified provider and secure backend."
      );
    });

    $("whatsapp-send-otp")?.addEventListener("click", () => {
      toast("WhatsApp OTP requires a configured WhatsApp Business API backend.");
    });

    $("whatsapp-verify-otp")?.addEventListener("click", () => {
      toast("OTP verification is not configured. Your number has not been verified.");
    });
  }

  /* --------------------------------------------------
     Android download and QR promotion
  -------------------------------------------------- */

  function initAndroid() {
    const url = window.STUDYSPRINT_ANDROID_APK_URL || "";
    const link = $("android-download");
    const status = $("android-download-status");

    if (!link) return;

    if (!url) {
      link.hidden = true;

      if (status) {
        status.textContent =
          "Android app download will appear here when the APK link is configured.";
      }

      return;
    }

    link.href = url;
    link.hidden = false;
    link.target = "_blank";
    link.rel = "noopener";

    if (status) {
      status.textContent = "Android app download is ready.";
    }

    if ($("android-qr-code") && window.QRCode) {
      $("android-qr-code").innerHTML = "";

      new QRCode($("android-qr-code"), {
        text: url,
        width: 180,
        height: 180
      });
    }
  }

  /* --------------------------------------------------
     Modal
  -------------------------------------------------- */

  function initModal() {
    const backdrop = $("modal-backdrop");
    let confirmAction = null;

    function closeModal() {
      if (backdrop) backdrop.hidden = true;
      confirmAction = null;
    }

    $("modal-close")?.addEventListener("click", closeModal);
    $("modal-cancel")?.addEventListener("click", closeModal);

    backdrop?.addEventListener("click", event => {
      if (event.target === backdrop) closeModal();
    });

    $("modal-confirm")?.addEventListener("click", () => {
      const action = confirmAction;
      closeModal();
      action?.();
    });

    window.StudySprintModal = (title, description, action) => {
      if ($("modal-title")) {
        $("modal-title").textContent = title;
      }

      if ($("modal-description")) {
        $("modal-description").textContent = description;
      }

      confirmAction = action;

      if (backdrop) backdrop.hidden = false;
    };
  }

  /* --------------------------------------------------
     Render all app sections
  -------------------------------------------------- */

  function renderAll() {
    renderDashboard();
    renderHistory();
    renderAnalytics();
    renderGoals();
    renderAlerts();
  }

  /* --------------------------------------------------
     Scroll reveal animation — FIX
  -------------------------------------------------- */

  function initReveal() {
    const elements = document.querySelectorAll(".reveal");

    if (!("IntersectionObserver" in window)) {
      elements.forEach(element => {
        element.classList.add("visible");
      });
      return;
    }

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.05
    });

    elements.forEach(element => {
      observer.observe(element);
    });
  }


  /* --------------------------------------------------
     Start application
  -------------------------------------------------- */

  function init() {
    initReveal();
    setupBrowserNotifications();
    initProfile();
    initNavigation();
    initSessions();
    initGoals();
    initTimer();
    initScanner();
    initAlerts();
    initSettings();
    initAccount();
    initWhatsApp();
    initAndroid();
    initModal();

    renderAll();
    showPage("dashboard");

    window.addEventListener("studysprint:sync-error", () => {
      toast("Cloud sync failed. Your latest changes may not be saved online.", "error");
    });

    window.addEventListener("beforeunload", () => {
      if (timerInterval) clearInterval(timerInterval);

      if (scanner && scannerRunning) {
        scanner.stop().catch(() => {});
      }
    });

    console.log("StudySprint 2.0 initialized.");
  }

  try {
    init();
  } catch (error) {
    window.__STUDYSPRINT_APP_LOADED__ = false;
    console.error("StudySprint initialization error:", error);
    toast("StudySprint could not initialize. Check the browser console.");
  }
})();