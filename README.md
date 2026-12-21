# ScreenTrack — Browser Extension

WXT + React browser extension (Manifest V3) that tracks browsing time locally, enforces focus sessions and daily limits, and optionally syncs to a ScreenTrack dashboard.

## Features

- **Local-first tracking**: tracks active sites per tab/window, idle-aware, no account required.
- **Focus sessions**: block categories for a chosen duration; custom 5–180 minute sessions.
- **Daily limits**: per-domain or per-category limits from your dashboard account or created locally.
- **Scheduled blocks**: recurring time windows for categories/domains (supports overnight ranges).
- **Strict mode**: disable the 5-minute limit override.
- **Optional sync**: connect a dashboard to back up sessions, focus history, categories, and goals.
- **History import**: one-time import of the last 7 days of browser history (optional permission).
- **Privacy controls**: data export (auth token excluded), clear all data, incognito opt-in.

## Development

From the repository root (pnpm workspace):

```bash
pnpm install
pnpm dev:ext     # WXT dev server on port 3005
pnpm build:ext   # production build → extension/.output/chrome-mv3
```

Or run directly inside `extension/`:

```bash
npm install
npm run dev
npm run build
npm run zip            # packaged .zip for Chrome Web Store upload
npm run build:firefox  # Firefox MV3 build
npm run typecheck
npm run test
```

Load the unpacked extension from `extension/.output/chrome-mv3` via `chrome://extensions` → **Load unpacked**.

## Project layout

| Path | Purpose |
| --- | --- |
| `entrypoints/background.ts` | Service worker: tracking engine, blocking rules, alarms, badge, messaging |
| `entrypoints/activity.content.ts` | Passively measures interaction time on pages and sends heartbeats |
| `entrypoints/bridge.content.ts` | Relays history-import requests from the web app (origin-checked) |
| `entrypoints/popup/` | Toolbar popup: today's usage, live state, pause/resume, focus panel |
| `entrypoints/options/` | Settings: limits, schedules, sync, stats, data management |
| `entrypoints/blocked/` | Block page for focus/schedule/limit blocks |
| `entrypoints/welcome/` | First-run onboarding page |
| `utils/` | Storage, sync, tracker, categories, domain normalization, schedules, dates |
| `tests/` | Vitest unit tests for pure logic (tracker, categories, domain, schedule) |

## Reliability notes

- The in-flight session and idle state are persisted in `chrome.storage.session` and restored when the MV3 service worker restarts.
- All state mutations and local-storage read-modify-writes run through serialized promise queues to avoid race conditions.
- Daily usage is accumulated for both the exact hostname and its registrable domain, so a limit for `youtube.com` covers `music.youtube.com` and `www.youtube.com`.
- Sync batches events (100 per request), handles 401/403 as an auth error surfaced in the UI, retries network/5xx errors, and isolates rejected 4xx events instead of blocking the queue.

## Permissions

| Permission | Why |
| --- | --- |
| `tabs` | Know which tab is active and its URL to attribute time and enforce blocks |
| `idle` | Stop tracking when the user is idle/locked |
| `storage` | Persist sessions, settings, goals, schedules locally |
| `alarms` | 1-minute session chunk/sync and focus-session timers |
| `notifications` | Limit warnings, focus completion, weekly summary |
| `host_permissions: <all_urls>` | Content script measures interaction on any site and pages can be blocked |
| `optional_permissions: history` | Requested only when the user clicks "Import browser history" |
| `optional_permissions: identity` | Requested only when the user clicks "Connect with Google" |
