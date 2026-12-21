// ============================================================
// Tracker engine — manages active session state
// Pure logic module, no direct browser API calls (injected)
// ============================================================

import {
  type TrackingSession,
  type ActiveSession,
  SKIP_PROTOCOLS,
} from './types';
import { getLocalDateString } from './date';

/**
 * Extract the hostname from a URL string.
 * Returns null for URLs that should not be tracked (internal browser pages, etc.)
 */
export function getDomainFromUrl(url: string | undefined): string | null {
  if (!url) return null;

  // Skip internal browser URLs
  for (const protocol of SKIP_PROTOCOLS) {
    if (url.startsWith(protocol)) return null;
  }

  try {
    const parsed = new URL(url);
    // Only track http/https
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname;
  } catch {
    return null;
  }
}

/**
 * Create a completed TrackingSession from an active session that's ending now.
 * Returns null if the session is too short (< 1 second) to be meaningful.
 */
export function finalizeSession(
  active: ActiveSession,
  sourceName: string,
): TrackingSession | null {
  const endTime = Date.now();
  const durationMs = endTime - active.startTime;
  const durationSeconds = Math.round(durationMs / 1000);

  // Skip sessions shorter than 1 second — likely just tab switching noise
  if (durationSeconds < 1) {
    return null;
  }

  const date = getLocalDateString(active.startTime);

  return {
    id: crypto.randomUUID(),
    domain: active.domain,
    startTime: active.startTime,
    endTime,
    duration: durationSeconds,
    isIncognito: active.isIncognito,
    sourceName,
    synced: false,
    date,
    activeSeconds: Math.round(active.activeSeconds),
  };
}

/**
 * Create a new active session for the given domain.
 */
export function createActiveSession(
  domain: string,
  isIncognito: boolean,
  tabId?: number,
): ActiveSession {
  return {
    domain,
    startTime: Date.now(),
    isIncognito,
    activeSeconds: 0,
    tabId,
  };
}

/**
 * Format seconds into a human-readable duration: "Xh Ym" or "Xm Ys"
 */
export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
  }
  return `${seconds}s`;
}
