# StudySprint — Smart Study Planner

StudySprint is a responsive, browser-based study planner that helps students record study sessions, understand which subjects need more attention, and work towards a weekly study-hours goal.

## Features

### Six required features
1. **Add an entry:** Record the date, subject, minutes studied, confidence (1–5), and optional topic notes. Required fields, future dates, impossible dates, invalid confidence ratings, and invalid minute values are rejected.
2. **Saved history:** Study records are saved in the browser with `localStorage`. They remain after refresh or reopening the same browser on the same device.
3. **Edit and delete:** Correct or remove a session. Dashboard totals, charts, progress and alerts recalculate immediately.
4. **Filter and search:** Search subject/topic, filter by subject, and choose a date range.
5. **Goal and dashboard:** Set a weekly study-hours target. See the rolling last-7-days total, subject chart, weakest-confidence subject, and goal progress.
6. **Smart alerts:** Get a revision reminder when a recorded subject has not been studied for 3 or more days, plus a live calculation of remaining weekly goal time.

### Extra features
- Dark and light themes (saved on the device).
- Animated CSS aurora background and glassmorphism panels.
- Responsive layout for Android phones, tablets, Windows and macOS browsers.
- Focus timer with optional 25-minute session logging.
- Study streak, confidence insights and a local rule-based study coach.
- Exam countdown.

## Run locally

No install or build step is required.

1. Download or clone this repository.
2. Open `index.html` in a modern browser.

For best results, run a simple local web server (optional). With Python installed, open a terminal in this folder and run:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Publish free with GitHub Pages

1. Create a **public** GitHub repository named `studysprint`.
2. Upload `index.html`, `styles.css`, `app.js`, `favicon.svg`, `manifest.json`, and this README.
3. Open the repository's **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select the `main` branch and `/ (root)`, then save.
6. Wait for GitHub Pages to publish. Your public URL will look like `https://YOUR-USERNAME.github.io/studysprint/`.
7. Open that URL in a private/incognito window and test adding, editing, deleting, filtering, theme switching, and refreshing.

The app has no account, backend, API key, or database. Each visitor's data is stored locally in their own browser. Clearing browser site data or switching devices/browsers will not transfer that data.

## Tools and libraries used

Disclose these in the project submission:
- **ChatGPT (GPT-6):** AI-assisted planning, code generation and documentation.
- **HTML5:** page structure.
- **CSS3:** responsive styling, glassmorphism, animated aurora background and reduced-motion support.
- **Vanilla JavaScript (ES6+):** validation, app logic, local storage, filtering, timer and dashboard calculations.
- **Chart.js 4.4.7:** subject-time doughnut chart, loaded from jsDelivr CDN.
- **Google Fonts (DM Sans and Space Grotesk):** typography, loaded from Google Fonts.
- **Browser LocalStorage API:** local persistence; no server-side storage.
- **GitHub Pages:** suggested free static hosting platform.

## Notes for judges

- “This week” is implemented exactly as the last 7 calendar days, including today and the 6 preceding days.
- The weakest subject is calculated using the lowest average recorded confidence per subject, across all saved sessions.
- A subject revision alert appears when its most recent recorded session is at least 3 calendar days old.
- The weekly target alert is based on the total study minutes in the last 7 calendar days.
- Sample data is not preloaded. Judges can add fictional records themselves.
- Chart.js and Google Fonts need an internet connection to load. The rest of the app and saved records run in the browser.

## Screenshots

Add screenshots of your running app here before submitting. Suggested captures:
- `screenshots/dashboard-dark.png`
- `screenshots/dashboard-light.png`
- `screenshots/mobile-dashboard.png`
- `screenshots/study-history.png`

## License

You may use and adapt this project for your educational submission. Check the competition's official rules before submitting.
