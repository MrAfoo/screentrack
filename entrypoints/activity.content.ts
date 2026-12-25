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
    let orphaned = false;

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

      if (orphaned) {
        pendingActiveMs = 0;
        return;
      }

      if (pendingActiveMs >= 1000 || (force && pendingActiveMs > 0)) {
        const duration = pendingActiveMs / 1000;
        pendingActiveMs = 0;
        try {
          // After the extension is reloaded/updated, old content scripts keep
          // running on already-open tabs with an invalidated runtime. Calling
          // sendMessage then throws synchronously ("Extension context
          // invalidated"); stop quietly instead of spamming the page console.
          if (!browser.runtime?.id) {
            orphaned = true;
            return;
          }
          const result = browser.runtime.sendMessage({ type: 'ACTIVITY_HEARTBEAT', duration });
          if (result && typeof result.catch === 'function') {
            result.catch(() => {
              orphaned = true;
            });
          }
        } catch {
          orphaned = true;
        }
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
