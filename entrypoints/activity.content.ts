import { browser } from 'wxt/browser';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',

  main() {
    // Track the timestamp of the most recent user interaction. Active time is
    // accrued from the start of each 5-second window up to the last interaction
    // (+ a 1s grace period), instead of counting the whole window on a single
    // stray event.
    let lastActivityAt = 0;
    let lastTickAt = Date.now();
    let pendingActiveMs = 0;

    const markActive = () => {
      lastActivityAt = Date.now();
    };

    window.addEventListener('mousemove', markActive, { passive: true });
    window.addEventListener('scroll', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('click', markActive, { passive: true });

    const flush = (force = false) => {
      const now = Date.now();
      if (lastActivityAt >= lastTickAt) {
        pendingActiveMs += Math.min(now - lastTickAt, lastActivityAt - lastTickAt + 1000);
      }
      lastTickAt = now;

      if (pendingActiveMs >= 1000 || (force && pendingActiveMs > 0)) {
        const duration = pendingActiveMs / 1000;
        pendingActiveMs = 0;
        browser.runtime
          .sendMessage({ type: 'ACTIVITY_HEARTBEAT', duration })
          .catch(() => {
            // Service worker may be restarting; the next tick will retry.
          });
      }
    };

    const HEARTBEAT_INTERVAL_MS = 5000;
    setInterval(() => flush(), HEARTBEAT_INTERVAL_MS);

    // Flush accumulated activity when the tab is hidden or closed
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flush(true);
      } else {
        lastTickAt = Date.now();
      }
    });

    window.addEventListener('pagehide', () => flush(true));
  },
});
