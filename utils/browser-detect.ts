// ============================================================
// Browser detection — Chromium only (Phase 1)
// Detects Chrome, Edge, and Brave via navigator.userAgent
// ============================================================

export type BrowserName = 'chrome' | 'edge' | 'brave';

/**
 * Detect which Chromium-based browser the extension is running in.
 *
 * Detection order matters — Brave and Edge both include "Chrome" in their UA,
 * so we must check for them first before falling back to Chrome.
 */
export function detectBrowser(): BrowserName {
  const ua = navigator.userAgent;

  // Brave injects a `navigator.brave` object, but also check UA as fallback
  if ((navigator as any).brave?.isBrave) {
    return 'brave';
  }

  // Edge UA contains "Edg/" (not "Edge/" which was the legacy EdgeHTML browser)
  if (ua.includes('Edg/')) {
    return 'edge';
  }

  // Default to Chrome for all other Chromium-based browsers
  return 'chrome';
}
