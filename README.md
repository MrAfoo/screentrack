# ScreenTrack — Browser Extension

**Know where your browsing time goes — and stay focused.**

A local-first browser extension that tracks the time you spend on websites, helps you block distractions with focus sessions, daily limits, and scheduled blocks, and only syncs to a dashboard if you choose to connect one.

![Manifest V3](https://img.shields.io/badge/manifest-v3-4285F4)
![WXT](https://img.shields.io/badge/built%20with-WXT-0ea5e9)
![React](https://img.shields.io/badge/React-19-61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6)
![Vitest](https://img.shields.io/badge/tested%20with-Vitest-6e9f18)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

> This repository contains the browser extension only. The optional ScreenTrack dashboard/API is maintained separately in a private repository, but you can point the extension at any compatible API URL.
>
> **Live dashboard:** https://screentrack-desktop.vercel.app · **Privacy policy:** https://screentrack-desktop.vercel.app/privacy · **Issues:** https://github.com/MrAfoo/screentrack/issues

---

## Why ScreenTrack

- **Local-first by default** — tracking, focus sessions, daily limits, schedules, and stats all work without an account.
- **Check yourself before you wreck yourself** — a glanceable popup shows today's usage per site, live tracking state, and your sync status.
- **Actually blocks distractions** — focus sessions, daily limits, and scheduled windows redirect distracting sites to a calm block page.
- **Transparent** — no analytics, no telemetry, no ads. Sync is opt-in and sends data only to the API URL you configure.

---

## Features

### 📊 Browsing time tracking
- Tracks active sites per tab/window and automatically stops counting when you are idle, locked, or away from the browser.
- Tracks only when the page detects recent interaction, so a tab left open in the background does not inflate your time.
- Toolbar badge shows today's tracked time (`42m`, `1.5h`), `FOC` during a focus session, and `OFF` when paused.

### 🎯 Focus sessions
- Start a focus session for 15, 25, 45, or 60 minutes — or a custom duration from 5 to 180 minutes.
- Blocks the categories you choose (`Work`, `Social`, `Entertainment`, `Shopping`, `News`, `Other`).
- Shows a countdown in the popup, syncs focus history when connected, and notifies you when it ends.

### 🚦 Daily limits
- Set a daily limit per site or per category.
- Create limits locally right in Settings, or sync them from your dashboard account.
- Matching uses registrable domains, so a limit on `youtube.com` also covers `music.youtube.com` and `www.youtube.com`.
- When you hit a limit, the site is blocked. Unless **strict mode** is on, you can take a 5-minute override to keep going.

### 🗓️ Scheduled blocks
- Block selected categories and/or specific sites during recurring time windows, e.g. *“No Social or Entertainment on weekdays from 09:00 to 17:00.”*
- Supports overnight windows such as 22:00–06:00 and active-now markers in Settings.

### 🔒 Privacy controls
- **Strict mode**: disables the 5-minute override entirely.
- **Incognito tracking** is off by default and opt-in (requires “Allow in Incognito” in your browser).
- **Export** your data as JSON (authentication tokens are never included) and **clear all data** at any time.
- **Import browser history** (one-time, last 7 days) only runs after you explicitly grant the optional `history` permission.

### 🔄 Optional sync
- Connect a ScreenTrack dashboard to back up sessions, focus history, category overrides, domain overrides, and daily goals across devices.
- Sign in with the same Google account in the dashboard and in **Settings → Sync → Connect account**; the order does not matter, but using a different Google account in each place creates a separate user.
- Sync runs in batches of 100 events, surfaces sign-in/expired-session issues in the UI, retries network errors automatically, and renews the ~1 hour access token automatically using a stored refresh token (no hourly re-login). Sessions expire after **30 days without app/extension activity**; reconnect from **Settings → Account** to start a fresh session (token refresh alone does not count as activity).
- New accounts get a **5-day Pro trial** (no card required). After the trial, the account falls back to **Free** and keeps working:
  - **Free:** dashboard history views for **24 hours** and **2 days**; server keeps synced events for 48 hours.
  - **Pro ($5/month or $48/year):** unlocks **7-day** and **30-day** history views and up to 30 days of server retention.
  - The 7d/30d buttons show a lock and open the pricing modal on Free; the dashboard itself stays usable. Local extension data is not affected by these tiers.

### 🔔 Notifications
- Warns at 80% of a daily limit, alerts at 100%, notifies you when a focus session completes, and shows a weekly summary notification. The optional dashboard can also email weekly Pro summaries when Resend is configured.

---

## Install

### From the Chrome Web Store
_Link will be added once the extension is published._

### From source (unpacked)

**Requirements:** Node.js `^20.19` or `>=22.12`, npm, and Chrome/Edge/Brave (Chromium 102+).

```bash
git clone https://github.com/MrAfoo/screentrack.git
cd screentrack
npm install
npm run build
```

Then load it in your browser:

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the generated `.output/chrome-mv3` folder.
4. Pin **ScreenTrack** to your toolbar.

A welcome page opens on first install. Click the ScreenTrack icon to see today's usage — tracking starts automatically.

---

## Usage

| Area | What you can do |
| --- | --- |
| **Popup** | See today's total and per-site breakdown, live tracking status/timer, pause/resume tracking, toggle incognito data in totals, start a focus session, open Settings or your dashboard. |
| **Settings → Daily limits** | Add or remove local limits for a domain or category. |
| **Settings → Scheduled blocks** | Create recurring category/domain blocks with weekday pickers, start/end times, and optional sites. |
| **Settings → Privacy & focus discipline** | Toggle incognito tracking and strict mode. |
| **Settings → Notifications** | Choose 80%, 100%, focus completion, and weekly summary notifications. |
| **Settings → Sync** | Optionally set an API URL, connect an account, and review what data is sent. |
| **Settings → Local stats** | View 7-day totals, top sites, and time by category — no account required. |
| **Settings → Data** | Export JSON, import browser history, or clear all local data. |

### How blocking works

When a navigation matches an active focus-session category/domain, a scheduled rule window, or a reached daily limit, the tab is redirected to the built-in block page (`blocked.html`). The page explains why the site is blocked and whether an override is available.

---

## Privacy

ScreenTrack is built to work without an account and without a server.

- **Stored locally:** tracked sessions, settings, limits, schedules, focus sessions, and sync status live in `chrome.storage.local` / `chrome.storage.session`.
- **Never collected:** no analytics, no telemetry, no advertising identifiers, no page content, no keystrokes, no form data.
- **When connected to sync:** the extension sends visited domain names, session timestamps, active durations, focus sessions, and limit-related rules to the API URL you configure over HTTPS.
- **Your data, your call:** export everything as JSON (authentication tokens excluded) or wipe all local tracking data from Settings. Disconnecting your account clears the stored access and refresh tokens.

Read the full [Privacy Policy](PRIVACY.md) — also hosted at https://screentrack-desktop.vercel.app/privacy.

---

## Permissions

| Permission | Required? | Why it's needed |
| --- | --- | --- |
| `tabs` | Yes | Identify the active tab/URL to attribute time and enforce blocks. |
| `idle` | Yes | Stop tracking when you are idle or the screen is locked. |
| `storage` | Yes | Persist sessions, settings, limits, schedules, and sync status locally. |
| `alarms` | Yes | Periodic session saving/sync, focus timers, and weekly summaries. |
| `notifications` | Yes | Limit warnings, focus completion, and weekly summaries. |
| `<all_urls>` (host) | Yes | Measure interaction on tracked pages and redirect blocked sites. |
| `history` | Optional | Requested only when you click **Import browser history**. |
| `identity` | Optional on Chrome/Edge/Brave; required on Firefox | Requested on demand when you click **Connect with Google** on Chromium. Firefox does not allow `identity` in `optional_permissions`, so it is listed in `permissions` there. |

No permission is requested silently; optional permissions are asked for from the Settings button that needs them.

---

## Tech stack

- **[WXT](https://wxt.dev)** — next-gen extension framework (Vite-powered, Manifest V3)
- **React 19** + **TypeScript 5.9**
- **Tailwind CSS 3** for UI styling
- **GSAP** for focus-timer animations
- **tldts** for registrable-domain parsing (public suffix list)
- **Vitest** for unit tests

---

## Project structure

```text
.
├── entrypoints/
│   ├── background.ts          # MV3 service worker: tracking engine, blocking, alarms, badge, messaging
│   ├── activity.content.ts    # Content script: measures interaction time and sends heartbeats
│   ├── bridge.content.ts      # Content script: relays history import from the dashboard (origin-checked)
│   ├── popup/                 # Toolbar popup (today's usage, live status, pause, focus panel)
│   ├── options/               # Settings page (limits, schedules, sync, stats, data)
│   ├── blocked/               # Block page for focus, schedule, and limit blocks
│   └── welcome/               # First-run onboarding page
├── components/                # Shared React UI (DomainRow, FocusPanel, TimeDisplay, IncognitoBanner)
├── utils/                     # Storage, sync, tracker, categories, domain, schedule, date, types
├── tests/                     # Vitest unit tests (domain matching, categories, schedules, tracker)
├── assets/                    # Tailwind stylesheet
├── public/icon/               # Extension icons (16/32/48/128)
├── wxt.config.ts              # WXT + manifest configuration
├── vitest.config.ts           # Test configuration
└── package.json
```

### Reliability notes

- The in-flight session is persisted in `chrome.storage.session` and restored if the MV3 service worker restarts.
- All background state mutations and local storage read-modify-writes are serialized through promise queues to prevent race conditions.
- Daily usage is accumulated for both the exact hostname and its registrable root, so limits match subdomains.
- Sync batches events (100 per request), isolates rejected 4xx events so a bad record cannot wedge the queue, and reports 401/403 as a reconnect prompt.
- Access and refresh tokens are stored in `chrome.storage.local` under the settings key; exported JSON redacts both. The background worker refreshes an expiring access token before syncing and retries once after a 401, so the 1-hour Supabase JWT lifetime does not interrupt sync.

---

## Development

```bash
npm install          # installs dependencies and runs `wxt prepare`
npm run dev          # start WXT dev server (Chrome, port 3005)
npm run dev:firefox  # start WXT dev server (Firefox)
npm run build        # production build → .output/chrome-mv3
npm run build:firefox# Firefox build
npm run zip          # package a .zip for Chrome Web Store upload
npm run zip:firefox  # package a .zip for Firefox add-ons
npm run typecheck    # tsc --noEmit
npm run test         # run unit tests with Vitest
```

### Testing

Tests cover pure logic — session finalization, URL handling, registrable-domain matching, category lookup, and schedule windows:

```bash
npm run test
```

### Contributing

Issues and pull requests are welcome. If you are changing tracking, blocking, or sync logic, please add or update tests in `tests/` and run `npm run typecheck && npm run test && npm run build` before opening a PR.

---

## License

[MIT](LICENSE) © 2026 MrAfoo
