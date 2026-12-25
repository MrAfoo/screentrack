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
  // Listen from document_start so the dashboard's Focus button gets an answer
  // as soon as the page becomes interactive.
  runAt: 'document_start',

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

    // Focus Mode control from the dashboard. The web page asks the content
    // script to start/stop/query the extension's active focus session; the
    // content script relays to the background worker and posts back a reply
    // tagged with the caller's requestId.
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      if (!isAllowedOrigin(event.origin)) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
      if (
        data.type !== 'SCREENTRACK_GET_FOCUS_STATE' &&
        data.type !== 'SCREENTRACK_START_FOCUS' &&
        data.type !== 'SCREENTRACK_END_FOCUS'
      ) {
        return;
      }

      const replyOrigin = event.origin;
      const requestId = typeof data.requestId === 'string' ? data.requestId : '';

      const reply = (payload: Record<string, unknown>) => {
        window.postMessage(
          {
            type: 'SCREENTRACK_FOCUS_RESPONSE',
            requestId,
            ...payload,
          },
          replyOrigin,
        );
      };

      // An old content script left behind after the extension was reloaded has
      // no valid runtime. Tell the page to refresh instead of throwing.
      if (!browser.runtime?.id) {
        reply({
          success: false,
          active: null,
          error: 'ScreenTrack was updated. Refresh this page to reconnect to the extension.',
        });
        return;
      }

      let request: Promise<any>;
      try {
        if (data.type === 'SCREENTRACK_GET_FOCUS_STATE') {
          request = browser.runtime.sendMessage({ type: 'GET_FOCUS_STATE' });
        } else if (data.type === 'SCREENTRACK_START_FOCUS') {
          request = browser.runtime.sendMessage({
            type: 'START_FOCUS_SESSION',
            durationMinutes: data.durationMinutes,
            blockedCategories: data.blockedCategories,
            blockedDomains: data.blockedDomains,
          });
        } else {
          request = browser.runtime.sendMessage({ type: 'END_FOCUS_SESSION' });
        }
      } catch (err: any) {
        reply({
          success: false,
          active: null,
          error: err?.message || 'ScreenTrack extension is not available. Refresh this page.',
        });
        return;
      }

      request
        .then((response) => {
          reply({
            success: Boolean(response?.success),
            active: response?.active ?? null,
            error: response?.error,
          });
        })
        .catch((err) => {
          reply({
            success: false,
            active: null,
            error: err?.message || 'Focus Mode request failed. Refresh this page to reconnect.',
          });
        });
    });
  },
});
