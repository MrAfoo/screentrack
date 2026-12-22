import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { browser } from 'wxt/browser';
import { getTodaySessions, getSettings } from '@/utils/storage';
import {
  type TrackingSession,
  type DomainUsage,
  type TrackingStateResponse,
  type Settings,
} from '@/utils/types';
import { DomainRow } from '@/components/DomainRow';
import { IncognitoBanner } from '@/components/IncognitoBanner';
import { TimeDisplay } from '@/components/TimeDisplay';
import { FocusPanel } from '@/components/FocusPanel';

/**
 * Aggregate raw sessions into per-domain usage summaries.
 * Combines sessions by (domain + isIncognito) key.
 */
function aggregateSessions(sessions: TrackingSession[]): DomainUsage[] {
  const map = new Map<string, DomainUsage>();

  for (const session of sessions) {
    // Use domain + incognito flag as the grouping key
    const key = `${session.domain}|${session.isIncognito}`;
    const existing = map.get(key);

    if (existing) {
      existing.totalSeconds += session.duration;
      existing.sessionCount += 1;
    } else {
      map.set(key, {
        domain: session.domain,
        totalSeconds: session.duration,
        isIncognito: session.isIncognito,
        sessionCount: 1,
      });
    }
  }

  // Sort by total time descending
  return Array.from(map.values()).sort((a, b) => b.totalSeconds - a.totalSeconds);
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function isSyncConfigured(settings: Settings | null): boolean {
  return Boolean(settings?.syncEnabled && settings?.apiUrl && (settings?.authToken || settings?.refreshToken));
}

export default function App() {
  const [domains, setDomains] = useState<DomainUsage[]>([]);
  const [loading, setLoading] = useState(true);
  const [showIncognito, setShowIncognito] = useState(true);
  const [tracking, setTracking] = useState<TrackingStateResponse | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Load sessions on mount and auto-refresh every 5 seconds
  useEffect(() => {
    async function load() {
      const sessions = await getTodaySessions();
      setDomains(aggregateSessions(sessions));
      setLoading(false);
    }

    load();
    const interval = setInterval(load, 5000);
    return () => clearInterval(interval);
  }, []);

  // Poll live tracking state + settings + sync status
  useEffect(() => {
    let cancelled = false;

    async function refreshState() {
      try {
        const [state, loadedSettings] = await Promise.all([
          browser.runtime.sendMessage({ type: 'GET_STATE' }) as Promise<TrackingStateResponse>,
          getSettings(),
        ]);
        if (cancelled) return;
        if (state && !(state as any).error) setTracking(state);
        setSettings(loadedSettings);
      } catch (err) {
        console.warn('[ScreenTrack] Popup could not fetch state:', err);
      }
    }

    refreshState();
    const interval = setInterval(refreshState, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  // Local 1s tick for the live elapsed timer
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const refreshStateNow = useCallback(async () => {
    try {
      const state = (await browser.runtime.sendMessage({ type: 'GET_STATE' })) as TrackingStateResponse;
      if (state && !(state as any).error) setTracking(state);
    } catch {
      // ignore
    }
  }, []);

  const togglePause = async () => {
    if (!tracking) return;
    const nextPaused = !tracking.isPaused;
    setTracking({ ...tracking, isPaused: nextPaused });
    try {
      await browser.runtime.sendMessage({ type: 'SET_TRACKING_PAUSED', paused: nextPaused });
    } finally {
      refreshStateNow();
    }
  };

  const openHome = async () => {
    const base = settings?.apiUrl?.replace(/\/+$/, '');
    if (base) {
      const hasAccount = Boolean(settings?.authToken || settings?.refreshToken);
      const dashboardUrl = /\/dashboard$/.test(base) ? base : `${base}/dashboard`;
      // Signed-out users should land on the marketing homepage so they can
      // sign in, not on an empty dashboard.
      const target = hasAccount ? dashboardUrl : base.replace(/\/dashboard$/, '');
      await browser.tabs.create({ url: target });
    } else {
      await browser.runtime.openOptionsPage();
    }
  };

  // Filter domains based on incognito toggle
  const filteredDomains = useMemo(() => {
    if (showIncognito) return domains;
    return domains.filter((d) => !d.isIncognito);
  }, [domains, showIncognito]);

  // Total screen time
  const totalSeconds = useMemo(
    () => filteredDomains.reduce((sum, d) => sum + d.totalSeconds, 0),
    [filteredDomains],
  );

  // Max seconds for relative bar width
  const maxSeconds = useMemo(
    () => (filteredDomains.length > 0 ? filteredDomains[0].totalSeconds : 0),
    [filteredDomains],
  );

  // Whether any incognito sessions exist
  const hasIncognito = useMemo(
    () => domains.some((d) => d.isIncognito),
    [domains],
  );

  const isPaused = Boolean(tracking?.isPaused);
  const isIdle = Boolean(tracking?.isUserIdle);
  const activeSession = tracking?.activeSession ?? null;

  const liveStatus = isPaused
    ? { label: 'Tracking paused', dot: 'bg-amber-400', text: 'text-amber-300' }
    : isIdle
      ? { label: 'Idle', dot: 'bg-surface-500', text: 'text-surface-400' }
      : activeSession
        ? {
            label: `${activeSession.domain} · ${formatElapsed(now - activeSession.startTime)}`,
            dot: 'bg-green-400 animate-pulse',
            text: 'text-green-300',
          }
        : { label: 'Waiting for activity', dot: 'bg-surface-500', text: 'text-surface-400' };

  const syncStatus = tracking?.syncStatus;
  const syncLabel = !isSyncConfigured(settings)
    ? { label: 'Local only', dot: 'bg-surface-500' }
    : syncStatus?.state === 'auth_error'
      ? { label: 'Reconnect needed', dot: 'bg-red-400' }
      : syncStatus?.state === 'error'
        ? { label: 'Sync error', dot: 'bg-amber-400' }
        : syncStatus?.state === 'ok'
          ? { label: 'Synced', dot: 'bg-green-400' }
          : { label: 'Not synced yet', dot: 'bg-surface-500' };

  return (
    <div className="p-4 min-h-[400px] flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <img src="/icon/icon-48.png" alt="ScreenTrack Logo" className="w-7 h-7 drop-shadow-md" />
          <h1 className="text-sm font-bold text-surface-100 tracking-tight">ScreenTrack</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-medium text-surface-500 bg-surface-800/60 px-2 py-0.5 rounded-md">
            Today
          </span>
          <button
            onClick={togglePause}
            className={`p-1 rounded-md transition-colors cursor-pointer ${
              isPaused
                ? 'text-amber-300 hover:bg-surface-800'
                : 'text-surface-400 hover:text-white hover:bg-surface-800'
            }`}
            title={isPaused ? 'Resume tracking' : 'Pause tracking'}
            aria-label={isPaused ? 'Resume tracking' : 'Pause tracking'}
          >
            {isPaused ? (
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
              </svg>
            )}
          </button>
          <button
            onClick={() => browser.runtime.openOptionsPage()}
            className="p-1 hover:bg-surface-800 rounded-md text-surface-400 hover:text-white transition-colors cursor-pointer"
            title="Open Settings"
            aria-label="Open Settings"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Live tracking state */}
      <div className="flex items-center gap-2 mb-3 px-2 py-1.5 rounded-lg bg-surface-900/60 border border-surface-800/60">
        <span className={`w-1.5 h-1.5 rounded-full ${liveStatus.dot}`} />
        <span className={`text-[11px] font-medium truncate ${liveStatus.text}`}>
          {liveStatus.label}
        </span>
      </div>

      {/* Incognito banner */}
      <IncognitoBanner />

      {/* Dashboard + Focus Mode actions */}
      <div className="mt-3 mb-4 space-y-2">
        <button
          type="button"
          onClick={openHome}
          className="w-full flex items-center justify-between p-3 bg-accent-500/10 border border-accent-500/30 rounded-xl hover:bg-accent-500/20 transition-colors group cursor-pointer"
          title={
            settings?.authToken || settings?.refreshToken
              ? 'Open the ScreenTrack dashboard in a new tab'
              : 'Open the ScreenTrack homepage to sign in'
          }
        >
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent-400" />
            <span className="text-sm font-semibold text-white">Open Dashboard</span>
          </span>
          <svg className="w-4 h-4 text-accent-300 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H17.25C17.6642 6 18 6.33579 18 6.75V10.5M17.25 6.75L10.5 13.5M6 7.5H5.25C4.00736 7.5 3 8.50736 3 9.75V17.25C3 18.4926 4.00736 19.5 5.25 19.5H12.75C13.9926 19.5 15 18.4926 15 17.25V16.5" />
          </svg>
        </button>

        <FocusPanel />
      </div>

      {/* Total time hero */}
      <div className="mt-2 mb-4 py-3 rounded-xl bg-gradient-to-br from-surface-900 via-surface-800/80 to-surface-900
                      border border-surface-700/30">
        <TimeDisplay totalSeconds={totalSeconds} />
      </div>

      {/* Incognito filter toggle (only show if incognito data exists) */}
      {hasIncognito && (
        <div className="flex items-center justify-between mb-3 px-1">
          <span className="text-[11px] font-medium text-surface-400">Include private browsing</span>
          <button
            onClick={() => setShowIncognito(!showIncognito)}
            className={`relative w-8 h-[18px] rounded-full transition-colors duration-200 ${
              showIncognito ? 'bg-accent-500' : 'bg-surface-600'
            }`}
          >
            <span
              className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
                showIncognito ? 'left-[16px]' : 'left-[2px]'
              }`}
            />
          </button>
        </div>
      )}

      {/* Domain list */}
      <div className="flex-1 space-y-2">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-6 h-6 border-2 border-accent-400/30 border-t-accent-400 rounded-full animate-spin" />
          </div>
        ) : filteredDomains.length === 0 ? (
          <div className="text-center py-12 animate-fade-in">
            <div className="w-12 h-12 rounded-2xl bg-surface-800/60 flex items-center justify-center mx-auto mb-3">
              <svg className="w-6 h-6 text-surface-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5m.75-9l3-1.5M12 12l3-1.5M12 12l-3-1.5M12 12V9" />
              </svg>
            </div>
            <p className="text-xs text-surface-400 font-medium">No activity yet today</p>
            <p className="text-[11px] text-surface-500 mt-1">Browse a bit and check back!</p>
          </div>
        ) : (
          filteredDomains.map((d, i) => (
            <DomainRow
              key={`${d.domain}-${d.isIncognito}`}
              domain={d.domain}
              totalSeconds={d.totalSeconds}
              isIncognito={d.isIncognito}
              maxSeconds={maxSeconds}
              index={i}
            />
          ))
        )}
      </div>

      {/* Footer */}
      <div className="mt-3 pt-3 border-t border-surface-800/60 flex items-center justify-between">
        <span className="text-[10px] text-surface-500">
          {filteredDomains.length > 0
            ? `${filteredDomains.length} site${filteredDomains.length !== 1 ? 's' : ''} tracked`
            : 'No sites tracked'}
        </span>
        <span className="text-[10px] text-surface-500 flex items-center gap-1.5">
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${syncLabel.dot}`} />
          {syncLabel.label}
        </span>
      </div>
    </div>
  );
}
