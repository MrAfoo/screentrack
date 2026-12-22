// ============================================================
// Storage abstraction for chrome.storage.local (+ session)
// Handles sessions, settings, goals, schedules, and device ID
//
// All write paths go through a single promise queue so concurrent
// read-modify-write operations (e.g. alarm chunking racing with a tab
// switch) cannot overwrite each other.
// ============================================================

import { browser } from 'wxt/browser';
import {
  type TrackingSession,
  type Settings,
  type ActiveSession,
  type ActiveFocusSession,
  type CompletedFocusSession,
  type DailyGoal,
  type DailyUsageMap,
  type ScheduleRule,
  type SyncStatus,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
} from './types';
import { getLocalDateString } from './date';
import { getDomainVariants } from './domain';

// ---- Write queue ----

let storageQueue: Promise<unknown> = Promise.resolve();

/**
 * Serialize storage mutations. Reads happen inside the queued task so a
 * read-modify-write always sees the result of the previous mutation.
 */
function enqueueStorage<T>(task: () => Promise<T>): Promise<T> {
  const run = storageQueue.then(task, task);
  storageQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// ---- Helpers ----

/** Get today's date as YYYY-MM-DD */
export function getTodayKey(): string {
  return getLocalDateString();
}

/** Build storage key for a specific date's sessions */
function sessionsKey(date: string): string {
  return `${STORAGE_KEYS.SESSIONS_PREFIX}${date}`;
}

// ---- Device ID ----

/**
 * Get or create a persistent device ID.
 * Generated once on first install, persisted forever in chrome.storage.local.
 */
export async function getDeviceId(): Promise<string> {
  return enqueueStorage(async () => {
    const result = await browser.storage.local.get(STORAGE_KEYS.DEVICE_ID);
    let deviceId = result[STORAGE_KEYS.DEVICE_ID] as string | undefined;

    if (!deviceId) {
      deviceId = crypto.randomUUID();
      await browser.storage.local.set({ [STORAGE_KEYS.DEVICE_ID]: deviceId });
    }

    return deviceId;
  });
}

// ---- Settings ----

/** Load user settings, merging with defaults for any missing fields */
export async function getSettings(): Promise<Settings> {
  const result = await browser.storage.local.get(STORAGE_KEYS.SETTINGS);
  const stored = result[STORAGE_KEYS.SETTINGS] as Partial<Settings> | undefined;

  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...stored,
  };

  // Ensure device ID is populated
  if (!settings.deviceId) {
    settings.deviceId = await getDeviceId();
    await saveSettings(settings);
  }

  return settings;
}

/** Persist settings to chrome.storage.local */
export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
}

/**
 * Merge a partial update into the stored settings using the storage queue, so
 * updates from the background worker (e.g. token refresh) and the options page
 * cannot overwrite each other. Returns the merged settings.
 */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  return enqueueStorage(async () => {
    const result = await browser.storage.local.get(STORAGE_KEYS.SETTINGS);
    const stored = (result[STORAGE_KEYS.SETTINGS] as Partial<Settings> | undefined) || {};
    const updated: Settings = { ...DEFAULT_SETTINGS, ...stored, ...patch };
    await browser.storage.local.set({ [STORAGE_KEYS.SETTINGS]: updated });
    return updated;
  });
}

// ---- Sessions ----

/** Save a completed session, appending it to the day's session list */
export async function saveSession(session: TrackingSession): Promise<void> {
  await saveSessions([session]);
}

/** Save multiple sessions in one queued write, grouped by date */
export async function saveSessions(newSessions: TrackingSession[]): Promise<void> {
  if (newSessions.length === 0) return;

  await enqueueStorage(async () => {
    const byDate = new Map<string, TrackingSession[]>();
    for (const session of newSessions) {
      const list = byDate.get(session.date) ?? [];
      list.push(session);
      byDate.set(session.date, list);
    }

    for (const [date, additions] of byDate.entries()) {
      const key = sessionsKey(date);
      const result = await browser.storage.local.get(key);
      const existing: TrackingSession[] = (result[key] as TrackingSession[]) || [];
      await browser.storage.local.set({ [key]: [...existing, ...additions] });
    }
  });
}

