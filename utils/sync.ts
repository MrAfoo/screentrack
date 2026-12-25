// ============================================================
// Sync engine - batches unsynced sessions and POSTs to backend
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
  updateSettings,
  getUnsyncedFocusSessions,
  markFocusSessionsSynced,
  saveDomainOverrides,
  saveDailyGoals,
  getSyncStatus,
  setSyncStatus,
} from './storage';

/** Maximum events per POST request */
const BATCH_SIZE = 100;

/** Refresh the access token this long before it expires */
const TOKEN_REFRESH_MARGIN_MS = 60_000;

type SendOutcome = 'ok' | 'auth_error' | 'retry';

type AuthorizedFetchResult =
  | { ok: true; response: Response }
  | { ok: false; error: 'network' | 'no_token' };

let refreshPromise: Promise<string | null> | null = null;

/**
 * Exchange the stored Supabase refresh token for a new access token via the
 * backend. Returns null when the refresh token is missing, invalid/expired, or
 * the request fails; callers then surface an auth error so the user reconnects.
 */
async function refreshAccessToken(settings: Settings): Promise<string | null> {
  if (!settings.refreshToken) return null;

  try {
    const base = settings.apiUrl.replace(/\/+$/, '');
    const response = await fetch(`${base}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: settings.refreshToken }),
    });

    if (!response.ok) {
      console.warn('[ScreenTrack Sync] Token refresh failed:', response.status);
      return null;
    }

    const data = await response.json();
    if (!data?.access_token) return null;

    const tokenExpiresAt =
      typeof data.expires_at === 'number' && data.expires_at > 0
        ? data.expires_at * 1000
        : Date.now() + (Number(data.expires_in) || 3600) * 1000;

    await updateSettings({
      authToken: data.access_token,
      refreshToken:
        typeof data.refresh_token === 'string' && data.refresh_token
          ? data.refresh_token
          : settings.refreshToken,
      tokenExpiresAt,
    });

    return data.access_token as string;
  } catch (err) {
    console.error('[ScreenTrack Sync] Network error refreshing token:', err);
    return null;
  }
}

/**
 * Returns a usable access token, refreshing it when it is missing, close to
 * expiry, or when `forceRefresh` is true (e.g. after a 401). Returns null if no
 * token can be obtained.
 */
export async function getValidAuthToken(forceRefresh = false): Promise<string | null> {
  const settings = await getSettings();
  if (!settings.authToken && !settings.refreshToken) return null;

  // Legacy sessions without a refresh token keep their old behavior.
  if (!settings.refreshToken) return settings.authToken || null;

  const expiring =
    settings.tokenExpiresAt > 0 &&
    Date.now() >= settings.tokenExpiresAt - TOKEN_REFRESH_MARGIN_MS;
  const missing = !settings.authToken;

  if (!forceRefresh && !expiring && !missing) {
    return settings.authToken;
  }

  if (!refreshPromise) {
    refreshPromise = refreshAccessToken(settings).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/**
 * Fetch an API path with a valid bearer token. On 401/403 it refreshes the
 * token once and retries; if refresh is impossible the final 401 response is
 * returned so callers can mark the sync as auth_error.
 */
export async function authorizedFetch(
  settings: Settings,
  path: string,
  init: RequestInit = {},
): Promise<AuthorizedFetchResult> {
  const base = settings.apiUrl.replace(/\/+$/, '');
  const url = `${base}${path}`;

  const token = await getValidAuthToken();
  if (!token) return { ok: false, error: 'no_token' };

  const requestWith = (accessToken: string) =>
    fetch(url, {
      ...init,
      headers: {
        ...((init.headers as Record<string, string> | undefined) || {}),
        Authorization: `Bearer ${accessToken}`,
      },
    });

  let response: Response;
  try {
    response = await requestWith(token);
  } catch (err) {
    console.error('[ScreenTrack Sync] Network error:', err);
    return { ok: false, error: 'network' };
  }

  if (response.status === 401 || response.status === 403) {
    const refreshed = await getValidAuthToken(true);
    if (refreshed && refreshed !== token) {
      try {
        response = await requestWith(refreshed);
      } catch (err) {
        console.error('[ScreenTrack Sync] Network error after token refresh:', err);
        return { ok: false, error: 'network' };
      }
    }
  }

  return { ok: true, response };
}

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

function isSyncConfigured(settings: Settings): boolean {
  return Boolean(
    settings.syncEnabled && settings.apiUrl && (settings.authToken || settings.refreshToken),
  );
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

  const result = await authorizedFetch(settings, '/api/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': settings.deviceId,
    },
    body: JSON.stringify({ events: sessions.map((s) => toUsageEvent(s, settings.deviceId)) }),
  });

  if (!result.ok) {
    if (result.error === 'network') {
      return { synced: 0, outcome: 'retry' };
    }
    console.error('[ScreenTrack Sync] No valid auth token available');
    return { synced: 0, outcome: 'auth_error' };
  }

  const response = result.response;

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

    const result = await authorizedFetch(settings, '/api/focus-sessions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': settings.deviceId,
      },
      body: JSON.stringify({ sessions: batch.map(toFocusSessionEvent) }),
    });

    if (!result.ok) {
      if (result.error === 'no_token') {
        await setSyncStatus({ state: 'auth_error', message: 'Your session has expired. Reconnect in Settings.' });
      }
      return totalSynced > 0 ? totalSynced : -1;
    }

    const response = result.response;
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
    const result = await authorizedFetch(settings, '/api/categories', { method: 'GET' });

    if (!result.ok) {
      if (result.error === 'no_token') {
        await setSyncStatus({ state: 'auth_error', message: 'Your session has expired. Reconnect in Settings.' });
      } else {
        console.error('[ScreenTrack Sync] Network error fetching domain overrides');
      }
      return;
    }

    const response = result.response;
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
    const result = await authorizedFetch(settings, '/api/goals', { method: 'GET' });

    if (!result.ok) {
      if (result.error === 'no_token') {
        await setSyncStatus({ state: 'auth_error', message: 'Your session has expired. Reconnect in Settings.' });
      } else {
        console.error('[ScreenTrack Sync] Network error fetching daily goals');
      }
      return;
    }

    const response = result.response;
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
 * Run all sync tasks: Usage events, Focus Sessions, Domain Overrides, and Daily Goals.
 *
 * Runs are serialized. Tab switches, alarm ticks, focus changes and popup
 * actions can all kick off a sync at the same time; if two cycles read the
 * same unsynced sessions before either marks them synced, those sessions get
 * POSTed twice and the dashboard double-counts them. While a cycle is in
 * flight, new callers coalesce into one follow-up pass so sessions saved
 * during the current pass are still picked up immediately.
 */
let syncCyclePromise: Promise<void> | null = null;
let syncCycleFollowUp = false;

async function runAllSyncTasksOnce(): Promise<void> {
  await syncSessions();
  await syncFocusSessions();
  await fetchDomainOverrides();
  await fetchDailyGoals();
}

export function runAllSyncTasks(): Promise<void> {
  if (syncCyclePromise) {
    syncCycleFollowUp = true;
    return syncCyclePromise;
  }

  syncCyclePromise = (async () => {
    try {
      do {
        syncCycleFollowUp = false;
        await runAllSyncTasksOnce();
      } while (syncCycleFollowUp);
    } finally {
      syncCyclePromise = null;
    }
  })();

  return syncCyclePromise;
}
