// ============================================================
// Sync engine — batches unsynced sessions and POSTs to backend
// ============================================================

import {
  type TrackingSession,
  type UsageEvent,
  type CompletedFocusSession,
  type FocusSessionEvent,
  type Settings,
} from './types';
import {
  getUnsyncedSessions,
  markSessionsSynced,
  getSettings,
  getUnsyncedFocusSessions,
  markFocusSessionsSynced,
  saveDomainOverrides,
  saveDailyGoals,
  getSyncStatus,
  setSyncStatus,
} from './storage';

/** Maximum events per POST request */
const BATCH_SIZE = 100;

type SendOutcome = 'ok' | 'auth_error' | 'retry';

/**
 * Convert a local TrackingSession to the backend API's UsageEvent shape.
 */
function toUsageEvent(session: TrackingSession, deviceId: string): UsageEvent {
  return {
    source_type: 'browser',
    source_name: session.sourceName,
    target: session.domain,
    is_incognito: session.isIncognito,
    start_time: new Date(session.startTime).toISOString(),
    end_time: new Date(session.endTime).toISOString(),
    duration_seconds: session.duration,
    active_seconds: session.activeSeconds ?? 0,
    is_imported: session.isImported ?? false,
    device_id: deviceId,
  };
}

/**
 * Convert a local CompletedFocusSession to the backend API's FocusSessionEvent shape.
 */
function toFocusSessionEvent(session: CompletedFocusSession): FocusSessionEvent {
  return {
    id: session.id,
    started_at: new Date(session.startedAt).toISOString(),
    ended_at: new Date(session.endedAt).toISOString(),
    planned_duration_minutes: session.plannedDurationMinutes,
    completed_fully: session.completedFully,
  };
}