/** Get all sessions for today */
export async function getTodaySessions(): Promise<TrackingSession[]> {
  const key = sessionsKey(getTodayKey());
  const result = await browser.storage.local.get(key);
  return (result[key] as TrackingSession[]) || [];
}

/** Get sessions for a specific date */
export async function getSessionsByDate(date: string): Promise<TrackingSession[]> {
  const key = sessionsKey(date);
  const result = await browser.storage.local.get(key);
  return (result[key] as TrackingSession[]) || [];
}

/** Get every stored session across all dates */
export async function getAllSessions(): Promise<TrackingSession[]> {
  const all = await browser.storage.local.get(null);
  const sessions: TrackingSession[] = [];

  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(STORAGE_KEYS.SESSIONS_PREFIX) && Array.isArray(value)) {
      sessions.push(...(value as TrackingSession[]));
    }
  }

  return sessions;
}

/**
 * Get all unsynced sessions across all stored dates.
 * Scans storage for all keys matching the sessions prefix.
 */
export async function getUnsyncedSessions(): Promise<TrackingSession[]> {
  const all = await browser.storage.local.get(null);
  const unsynced: TrackingSession[] = [];

  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(STORAGE_KEYS.SESSIONS_PREFIX) && Array.isArray(value)) {
      for (const session of value as TrackingSession[]) {
        if (!session.synced) {
          unsynced.push(session);
        }
      }
    }
  }

  // Oldest first so batches are chronological
  return unsynced.sort((a, b) => a.startTime - b.startTime);
}

/**
 * Mark a set of sessions as synced by their IDs.
 * Updates sessions in-place across all date keys.
 */
export async function markSessionsSynced(sessionIds: Set<string>): Promise<void> {
  if (sessionIds.size === 0) return;

  await enqueueStorage(async () => {
    const all = await browser.storage.local.get(null);
    const updates: Record<string, TrackingSession[]> = {};

    for (const [key, value] of Object.entries(all)) {
      if (key.startsWith(STORAGE_KEYS.SESSIONS_PREFIX) && Array.isArray(value)) {
        let changed = false;
        const sessions = value as TrackingSession[];

        for (const session of sessions) {
          if (sessionIds.has(session.id)) {
            session.synced = true;
            changed = true;
          }
        }

        if (changed) {
          updates[key] = sessions;
        }
      }
    }

    if (Object.keys(updates).length > 0) {
      await browser.storage.local.set(updates);
    }
  });
}

/**
 * Clear all session data from local storage.
 * Preserves settings and device ID.
 */
export async function clearAllSessions(): Promise<void> {
  await enqueueStorage(async () => {
    const all = await browser.storage.local.get(null);

    const keysToRemove = Object.keys(all).filter(
      (key) =>
        key.startsWith(STORAGE_KEYS.SESSIONS_PREFIX) ||
        key.startsWith(STORAGE_KEYS.FOCUS_SESSIONS_PREFIX) ||
        key.startsWith(STORAGE_KEYS.DAILY_USAGE_PREFIX),
    );

    if (keysToRemove.length > 0) {
      await browser.storage.local.remove(keysToRemove);
    }
  });
}

