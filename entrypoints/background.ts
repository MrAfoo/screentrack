// ============================================================
// Background service worker — core tracking engine
//
// Listens to tab/window/idle events, maintains an active session,
// and flushes completed sessions to chrome.storage.local.
//
// MV3 note: the service worker can be terminated at any time, so the
// in-flight session is persisted in chrome.storage.session and restored
// on startup. All state mutations run through a serialized queue.
//
// In "incognito: split" mode, Chromium runs a separate instance
// of this worker for incognito windows. Both write to the same
// chrome.storage.local, but sessions are tagged with isIncognito.
// ============================================================

import { browser } from 'wxt/browser';
import {
  type ActiveSession,
  type ActiveFocusSession,
  type TrackingSession,
  type TrackingStateResponse,
  ALARM_NAMES,
  FOCUS_STATE_CHANGED,
  STORAGE_KEYS,
} from '@/utils/types';
import { detectBrowser } from '@/utils/browser-detect';
import { getLocalDateString } from '@/utils/date';
import { getDomainFromUrl, finalizeSession, createActiveSession } from '@/utils/tracker';
import {
  saveSession,
  saveSessions,
  getSettings,
  migrateLocalDates,
  getActiveFocusSession,
  getDomainOverrides,
  saveFocusSession,
  setActiveFocusSession,
  getDailyGoals,
  getDailyUsageMap,
  incrementDailyUsage,
  getActiveOverrides,
  grantLimitOverride,
  getPersistedActiveSession,
  setPersistedActiveSession,
  getTrackingPaused,
  setTrackingPaused,
  getScheduleRules,
  getSyncStatus,
} from '@/utils/storage';
import { runAllSyncTasks, fetchDomainOverrides, fetchDailyGoals, authorizedFetch } from '@/utils/sync';
import { getCategory } from '@/utils/categories';
import { domainMatchesTarget, getDomainVariants } from '@/utils/domain';
import { isRuleActiveAt, doesRuleBlock } from '@/utils/schedule';