function authHeaders(settings: Settings): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${settings.authToken}`,
    'X-Device-Id': settings.deviceId,
  };
}

function isSyncConfigured(settings: Settings): boolean {
  return Boolean(settings.syncEnabled && settings.apiUrl && settings.authToken);
}

/**
 * POST a batch of usage events. Splits the batch on 4xx validation errors to
 * isolate a single poison event instead of blocking the whole queue forever.
 * A single event that still fails with 4xx is dropped (marked synced) with a
 * console error so it can't wedge sync indefinitely.
 */
async function sendEventBatch(
  sessions: TrackingSession[],
  settings: Settings,
): Promise<{ synced: number; outcome: SendOutcome }> {
  if (sessions.length === 0) return { synced: 0, outcome: 'ok' };

  let response: Response;
  try {
    response = await fetch(`${settings.apiUrl}/api/events`, {
      method: 'POST',
      headers: authHeaders(settings),
      body: JSON.stringify({ events: sessions.map((s) => toUsageEvent(s, settings.deviceId)) }),
    });
  } catch (err) {
    console.error('[ScreenTrack Sync] Network error syncing events:', err);
    return { synced: 0, outcome: 'retry' };
  }

  if (response.ok) {
    await markSessionsSynced(new Set(sessions.map((s) => s.id)));
    return { synced: sessions.length, outcome: 'ok' };
  }

  if (response.status === 401 || response.status === 403) {
    console.error('[ScreenTrack Sync] Authentication failed:', response.status);
    return { synced: 0, outcome: 'auth_error' };
  }

  // Permanent client error: isolate the bad event(s) by splitting the batch.
  if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
    if (sessions.length === 1) {
      console.error(
        `[ScreenTrack Sync] Dropping event ${sessions[0].id} after ${response.status} response`,
      );
      await markSessionsSynced(new Set([sessions[0].id]));
      return { synced: 0, outcome: 'ok' };
    }

    const mid = Math.floor(sessions.length / 2);
    const left = await sendEventBatch(sessions.slice(0, mid), settings);
    if (left.outcome !== 'ok') return left;
    const right = await sendEventBatch(sessions.slice(mid), settings);
    return { synced: left.synced + right.synced, outcome: right.outcome };
  }

  console.error('[ScreenTrack Sync] Server returned', response.status);
  return { synced: 0, outcome: 'retry' };
}

/**
 * Run a single sync cycle:
 * 1. Load settings (API URL, auth token, device ID)
 * 2. Collect all unsynced sessions
 * 3. POST them to the backend in batches of BATCH_SIZE
 * 4. Mark successfully synced sessions
 *
 * Returns the number of sessions synced, or -1 on error.
 */
export async function syncSessions(): Promise<number> {
  const settings = await getSettings();

  // Guard: sync requires API URL and auth token to be configured
  if (!isSyncConfigured(settings)) {
    return 0;
  }

  const unsynced = await getUnsyncedSessions();
  if (unsynced.length === 0) {
    return 0;
  }

  let totalSynced = 0;

  for (let i = 0; i < unsynced.length; i += BATCH_SIZE) {
    const batch = unsynced.slice(i, i + BATCH_SIZE);
    const { synced, outcome } = await sendEventBatch(batch, settings);
    totalSynced += synced;

    if (outcome === 'auth_error') {
      await setSyncStatus({
        state: 'auth_error',
        message: 'Your session has expired. Reconnect in Settings.',
      });
      return totalSynced > 0 ? totalSynced : -1;
    }

    if (outcome === 'retry') {
      await setSyncStatus({
        state: 'error',
        message: 'Sync failed. Will retry automatically.',
      });
      return totalSynced > 0 ? totalSynced : -1;
    }
  }

  await setSyncStatus({ state: 'ok', lastSyncAt: Date.now() });
  console.log(`[ScreenTrack Sync] Synced ${totalSynced} sessions`);
  return totalSynced;
}

/**
 * Sync focus sessions to the backend.
 */
export async function syncFocusSessions(): Promise<number> {
  const settings = await getSettings();

  if (!isSyncConfigured(settings)) {
    return 0;
  }

  const unsynced = await getUnsyncedFocusSessions();
  if (unsynced.length === 0) {
    return 0;
  }

  let totalSynced = 0;

  for (let i = 0; i < unsynced.length; i += BATCH_SIZE) {
    const batch = unsynced.slice(i, i + BATCH_SIZE);

    let response: Response;
    try {
      response = await fetch(`${settings.apiUrl}/api/focus-sessions`, {
        method: 'POST',
        headers: authHeaders(settings),
        body: JSON.stringify({ sessions: batch.map(toFocusSessionEvent) }),
      });
    } catch (err) {
      console.error('[ScreenTrack Sync] Network error syncing focus sessions:', err);
      return totalSynced > 0 ? totalSynced : -1;
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        await setSyncStatus({ state: 'auth_error', message: 'Your session has expired. Reconnect in Settings.' });
      } else {
        console.error('[ScreenTrack Sync] Server returned', response.status);
      }
      return totalSynced > 0 ? totalSynced : -1;
    }

    await markFocusSessionsSynced(new Set(batch.map((s) => s.id)));
    totalSynced += batch.length;
  }

  console.log(`[ScreenTrack Sync] Synced ${totalSynced} focus sessions`);
  return totalSynced;
}

/**
 * Fetch domain overrides from the backend and save them locally.
 */
export async function fetchDomainOverrides(): Promise<void> {
  const settings = await getSettings();

  if (!isSyncConfigured(settings)) {
    return;
  }

  try {
    const response = await fetch(`${settings.apiUrl}/api/categories`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${settings.authToken}`,
      },
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        await setSyncStatus({ state: 'auth_error', message: 'Your session has expired. Reconnect in Settings.' });
      } else {
        console.error('[ScreenTrack Sync] Failed to fetch domain overrides:', response.status);
      }
      return;
    }

    const { data } = await response.json();
    if (Array.isArray(data)) {
      const overridesMap: Record<string, string> = {};
      for (const item of data) {
        overridesMap[item.domain] = item.category;
      }
      await saveDomainOverrides(overridesMap);
      console.log(`[ScreenTrack Sync] Saved ${data.length} domain overrides`);
    }

    // A successful authenticated request clears any stale auth/error state
    const current = await getSyncStatus();
    if (current.state === 'auth_error' || current.state === 'error' || current.state === 'disconnected') {
      await setSyncStatus({ state: 'ok', lastSyncAt: Date.now() });
    }
  } catch (err) {
    console.error('[ScreenTrack Sync] Network error fetching domain overrides:', err);
  }
}

/**
 * Fetch daily limits/goals from the backend and save them locally.
 */
export async function fetchDailyGoals(): Promise<void> {
  const settings = await getSettings();

  if (!isSyncConfigured(settings)) {
    return;
  }

  try {
    const response = await fetch(`${settings.apiUrl}/api/goals`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${settings.authToken}`,
      },
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        await setSyncStatus({ state: 'auth_error', message: 'Your session has expired. Reconnect in Settings.' });
      } else {
        console.error('[ScreenTrack Sync] Failed to fetch daily goals:', response.status);
      }
      return;
    }

    const { data } = await response.json();
    if (Array.isArray(data)) {
      await saveDailyGoals(data);
      console.log(`[ScreenTrack Sync] Saved ${data.length} daily goals`);
    }

    // A successful authenticated request clears any stale auth/error state
    const current = await getSyncStatus();
    if (current.state === 'auth_error' || current.state === 'error' || current.state === 'disconnected') {
      await setSyncStatus({ state: 'ok', lastSyncAt: Date.now() });
    }
  } catch (err) {
    console.error('[ScreenTrack Sync] Network error fetching daily goals:', err);
  }
}

/**
 * Run all sync tasks: Usage events, Focus Sessions, Domain Overrides, and Daily Goals
 */
export async function runAllSyncTasks(): Promise<void> {
  await syncSessions();
  await syncFocusSessions();
  await fetchDomainOverrides();
  await fetchDailyGoals();
}