/** One-time migration to convert UTC date keys to local date keys */
export async function migrateLocalDates(): Promise<void> {
  await enqueueStorage(async () => {
    const all = await browser.storage.local.get(null);
    const updates: Record<string, TrackingSession[]> = {};
    const removes: string[] = [];

    const reBinned = new Map<string, TrackingSession[]>();
    let migratedCount = 0;

    for (const [key, value] of Object.entries(all)) {
      if (key.startsWith(STORAGE_KEYS.SESSIONS_PREFIX) && Array.isArray(value)) {
        const oldDateStr = key.replace(STORAGE_KEYS.SESSIONS_PREFIX, '');
        const sessions = value as TrackingSession[];

        for (const session of sessions) {
          const correctDateStr = getLocalDateString(session.startTime);
          if (correctDateStr !== oldDateStr || session.date !== correctDateStr) {
            migratedCount++;
          }

          session.date = correctDateStr;

          const targetKey = `${STORAGE_KEYS.SESSIONS_PREFIX}${correctDateStr}`;
          if (!reBinned.has(targetKey)) {
            reBinned.set(targetKey, []);
          }
          reBinned.get(targetKey)!.push(session);
        }

        removes.push(key);
      }
    }

    if (removes.length > 0) {
      for (const [newKey, newSessions] of reBinned.entries()) {
        updates[newKey] = newSessions;
      }

      // We remove all old session keys and then save the newly binned ones
      await browser.storage.local.remove(removes);
      if (Object.keys(updates).length > 0) {
        await browser.storage.local.set(updates);
      }
      if (migratedCount > 0) {
        console.log(`[ScreenTrack Migration] Migrated ${migratedCount} sessions to local timezone keys.`);
      }
    }
  });
}

// ---- Active session persistence (storage.session) ----

/**
 * In "incognito: split" mode a separate background worker runs for incognito
 * windows. Namespace the session key by context so the regular and incognito
 * workers don't overwrite each other's in-flight session.
 */
function activeSessionStorageKey(): string {
  let inIncognito = false;
  try {
    inIncognito = Boolean(browser.extension?.inIncognitoContext);
  } catch {
    inIncognito = false;
  }
  return inIncognito ? `${STORAGE_KEYS.ACTIVE_SESSION}_incognito` : STORAGE_KEYS.ACTIVE_SESSION;
}

/** Restore the in-flight session that survived a service worker restart */
export async function getPersistedActiveSession(): Promise<ActiveSession | null> {
  const key = activeSessionStorageKey();
  const result = await browser.storage.session.get(key);
  return (result[key] as ActiveSession) || null;
}

/** Persist (or clear) the in-flight session so SW termination doesn't lose it */
export async function setPersistedActiveSession(session: ActiveSession | null): Promise<void> {
  const key = activeSessionStorageKey();
  if (session) {
    await browser.storage.session.set({ [key]: session });
  } else {
    await browser.storage.session.remove(key);
  }
}

// ---- Domain Overrides ----

/** Get all domain overrides */
export async function getDomainOverrides(): Promise<Record<string, string>> {
  const result = await browser.storage.local.get(STORAGE_KEYS.DOMAIN_OVERRIDES);
  return (result[STORAGE_KEYS.DOMAIN_OVERRIDES] as Record<string, string>) || {};
}

/** Save domain overrides */
export async function saveDomainOverrides(overrides: Record<string, string>): Promise<void> {
  await enqueueStorage(async () => {
    await browser.storage.local.set({ [STORAGE_KEYS.DOMAIN_OVERRIDES]: overrides });
  });
}

// ---- Focus Sessions ----

/** Get the currently active focus session */
export async function getActiveFocusSession(): Promise<ActiveFocusSession | null> {
  const result = await browser.storage.local.get(STORAGE_KEYS.ACTIVE_FOCUS_SESSION);
  return (result[STORAGE_KEYS.ACTIVE_FOCUS_SESSION] as ActiveFocusSession) || null;
}

/** Set the currently active focus session */
export async function setActiveFocusSession(session: ActiveFocusSession | null): Promise<void> {
  await enqueueStorage(async () => {
    if (session) {
      await browser.storage.local.set({ [STORAGE_KEYS.ACTIVE_FOCUS_SESSION]: session });
    } else {
      await browser.storage.local.remove(STORAGE_KEYS.ACTIVE_FOCUS_SESSION);
    }
  });
}

/** Build storage key for a specific date's focus sessions */
function focusSessionsKey(date: string): string {
  return `${STORAGE_KEYS.FOCUS_SESSIONS_PREFIX}${date}`;
}

