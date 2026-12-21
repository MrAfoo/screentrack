# Chrome Web Store submission notes

## Store listing copy

**Name:** ScreenTrack

**Short description (≤132 chars):**
Track your browsing time, run focus sessions, set daily site limits, and schedule blocks — local-first.

**Detailed description:**
ScreenTrack helps you understand where your browsing time goes and stay focused.

• See today's screen time per site, right from the toolbar popup
• Start focus sessions (15/25/45/60 minutes or custom) that block distracting categories
• Set daily limits per site or category — create them locally in the extension or sync them from your dashboard
• Schedule recurring blocks, like "no Social or Entertainment sites on weekdays 9–5"
• Strict mode disables the 5-minute override for daily limits
• Pause tracking at any time
• Local-first: everything works without an account and your data stays in your browser
• Optional sync: connect a ScreenTrack dashboard to back up sessions across devices
• Export your local data as JSON or clear it at any time

Your data is never sold. Syncing is opt-in and only sends data to the API URL you configure.

## Single purpose statement

ScreenTrack tracks how long you spend on websites and helps you limit or block distracting sites with focus sessions, daily limits, and scheduled blocks.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `tabs` | The extension needs to know which tab is active and its URL to record which site is being used and to redirect blocked sites. |
| `idle` | The extension stops tracking when the user is idle or the screen is locked so time is not over-counted. |
| `storage` | Used to persist tracked sessions, settings, daily limits, schedules, and focus sessions locally in the browser. |
| `alarms` | Used to periodically save/sync the active session, end focus sessions on time, and show a weekly summary. |
| `notifications` | Used to warn when approaching a daily limit, when a limit is reached, when a focus session completes, and for the weekly summary. |
| `<all_urls>` host permission | A content script runs on pages to measure user interaction (active time) and the extension redirects blocked sites to a local block page. Tracking is required on all sites the user chooses to monitor/block. |
| `history` (optional) | Requested only when the user clicks "Import browser history" in Settings. Used once to estimate the last 7 days of visits. |
| `identity` (optional) | Requested only when the user clicks "Connect with Google" in Settings to sign in to their dashboard for optional sync. |

## Privacy practices disclosures (Chrome Web Store dashboard)

- **Data collected:** Web history (site hostnames, timestamps, durations); Authentication information (auth token only when the user connects an account).
- **Data usage:** App functionality only. Not sold, not used for advertising, not used for creditworthiness/lending.
- **Data transmission:** Encrypted (HTTPS) when syncing to the user-configured API URL.
- **Privacy policy URL:** `https://github.com/MrAfoo/screentrack/blob/main/PRIVACY.md` (or host `PRIVACY.md` on your own domain).
- **Limited Use:** affirm compliance with the Chrome Web Store User Data Policy, including Limited Use requirements.

## Assets checklist

- [ ] Extension icon 128×128 (`public/icon/icon-128.png`)
- [ ] 1–5 screenshots, 1280×800 (popup, focus session, blocked page, settings)
- [ ] Small promo tile 440×280
- [ ] Privacy policy publicly hosted (`https://github.com/MrAfoo/screentrack/blob/main/PRIVACY.md`)
- [ ] Support URL (`https://github.com/MrAfoo/screentrack/issues`)
- [ ] Homepage URL (set a live site, or use `https://github.com/MrAfoo/screentrack`)

## Release checklist

1. `npm run typecheck && npm run test && npm run build` inside `extension/`
2. Verify `extension/.output/chrome-mv3/manifest.json` (permissions list, `options_ui.open_in_tab: true`)
3. Smoke test in a clean Chrome profile:
   - tracking appears in popup, pause/resume works, badge updates
   - focus session blocks categories and completion notification fires
   - local limit blocks the site; override works unless strict mode is on
   - schedule rule blocks during its window
   - incognito banner + opt-in flow
   - settings: add/remove goals & schedules, import history (requests optional permission), connect account (requests optional identity permission), export has no auth token, clear data
   - SW restart: open `chrome://serviceworker-internals`, stop the worker, confirm the in-flight session resumes and isn't lost
4. `npm run zip` → upload `.output/extension-0.1.0-chrome.zip` to the Chrome Web Store Developer Dashboard
