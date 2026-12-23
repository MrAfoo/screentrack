import { browser } from 'wxt/browser';

// Origins of the ScreenTrack web dashboard that may request a history import.
// Keep this list narrow: any page on an allowed origin can trigger the
// IMPORT_HISTORY message.
const ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://screentrack-code.vercel.app',
  'https://screentrack-desktop.vercel.app',
];

/** Only accept messages from the trusted web app origins this script is injected into. */
function isAllowedOrigin(origin: string): boolean {
  return ALLOWED_ORIGINS.includes(origin);
}

export default defineContentScript({
  matches: [
    'http://localhost:3000/*',
    'http://127.0.0.1:3000/*',
    'https://screentrack-code.vercel.app/*',
    'https://screentrack-desktop.vercel.app/*',
  ],

  main() {
    window.addEventListener('message', (event) => {
      // Security: only trust messages posted by this window itself from a
      // trusted origin, and reply to that exact origin.
      if (event.source !== window) return;
      if (!isAllowedOrigin(event.origin)) return;
      if (!event.data || event.data.type !== 'SCREENTRACK_IMPORT_HISTORY') return;

      const replyOrigin = event.origin;

      browser.runtime
        .sendMessage({ type: 'IMPORT_HISTORY' })
        .then((response) => {
          window.postMessage(
            {
              type: 'SCREENTRACK_IMPORT_HISTORY_RESPONSE',
              success: response?.success,
              error: response?.error,
            },
            replyOrigin,
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: 'SCREENTRACK_IMPORT_HISTORY_RESPONSE',
              success: false,
              error: err?.message || 'History import failed',
            },
            replyOrigin,
          );
        });
    });
  },
});