/** Save a completed focus session */
export async function saveFocusSession(session: CompletedFocusSession): Promise<void> {
  await enqueueStorage(async () => {
    const dateStr = getLocalDateString(session.startedAt);
    const key = focusSessionsKey(dateStr);
    const result = await browser.storage.local.get(key);
    const sessions: CompletedFocusSession[] = (result[key] as CompletedFocusSession[]) || [];
    await browser.storage.local.set({ [key]: [...sessions, session] });
  });
}

/** Get all unsynced focus sessions */
export async function getUnsyncedFocusSessions(): Promise<CompletedFocusSession[]> {
  const all = await browser.storage.local.get(null);
  const unsynced: CompletedFocusSession[] = [];

  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(STORAGE_KEYS.FOCUS_SESSIONS_PREFIX) && Array.isArray(value)) {
      for (const session of value as CompletedFocusSession[]) {
        if (!session.synced) {
          unsynced.push(session);
        }
      }
    }
  }

  return unsynced;
}

/** Mark focus sessions as synced */
export async function markFocusSessionsSynced(sessionIds: Set<string>): Promise<void> {
  if (sessionIds.size === 0) return;

  await enqueueStorage(async () => {
    const all = await browser.storage.local.get(null);
    const updates: Record<string, CompletedFocusSession[]> = {};

    for (const [key, value] of Object.entries(all)) {
      if (key.startsWith(STORAGE_KEYS.FOCUS_SESSIONS_PREFIX) && Array.isArray(value)) {
        let changed = false;
        const sessions = value as CompletedFocusSession[];

        for (const session of sessions) {
          if (sessionIds.has(session.id)) {
            session.synced = true;
            changed = true;
          }
        }

        if (changed) {
          updates[key] = sessions;
        }
      }
    }

    if (Object.keys(updates).length > 0) {
      await browser.storage.local.set(updates);
    }
  });
}

// ---- Daily Goals & Usage ----

/** Get all synced daily goals (from backend) */
export async function getSyncedDailyGoals(): Promise<DailyGoal[]> {
  const result = await browser.storage.local.get(STORAGE_KEYS.DAILY_GOALS);
  return (result[STORAGE_KEYS.DAILY_GOALS] as DailyGoal[]) || [];
}

/** Save synced (backend) daily goals */
export async function saveDailyGoals(goals: DailyGoal[]): Promise<void> {
  await enqueueStorage(async () => {
    await browser.storage.local.set({ [STORAGE_KEYS.DAILY_GOALS]: goals });
  });
}

/** Get locally configured daily goals */
export async function getLocalDailyGoals(): Promise<DailyGoal[]> {
  const result = await browser.storage.local.get(STORAGE_KEYS.LOCAL_GOALS);
  return (result[STORAGE_KEYS.LOCAL_GOALS] as DailyGoal[]) || [];
}

/** Save locally configured daily goals */
export async function saveLocalDailyGoals(goals: DailyGoal[]): Promise<void> {
  await enqueueStorage(async () => {
    await browser.storage.local.set({ [STORAGE_KEYS.LOCAL_GOALS]: goals });
  });
}

/** All active daily goals: synced from backend plus locally created ones */
export async function getDailyGoals(): Promise<DailyGoal[]> {
  const [synced, local] = await Promise.all([getSyncedDailyGoals(), getLocalDailyGoals()]);
  const seen = new Set(synced.map((goal) => goal.id));
  return [...synced, ...local.filter((goal) => !seen.has(goal.id)).map((goal) => ({ ...goal, local: true }))];
}

/** Get the daily usage map for a specific date */
export async function getDailyUsageMap(date: string): Promise<DailyUsageMap> {
  const key = `${STORAGE_KEYS.DAILY_USAGE_PREFIX}${date}`;
  const result = await browser.storage.local.get(key);
  return (result[key] as DailyUsageMap) || {};
}