export default defineBackground(() => {
  // ---- State ----
  let activeSession: ActiveSession | null = null;
  let isUserIdle = false;
  let isPaused = false;
  const browserName = detectBrowser();

  console.log(`[ScreenTrack] Background worker started (browser: ${browserName})`);

  // Idle detection threshold: 60 seconds
  browser.idle.setDetectionInterval(60);

  // ---- Serialized state queue ----
  // Prevents tab switches, alarm chunking, and heartbeats from interleaving
  // their read-modify-write operations on activeSession.
  let stateQueue: Promise<unknown> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = stateQueue.then(task, task);
    stateQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function persistActiveSession(): Promise<void> {
    try {
      await setPersistedActiveSession(activeSession);
    } catch (err) {
      console.warn('[ScreenTrack] Failed to persist active session:', err);
    }
  }

  function buildBlockedUrl(params: Record<string, string>): string {
    const query = new URLSearchParams(params).toString();
    return `${browser.runtime.getURL('/blocked.html' as any)}?${query}`;
  }

  // ---- Initialization ----

  async function ensureAlarms(): Promise<void> {
    const syncAlarm = await browser.alarms.get(ALARM_NAMES.SYNC);
    if (!syncAlarm) {
      await browser.alarms.create(ALARM_NAMES.SYNC, { periodInMinutes: 1 });
    }
    const weeklyAlarm = await browser.alarms.get(ALARM_NAMES.WEEKLY_SUMMARY);
    if (!weeklyAlarm) {
      await browser.alarms.create(ALARM_NAMES.WEEKLY_SUMMARY, { periodInMinutes: 7 * 24 * 60 });
    }
  }

  async function initialize(): Promise<void> {
    const [persistedSession, paused] = await Promise.all([
      getPersistedActiveSession(),
      getTrackingPaused(),
    ]);

    isPaused = paused;
    activeSession = persistedSession;

    // Recover the real idle state (in-memory flags do not survive SW restarts)
    try {
      const idleState = await browser.idle.queryState(60);
      isUserIdle = idleState !== 'active';
    } catch (err) {
      console.warn('[ScreenTrack] Could not query idle state:', err);
      isUserIdle = false;
    }

    await ensureAlarms();

    // If the worker restarted while the user was idle/paused, close out any
    // restored session immediately so its time is saved and tracking stops.
    if (activeSession && (isPaused || isUserIdle)) {
      await endCurrentSessionInternal({ triggerSync: true });
    }

    // ---- Startup maintenance ----
    migrateLocalDates().catch(console.error);
    fetchDomainOverrides().catch(console.error);
    fetchDailyGoals().catch(console.error);

    await updateBadge();
  }

  const ready = initialize().catch((err) => {
    console.error('[ScreenTrack] Initialization failed:', err);
  });

  // ---- Badge ----

  async function updateBadge(): Promise<void> {
    try {
      // Chrome MV3 exposes browser.action; Firefox MV2 uses browserAction.
      const actionApi: any = (browser as any).action ?? (browser as any).browserAction;
      if (!actionApi?.setBadgeText) return;

      const focusSession = await getActiveFocusSession();
      if (focusSession && Date.now() <= focusSession.endsAt) {
        await actionApi.setBadgeBackgroundColor({ color: '#6366f1' });
        await actionApi.setBadgeText({ text: 'FOC' });
        return;
      }

      if (isPaused) {
        await actionApi.setBadgeBackgroundColor({ color: '#ef4444' });
        await actionApi.setBadgeText({ text: 'OFF' });
        return;
      }

      const usage = await getDailyUsageMap(getLocalDateString());
      const total = usage['total'] || 0;
      let text = '';
      if (total > 0) {
        const mins = Math.floor(total / 60);
        if (mins < 1) text = '<1m';
        else if (mins < 60) text = `${mins}m`;
        else text = `${(total / 3600).toFixed(1)}h`;
      }

      await actionApi.setBadgeBackgroundColor({ color: '#64748b' });
      await actionApi.setBadgeText({ text });
    } catch (err) {
      console.warn('[ScreenTrack] Could not update badge:', err);
    }
  }

  // ---- Blocking rules ----

  /**
   * Check if a URL should be blocked by an active focus session, a schedule
   * rule, or daily limits. If blocked, redirects the tab and returns true.
   */
  async function checkAndBlock(tabId: number, url?: string): Promise<boolean> {
    if (!url || url.startsWith('chrome-extension://')) return false;
    const domain = getDomainFromUrl(url);
    if (!domain) return false;

    const overrides = await getDomainOverrides();
    const category = getCategory(domain, overrides);

    // 1. Focus Session
    const focusSession = await getActiveFocusSession();
    if (focusSession && Date.now() <= focusSession.endsAt) {
      const blockedByDomain = focusSession.blockedDomains.some((target) =>
        domainMatchesTarget(domain, target),
      );
      if (focusSession.blockedCategories.includes(category) || blockedByDomain) {
        console.log(`[ScreenTrack] Blocking ${domain} (Category: ${category}) [Focus Session]`);
        await browser.tabs.update(tabId, {
          url: buildBlockedUrl({ reason: 'focus', endsAt: String(focusSession.endsAt) }),
        });
        return true;
      }
    }

    // 2. Schedule rules
    const now = new Date();
    const rules = await getScheduleRules();
    for (const rule of rules) {
      if (isRuleActiveAt(rule, now) && doesRuleBlock(rule, domain, category)) {
        console.log(`[ScreenTrack] Blocking ${domain} (Category: ${category}) [Schedule]`);
        await browser.tabs.update(tabId, { url: buildBlockedUrl({ reason: 'schedule' }) });
        return true;
      }
    }

    // 3. Daily Limits (backend goals + locally created goals)
    const dailyGoals = await getDailyGoals();
    if (dailyGoals.length > 0) {
      const todayStr = getLocalDateString();
      const dailyUsage = await getDailyUsageMap(todayStr);

      for (const goal of dailyGoals) {
        let isOverLimit = false;

        if (goal.domain) {
          if (domainMatchesTarget(domain, goal.domain)) {
            // Usage is accumulated for both the exact hostname and its
            // registrable root, so root-domain goals cover all subdomains.
            const usedSecs = dailyUsage[goal.domain] || dailyUsage[domain] || 0;
            if (usedSecs >= goal.maxMinutesDay * 60) {
              isOverLimit = true;
            }
          }
        } else if (goal.category && goal.category === category) {
          const usedSecs = dailyUsage[category] || 0;
          if (usedSecs >= goal.maxMinutesDay * 60) {
            isOverLimit = true;
          }
        }

        if (isOverLimit) {
          const activeOverrides = await getActiveOverrides();
          const nowTs = Date.now();
          const hasOverride = getDomainVariants(domain).some((variant) => {
            const grantedAt = activeOverrides[variant];
            return grantedAt && nowTs - grantedAt < 5 * 60 * 1000;
          });
          if (hasOverride) {
            console.log(`[ScreenTrack] Override active for ${domain} (Limits bypassed)`);
            isOverLimit = false;
          }
        }

        if (isOverLimit) {
          console.log(`[ScreenTrack] Blocking ${domain} (Daily Limit Reached: ${goal.maxMinutesDay} mins)`);
          await browser.tabs.update(tabId, {
            url: buildBlockedUrl({
              reason: 'limit',
              domain,
              limit: String(goal.maxMinutesDay),
              url,
            }),
          });
          return true;
        }
      }
    }

    return false;
  }

  // ---- Tab Events ----

  // Tab activated (user switched to a different tab)
  browser.tabs.onActivated.addListener(async (activeInfo) => {
    await ready;
    if (isUserIdle || isPaused) return;

    await enqueue(async () => {
      try {
        const tab = await browser.tabs.get(activeInfo.tabId);
        const isBlocked = await checkAndBlock(activeInfo.tabId, tab.url);
        if (!isBlocked) {
          await handleTabChangeInternal(tab);
        } else {
          await endCurrentSessionInternal();
        }
      } catch (err) {
        // Tab may have been closed between event and get
        console.warn('[ScreenTrack] Could not get activated tab:', err);
      }
    });
  });

  // Track recent URL handling to de-dupe the url-change + status-complete pair
  const lastHandledUrl = new Map<number, { url: string; at: number }>();

  // Tab updated (URL changed, including SPA History API navigations)
  browser.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    await ready;
    if (isUserIdle || isPaused || !tab.active) return;

    // React to real URL changes (covers pushState/replaceState and full
    // navigations) as well as completed loads.
    if (changeInfo.url === undefined && changeInfo.status !== 'complete') return;

    const url = changeInfo.url ?? tab.url;
    if (!url) return;

    const now = Date.now();
    const previous = lastHandledUrl.get(tabId);
    if (previous && previous.url === url && now - previous.at < 1500) return;
    lastHandledUrl.set(tabId, { url, at: now });

    await enqueue(async () => {
      const isBlocked = await checkAndBlock(tabId, url);
      if (!isBlocked) {
        await handleTabChangeInternal({ ...tab, url });
      } else {
        await endCurrentSessionInternal();
      }
    });
  });

  // Tab closed — if it was the tracked tab, stop and pick the new active tab
  browser.tabs.onRemoved.addListener(async (tabId) => {
    lastHandledUrl.delete(tabId);
    await ready;
    await enqueue(async () => {
      if (activeSession?.tabId !== tabId) return;
      await endCurrentSessionInternal();
      if (!isUserIdle && !isPaused) {
        await trackCurrentTabInternal();
      }
    });
  });

  // ---- Window Events ----

  // Window focus changed
  browser.windows.onFocusChanged.addListener(async (windowId) => {
    await ready;
    if (isUserIdle || isPaused) return;

    await enqueue(async () => {
      // WINDOW_ID_NONE means the browser lost focus entirely (user switched to another app)
      if (windowId === browser.windows.WINDOW_ID_NONE) {
        await endCurrentSessionInternal();
        return;
      }

      // A window gained focus — track whatever tab is active in it
      await trackCurrentTabInternal();
    });
  });

  // ---- Idle Detection ----

  browser.idle.onStateChanged.addListener(async (newState) => {
    await ready;
    await enqueue(async () => {
      console.log(`[ScreenTrack] Idle state changed: ${newState}`);
      isUserIdle = newState !== 'active';

      if (isUserIdle) {
        // idle or locked — stop tracking
        await endCurrentSessionInternal();
      } else if (!isPaused) {
        // User came back — start tracking the current active tab
        await trackCurrentTabInternal();
      }
    });
  });

  // ---- Messaging ----

  async function handleHeartbeat(
    message: { duration?: number },
    sender: { tab?: { id?: number } },
  ): Promise<void> {
    await ready;
    const senderTabId = sender?.tab?.id;
    await enqueue(async () => {
      if (!activeSession || isPaused || isUserIdle) return;
      // Attribute the heartbeat only to the currently tracked tab
      if (
        activeSession.tabId !== undefined &&
        senderTabId !== undefined &&
        activeSession.tabId !== senderTabId
      ) {
        return;
      }

      const seconds = Number(message.duration);
      if (!Number.isFinite(seconds) || seconds <= 0) return;

      activeSession.activeSeconds += seconds;
      await persistActiveSession();
    });
  }

  async function getTrackingState(): Promise<TrackingStateResponse> {
    await ready;
    return {
      activeSession: activeSession ? { ...activeSession } : null,
      isPaused,
      isUserIdle,
      syncStatus: await getSyncStatus(),
    };
  }

  async function setPaused(paused: boolean): Promise<void> {
    await ready;
    await enqueue(async () => {
      isPaused = paused;
      await setTrackingPaused(paused);

      if (paused) {
        await endCurrentSessionInternal();
      } else if (!isUserIdle) {
        await trackCurrentTabInternal();
      }
      await updateBadge();
    });
  }

  // ---- Focus Mode control (also used by the web dashboard bridge) ----

  /** Tell extension pages (popup/options) that the active Focus Mode state changed. */
  function broadcastFocusState(active: ActiveFocusSession | null): void {
    try {
      const result = browser.runtime.sendMessage({ type: FOCUS_STATE_CHANGED, active });
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // No extension page is listening; storage.onChanged still covers them.
        });
      }
    } catch {
      // Ignore broadcast failures.
    }
  }

  /** Current active focus session, finalizing it first if its timer already elapsed. */
  async function getActiveFocusState(): Promise<ActiveFocusSession | null> {
    await ready;
    const session = await getActiveFocusSession();
    if (!session) return null;
    if (session.endsAt <= Date.now()) {
      await enqueue(() => handleFocusEndAlarm());
      return null;
    }
    return session;
  }

  /** Start (or replace) a focus session with the given duration and blocked targets. */
  async function startFocusSession(message: {
    durationMinutes?: unknown;
    blockedCategories?: unknown;
    blockedDomains?: unknown;
  }): Promise<ActiveFocusSession> {
    await ready;
    const durationMinutes = Math.round(Number(message.durationMinutes));
    if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 180) {
      throw new Error('Duration must be between 5 and 180 minutes');
    }
    const blockedCategories = Array.isArray(message.blockedCategories)
      ? message.blockedCategories.filter((c): c is string => typeof c === 'string')
      : ['Social', 'Entertainment'];
    const blockedDomains = Array.isArray(message.blockedDomains)
      ? message.blockedDomains.filter((d): d is string => typeof d === 'string')
      : [];

    const endsAt = Date.now() + durationMinutes * 60 * 1000;
    const session: ActiveFocusSession = {
      endsAt,
      blockedCategories,
      blockedDomains,
      durationMinutes,
    };

    return enqueue(async () => {
      await browser.alarms.clear(ALARM_NAMES.FOCUS_END);
      await setActiveFocusSession(session);
      await browser.alarms.create(ALARM_NAMES.FOCUS_END, { when: endsAt });
      await updateBadge();
      broadcastFocusState(session);
      return session;
    });
  }

  /** End the active focus session early and record it as partially completed. */
  async function endFocusSessionEarly(): Promise<void> {
    await ready;
    await enqueue(async () => {
      const session = await getActiveFocusSession();
      // Clear the active state first so cancellation always succeeds, even if
      // persisting the partial record below fails.
      await browser.alarms.clear(ALARM_NAMES.FOCUS_END);
      await setActiveFocusSession(null);
      await updateBadge();
      broadcastFocusState(null);

      if (!session) return;

      try {
        const endedAt = Date.now();
        const startedAt = session.endsAt - session.durationMinutes * 60 * 1000;
        await saveFocusSession({
          id: crypto.randomUUID(),
          startedAt,
          endedAt,
          plannedDurationMinutes: session.durationMinutes,
          completedFully: false,
          synced: false,
        });
      } catch (err) {
        console.warn('[ScreenTrack] Could not save partial focus session:', err);
      }

      runAllSyncTasks().catch((err) => console.error('[ScreenTrack] Focus sync failed:', err));
    });
  }

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === 'ACTIVITY_HEARTBEAT') {
      handleHeartbeat(message, sender).catch((err) =>
        console.warn('[ScreenTrack] Heartbeat failed:', err),
      );
      return;
    }

    if (message?.type === 'GET_STATE') {
      getTrackingState().then(
        (state) => sendResponse(state),
        (err) => sendResponse({ error: err?.message }),
      );
      return true;
    }

    if (message?.type === 'SET_TRACKING_PAUSED') {
      setPaused(Boolean(message.paused)).then(
        () => sendResponse({ success: true }),
        (err) => sendResponse({ success: false, error: err?.message }),
      );
      return true;
    }

    if (message?.type === 'IMPORT_HISTORY') {
      handleHistoryImport().then(
        () => sendResponse({ success: true }),
        (err) => sendResponse({ success: false, error: err.message }),
      );
      return true;
    }

    if (message?.type === 'GRANT_OVERRIDE') {
      handleGrantOverride(message.domain).then(
        () => sendResponse({ success: true }),
        (err) => sendResponse({ success: false, error: err.message }),
      );
      return true;
    }

    if (message?.type === 'GET_FOCUS_STATE') {
      getActiveFocusState().then(
        (active) => sendResponse({ success: true, active }),
        (err) => sendResponse({ success: false, active: null, error: err?.message }),
      );
      return true;
    }

    if (message?.type === 'START_FOCUS_SESSION') {
      startFocusSession(message).then(
        (active) => sendResponse({ success: true, active }),
        (err) => sendResponse({ success: false, error: err?.message }),
      );
      return true;
    }

    if (message?.type === 'END_FOCUS_SESSION') {
      endFocusSessionEarly().then(
        () => sendResponse({ success: true, active: null }),
        (err) => sendResponse({ success: false, error: err?.message }),
      );
      return true;
    }
  });

  async function handleGrantOverride(domain: string) {
    if (!domain) throw new Error('Missing domain');

    const settings = await getSettings();
    if (settings.strictMode) {
      throw new Error('Overrides are disabled in strict mode');
    }

    await grantLimitOverride(domain);

    // Try to sync it to the backend immediately
    try {
      if (settings.apiUrl && (settings.authToken || settings.refreshToken)) {
        const result = await authorizedFetch(settings, '/api/limits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain }),
        });
        if (!result.ok) {
          console.warn('[ScreenTrack] Failed to sync override to backend:', result.error);
        }
      }
    } catch (err) {
      console.warn('[ScreenTrack] Failed to sync override to backend:', err);
    }
  }

  async function handleHistoryImport() {
    const importedFlag = await browser.storage.local.get(STORAGE_KEYS.HISTORY_IMPORTED);
    if (importedFlag[STORAGE_KEYS.HISTORY_IMPORTED]) {
      throw new Error('History already imported');
    }

    const hasPermission = await browser.permissions.contains({ permissions: ['history'] });
    if (!hasPermission) {
      throw new Error(
        'History permission not granted. Open ScreenTrack Settings → Data and click "Import browser history".',
      );
    }

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const historyItems = await browser.history.search({
      text: '',
      startTime: sevenDaysAgo,
      maxResults: 5000,
    });

    const allVisits = await Promise.all(
      historyItems.map(async (item) => {
        if (!item.url) return [];
        const visits = await browser.history.getVisits({ url: item.url });
        const domain = getDomainFromUrl(item.url);
        if (!domain) return [];

        return visits
          .filter((v) => v.visitTime && v.visitTime >= sevenDaysAgo)
          .map((v) => ({
            domain,
            visitTime: v.visitTime!,
          }));
      }),
    );

    const flatVisits = allVisits.flat().sort((a, b) => a.visitTime - b.visitTime);

    const importedSessions: TrackingSession[] = [];
    const MAX_DURATION_MS = 10 * 60 * 1000;
    const DEFAULT_LAST_MS = 2 * 60 * 1000;

    for (let i = 0; i < flatVisits.length; i++) {
      const current = flatVisits[i];
      const next = flatVisits[i + 1];

      let durationMs: number;
      if (next) {
        durationMs = next.visitTime - current.visitTime;
        if (durationMs > MAX_DURATION_MS) {
          durationMs = MAX_DURATION_MS;
        }
      } else {
        durationMs = DEFAULT_LAST_MS;
      }

      const durationSeconds = Math.round(durationMs / 1000);

      importedSessions.push({
        id: crypto.randomUUID(),
        domain: current.domain,
        startTime: current.visitTime,
        endTime: current.visitTime + durationMs,
        duration: durationSeconds,
        activeSeconds: durationSeconds,
        isIncognito: false,
        sourceName: browserName,
        synced: false,
        date: getLocalDateString(current.visitTime),
        isImported: true,
      });
    }

    // Single queued bulk write instead of thousands of individual writes
    await saveSessions(importedSessions);

    // Attempt sync immediately in background
    runAllSyncTasks().catch(console.error);

    await browser.storage.local.set({ [STORAGE_KEYS.HISTORY_IMPORTED]: true });
  }

  // ---- Sync Alarm & Notifications ----

  // Handle clicking notifications
  browser.notifications.onClicked.addListener(async () => {
    try {
      const settings = await getSettings();
      if (settings.apiUrl) {
        // The site root handles both states: it shows the landing page for
        // signed-out visitors and forwards signed-in users to the dashboard.
        const base = settings.apiUrl.replace(/\/+$/, '').replace(/\/dashboard$/, '');
        await browser.tabs.create({ url: base });
      } else {
        await browser.runtime.openOptionsPage();
      }
    } catch (err) {
      console.warn('[ScreenTrack] Could not open dashboard:', err);
    }
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    await ready;

    if (alarm.name === ALARM_NAMES.SYNC) {
      await enqueue(async () => {
        if (activeSession && !isUserIdle && !isPaused) {
          // Chunk the active session so it gets saved and synced without dropping tracking
          const currentDomain = activeSession.domain;
          const currentIncognito = activeSession.isIncognito;
          const currentTabId = activeSession.tabId;
          await endCurrentSessionInternal({ triggerSync: false });
          activeSession = createActiveSession(currentDomain, currentIncognito, currentTabId);
          await persistActiveSession();

          // After chunking, check if they exceeded a daily limit during this minute
          const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
          if (tab && tab.id) {
            const isBlocked = await checkAndBlock(tab.id, tab.url);
            if (isBlocked) {
              await endCurrentSessionInternal({ triggerSync: false });
            }
          }

          await runAllSyncTasks();
        } else {
          await runAllSyncTasks();
        }
      });
      await updateBadge();
    } else if (alarm.name === ALARM_NAMES.FOCUS_END) {
      await enqueue(() => handleFocusEndAlarm());
      await updateBadge();
    } else if (alarm.name === ALARM_NAMES.WEEKLY_SUMMARY) {
      const settings = await getSettings();
      if (settings.weeklySummary) {
        browser.notifications.create({
          type: 'basic',
          iconUrl: browser.runtime.getURL('/icon/icon-128.png'),
          title: 'ScreenTrack',
          message: 'Your week in review is ready. Open ScreenTrack to see your stats.',
          priority: 1,
        });
      }
    }
  });

  // Update badge when focus mode starts/ends from the popup, and keep paused
  // state in sync across split regular/incognito workers. Use the global
  // storage.onChanged event with areaName so it works in every Chromium build.
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes[STORAGE_KEYS.ACTIVE_FOCUS_SESSION]) {
      updateBadge().catch(console.error);
    }

    if (changes[STORAGE_KEYS.TRACKING_PAUSED]) {
      const pausedNow = Boolean(changes[STORAGE_KEYS.TRACKING_PAUSED].newValue);
      if (pausedNow !== isPaused) {
        ready
          .then(() =>
            enqueue(async () => {
              if (pausedNow === isPaused) return;
              isPaused = pausedNow;
              if (pausedNow) {
                await endCurrentSessionInternal();
              } else if (!isUserIdle) {
                await trackCurrentTabInternal();
              }
              await updateBadge();
            }),
          )
          .catch(console.error);
      }
    }
  });

  // First-run onboarding
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') {
      browser.tabs
        .create({ url: browser.runtime.getURL('/welcome.html' as any) })
        .catch(console.error);
    }
  });

  /** Check usage thresholds and trigger 80% / 100% notifications */
  async function checkAndSendGoalNotifications(): Promise<void> {
    try {
      const settings = await getSettings();
      if (!settings.notify80Percent && !settings.notify100Percent) return;

      const dailyGoals = await getDailyGoals();
      if (dailyGoals.length === 0) return;

      const todayStr = getLocalDateString();
      const dailyUsage = await getDailyUsageMap(todayStr);
      const iconUrl = browser.runtime.getURL('/icon/icon-128.png');

      for (const goal of dailyGoals) {
        const targetName = goal.domain || goal.category || 'Target';
        let usedSecs = 0;

        if (goal.domain) {
          usedSecs = dailyUsage[goal.domain] || 0;
        } else if (goal.category) {
          usedSecs = dailyUsage[goal.category] || 0;
        }

        const limitSecs = goal.maxMinutesDay * 60;
        if (limitSecs <= 0) continue;

        const ratio = usedSecs / limitSecs;

        // Check 100% threshold
        if (ratio >= 1.0 && settings.notify100Percent) {
          const key100 = `screentrack_notif_sent_${todayStr}_${goal.id}_100`;
          const existing = await browser.storage.local.get(key100);
          if (!existing[key100]) {
            await browser.storage.local.set({ [key100]: true });
            browser.notifications.create({
              type: 'basic',
              iconUrl,
              title: 'ScreenTrack',
              message: `You've reached your daily ${targetName} limit (${goal.maxMinutesDay} min)`,
              priority: 1,
            });
          }
        }
        // Check 80% threshold
        else if (ratio >= 0.8 && ratio < 1.0 && settings.notify80Percent) {
          const key80 = `screentrack_notif_sent_${todayStr}_${goal.id}_80`;
          const existing = await browser.storage.local.get(key80);
          if (!existing[key80]) {
            await browser.storage.local.set({ [key80]: true });
            browser.notifications.create({
              type: 'basic',
              iconUrl,
              title: 'ScreenTrack',
              message: `Heads up: you've used 80% of your daily ${targetName} limit`,
              priority: 1,
            });
          }
        }
      }
    } catch (err) {
      console.warn('[ScreenTrack] Error checking goal notifications:', err);
    }
  }

  /** Handle the alarm triggered when a focus session ends */
  async function handleFocusEndAlarm() {
    const focusSession = await getActiveFocusSession();
    if (!focusSession) return;

    // Clear the active state first so an expired session never keeps blocking.
    await setActiveFocusSession(null);
    broadcastFocusState(null);

    const endedAt = Date.now();
    const startedAt = focusSession.endsAt - focusSession.durationMinutes * 60 * 1000;

    try {
      await saveFocusSession({
        id: crypto.randomUUID(),
        startedAt,
        endedAt,
        plannedDurationMinutes: focusSession.durationMinutes,
        completedFully: true,
        synced: false,
      });
    } catch (err) {
      console.warn('[ScreenTrack] Could not save completed focus session:', err);
    }

    // Send a notification (include a break reminder)
    browser.notifications.create({
      type: 'basic',
      iconUrl: browser.runtime.getURL('/icon/icon-128.png'),
      title: 'Focus Session Complete!',
      message: `Great job! You stayed focused for ${focusSession.durationMinutes} minutes. Take a 5-minute break.`,
    });

    console.log('[ScreenTrack] Focus session completed fully.');

    // Sync the completed focus session right away
    await runAllSyncTasks().catch((err) => console.error('[ScreenTrack] Focus sync failed:', err));
    await updateBadge();
  }

  // ---- Core Logic ----

  /**
   * Query the currently active tab and start tracking it.
   */
  async function trackCurrentTabInternal(): Promise<void> {
    try {
      const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab) {
        await handleTabChangeInternal(tab);
      }
    } catch (err) {
      console.warn('[ScreenTrack] Could not query active tab:', err);
    }
  }

  /**
   * Handle a tab change: end the previous session and start a new one.
   */
  async function handleTabChangeInternal(tab: {
    url?: string;
    incognito?: boolean;
    id?: number;
  }): Promise<void> {
    if (isPaused || isUserIdle) return;

    const domain = getDomainFromUrl(tab.url);

    // Check incognito handling
    const isIncognito = tab.incognito ?? false;
    if (isIncognito) {
      const settings = await getSettings();
      if (!settings.trackIncognito) {
        // User hasn't opted in to incognito tracking — end session and skip
        await endCurrentSessionInternal();
        return;
      }
    }

    // If we're already tracking this exact domain+incognito combo, keep the
    // session going (just re-point it at the newly focused tab).
    if (
      activeSession &&
      activeSession.domain === domain &&
      activeSession.isIncognito === isIncognito
    ) {
      if (tab.id !== undefined && activeSession.tabId !== tab.id) {
        activeSession.tabId = tab.id;
        await persistActiveSession();
      }
      return;
    }

    // End previous session (if any) before starting a new one
    await endCurrentSessionInternal();

    // Start new session if the tab has a trackable domain
    if (domain) {
      activeSession = createActiveSession(domain, isIncognito, tab.id);
      await persistActiveSession();
      console.log(
        `[ScreenTrack] Started tracking: ${domain}${isIncognito ? ' (incognito)' : ''}`,
      );
    }
  }

  /**
   * End the current active session, finalize it, and save to storage.
   */
  async function endCurrentSessionInternal(options: { triggerSync?: boolean } = {}): Promise<void> {
    const { triggerSync = true } = options;

    if (!activeSession) return;

    const session = finalizeSession(activeSession, browserName);
    activeSession = null;
    await persistActiveSession();

    if (session) {
      await saveSession(session);

      // Update cumulative daily usage for fast limit blocking
      const overrides = await getDomainOverrides();
      const category = getCategory(session.domain, overrides);
      await incrementDailyUsage(session.date, session.domain, category, session.duration);
      await checkAndSendGoalNotifications();

      console.log(`[ScreenTrack] Saved session: ${session.domain} (${session.duration}s)`);

      // Attempt to sync immediately after saving
      if (triggerSync) {
        runAllSyncTasks().catch((err) => console.error('[ScreenTrack] Auto-sync failed:', err));
      }
    }

    await updateBadge();
  }

  // Queued public entrypoints (all callers go through the state queue)
  function trackCurrentTab(): Promise<void> {
    return enqueue(() => trackCurrentTabInternal());
  }

  // ---- Startup ----
  // Once state is restored, start tracking the active tab if nothing is in flight
  ready.then(async () => {
    if (!activeSession && !isUserIdle && !isPaused) {
      await trackCurrentTab();
    }
  });
});
