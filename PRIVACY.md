# ScreenTrack Privacy Policy

_Last updated: 2026-12-21_

ScreenTrack ("the extension") is a local-first browsing time tracker.

## Data the extension processes

- **Browsing activity**: the hostnames of sites you visit (e.g. `youtube.com`), session start/end timestamps, durations, interaction time, and whether a session occurred in an incognito window. Internal browser pages and non-HTTP(S) URLs are ignored.
- **Optional browser history import**: if you explicitly click "Import browser history", the extension reads the last 7 days of history from your browser to estimate past visits. This happens only after you grant the optional "history" permission.
- **Focus and limit rules**: focus sessions, daily limits, and scheduled blocks you configure, including any locally created limits.
- **Account connection (optional)**: if you connect a ScreenTrack dashboard, authentication tokens (a short-lived access token and a refresh token used to renew it) are stored locally in your browser and sent to the API URL you configure. The refresh token is sent only to that API URL's `/api/auth/refresh` endpoint.

## Where data is stored

All tracking data is stored locally in your browser (`chrome.storage.local` / `chrome.storage.session`) by default. Tracking, focus mode, local daily limits, schedules, and local stats work without an account and without any network connection.

## When data is sent to a server

Only if you configure an API URL and connect an account, the extension sends visited domains, timestamps, durations, active seconds, focus sessions, and limit overrides to that API URL. No data is sent to ScreenTrack or any third party unless you explicitly connect an account. We do not sell data.

## Data retention and deletion

You can export your local data as JSON (authentication tokens excluded) and delete all tracking data at any time from **Settings → Data**. Disconnecting your account removes the locally stored access and refresh tokens. Data already synced to the ScreenTrack dashboard is retained for up to 2 days (48 hours) on the Free plan and up to 30 days on the Pro plan ($5/month or $48/year), then permanently deleted on a daily schedule. That service's privacy policy (`https://screentrack-desktop.vercel.app/privacy`) and settings govern synced data.

## Incognito browsing

Incognito tracking is off by default and additionally requires you to enable "Allow in Incognito" in your browser's extension settings. Incognito sessions are tagged and can be filtered in the popup.

## Permissions

- `tabs`: determine the active site for tracking and enforcing blocks
- `idle`: stop tracking when you are away or locked
- `storage`: keep sessions and settings locally
- `alarms`: periodic session saving and focus timers
- `notifications`: limit and focus alerts
- `history` (optional, on demand): one-time history import
- `identity` (optional on Chromium, required at install on Firefox): account sign-in
- `<all_urls>` host access: page interaction measurement and blocking

## Contact

Questions about this policy or the extension: open an issue at
https://github.com/MrAfoo/screentrack/issues