/**
 * Increment the daily usage for a domain and its category.
 * Also increments the registrable root domain (so limits for "youtube.com"
 * cover "music.youtube.com") and the 'total' key.
 * @param date The date string (e.g. 2026-06-24)
 * @param domain The tracked hostname
 * @param category The category of the domain
 * @param durationSeconds The duration to add
 */
export async function incrementDailyUsage(
  date: string,
  domain: string,
  category: string,
  durationSeconds: number,
): Promise<DailyUsageMap> {
  return enqueueStorage(async () => {
    const key = `${STORAGE_KEYS.DAILY_USAGE_PREFIX}${date}`;
    const result = await browser.storage.local.get(key);
    const usageMap: DailyUsageMap = (result[key] as DailyUsageMap) || {};

    for (const variant of getDomainVariants(domain)) {
      usageMap[variant] = (usageMap[variant] || 0) + durationSeconds;
    }
    usageMap[category] = (usageMap[category] || 0) + durationSeconds;
    usageMap['total'] = (usageMap['total'] || 0) + durationSeconds;

    await browser.storage.local.set({ [key]: usageMap });
    return usageMap;
  });
}

// ---- Overrides ----

/** Get active overrides (domain -> timestamp of override) */
export async function getActiveOverrides(): Promise<Record<string, number>> {
  const result = await browser.storage.local.get(STORAGE_KEYS.LIMIT_OVERRIDES);
  return (result[STORAGE_KEYS.LIMIT_OVERRIDES] as Record<string, number>) || {};
}

/** Grant a 5-minute override for a domain (and its registrable root) */
export async function grantLimitOverride(domain: string): Promise<void> {
  await enqueueStorage(async () => {
    const result = await browser.storage.local.get(STORAGE_KEYS.LIMIT_OVERRIDES);
    const overrides: Record<string, number> = (result[STORAGE_KEYS.LIMIT_OVERRIDES] as Record<string, number>) || {};
    const now = Date.now();
    for (const variant of getDomainVariants(domain)) {
      overrides[variant] = now;
    }
    await browser.storage.local.set({ [STORAGE_KEYS.LIMIT_OVERRIDES]: overrides });
  });
}

// ---- Schedule Rules ----

/** Get all local schedule rules */
export async function getScheduleRules(): Promise<ScheduleRule[]> {
  const result = await browser.storage.local.get(STORAGE_KEYS.SCHEDULE_RULES);
  return (result[STORAGE_KEYS.SCHEDULE_RULES] as ScheduleRule[]) || [];
}

/** Save all local schedule rules */
export async function saveScheduleRules(rules: ScheduleRule[]): Promise<void> {
  await enqueueStorage(async () => {
    await browser.storage.local.set({ [STORAGE_KEYS.SCHEDULE_RULES]: rules });
  });
}

// ---- Tracking paused ----

/** Whether the user manually paused tracking */
export async function getTrackingPaused(): Promise<boolean> {
  const result = await browser.storage.local.get(STORAGE_KEYS.TRACKING_PAUSED);
  return Boolean(result[STORAGE_KEYS.TRACKING_PAUSED]);
}

/** Persist the paused flag */
export async function setTrackingPaused(paused: boolean): Promise<void> {
  await enqueueStorage(async () => {
    if (paused) {
      await browser.storage.local.set({ [STORAGE_KEYS.TRACKING_PAUSED]: true });
    } else {
      await browser.storage.local.remove(STORAGE_KEYS.TRACKING_PAUSED);
    }
  });
}

// ---- Sync status ----

/** Last known sync health (used by popup/options status indicators) */
export async function getSyncStatus(): Promise<SyncStatus> {
  const result = await browser.storage.local.get(STORAGE_KEYS.SYNC_STATUS);
  return (result[STORAGE_KEYS.SYNC_STATUS] as SyncStatus) || { state: 'disconnected' };
}

/** Persist sync health */
export async function setSyncStatus(status: SyncStatus): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEYS.SYNC_STATUS]: status });
}
