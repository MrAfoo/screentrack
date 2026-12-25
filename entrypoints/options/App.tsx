import React, { useEffect, useState, useCallback, useRef } from 'react';
import { browser } from 'wxt/browser';
import {
  getSettings,
  updateSettings,
  clearAllSessions,
  getAllSessions,
  getDomainOverrides,
  getLocalDailyGoals,
  saveLocalDailyGoals,
  getSyncedDailyGoals,
  getScheduleRules,
  saveScheduleRules,
  getSyncStatus,
  setSyncStatus,
} from '@/utils/storage';
import { getLocalDateString } from '@/utils/date';
import {
  type Settings,
  type DailyGoal,
  type ScheduleRule,
  type SyncStatus,
  STORAGE_KEYS,
} from '@/utils/types';
import { ALL_CATEGORIES } from '@/utils/categories';
import { getCategory } from '@/utils/categories';
import { normalizeDomainInput } from '@/utils/domain';
import {
  DAY_LABELS,
  timeStringToMinutes,
  minutesToTimeString,
  isRuleActiveAt,
} from '@/utils/schedule';
import { formatDuration } from '@/utils/tracker';

/** Reusable toggle switch component */
function Toggle({
  enabled,
  onChange,
  id,
}: {
  enabled: boolean;
  onChange: (val: boolean) => void;
  id: string;
}) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={enabled}
      onClick={() => onChange(!enabled)}
      className={`relative w-10 h-[22px] shrink-0 rounded-full transition-colors duration-200 ${
        enabled ? 'bg-accent-500' : 'bg-surface-600'
      }`}
    >
      <span
        className={`absolute top-[3px] w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          enabled ? 'left-[22px]' : 'left-[3px]'
        }`}
      />
    </button>
  );
}

/** Reusable text input field */
function TextField({
  label,
  value,
  onChange,
  placeholder,
  id,
  readOnly = false,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange?: (val: string) => void;
  placeholder?: string;
  id: string;
  readOnly?: boolean;
  type?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-surface-300 mb-1.5">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={placeholder}
        readOnly={readOnly}
        className={`w-full px-3 py-2 rounded-lg text-sm bg-surface-800/80 border border-surface-700/50
                   text-surface-100 placeholder-surface-500 font-mono
                   focus:outline-none focus:ring-2 focus:ring-accent-500/40 focus:border-accent-500/40
                   transition-all duration-200 ${readOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
      />
    </div>
  );
}

/** Small section heading */
function SectionHeading({ title }: { title: string }) {
  return (
    <h2 className="text-sm font-semibold text-surface-200 uppercase tracking-wider mb-4 mt-8 first:mt-0">
      {title}
    </h2>
  );
}

interface LocalStats {
  days: { date: string; totalSeconds: number }[];
  topDomains: [string, number][];
  categories: [string, number][];
}

async function computeLocalStats(): Promise<LocalStats> {
  const [sessions, overrides] = await Promise.all([getAllSessions(), getDomainOverrides()]);

  const byDay = new Map<string, number>();
  const byDomain = new Map<string, number>();
  const byCategory = new Map<string, number>();

  const now = new Date();
  const dayKeys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = getLocalDateString(d);
    dayKeys.push(key);
    byDay.set(key, 0);
  }
  const daySet = new Set(dayKeys);

  for (const session of sessions) {
    if (!daySet.has(session.date)) continue;
    byDay.set(session.date, (byDay.get(session.date) || 0) + session.duration);
    byDomain.set(session.domain, (byDomain.get(session.domain) || 0) + session.duration);
    const cat = getCategory(session.domain, overrides);
    byCategory.set(cat, (byCategory.get(cat) || 0) + session.duration);
  }

  return {
    days: dayKeys.map((date) => ({ date, totalSeconds: byDay.get(date) || 0 })),
    topDomains: [...byDomain.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    categories: [...byCategory.entries()].sort((a, b) => b[1] - a[1]),
  };
}

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const settingsRef = useRef<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  const [clearing, setClearing] = useState(false);

  // Sync / auth
  const [authError, setAuthError] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ state: 'disconnected' });

  // Local goals
  const [localGoals, setLocalGoals] = useState<DailyGoal[]>([]);
  const [syncedGoals, setSyncedGoals] = useState<DailyGoal[]>([]);
  const [goalKind, setGoalKind] = useState<'domain' | 'category'>('domain');
  const [goalDomainInput, setGoalDomainInput] = useState('');
  const [goalCategory, setGoalCategory] = useState('Social');
  const [goalMinutes, setGoalMinutes] = useState('30');
  const [goalError, setGoalError] = useState('');

  // Schedule rules
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [ruleCats, setRuleCats] = useState<string[]>(['Social', 'Entertainment']);
  const [ruleDays, setRuleDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [ruleStart, setRuleStart] = useState('09:00');
  const [ruleEnd, setRuleEnd] = useState('17:00');
  const [ruleDomains, setRuleDomains] = useState('');
  const [ruleError, setRuleError] = useState('');

  // Data
  const [historyStatus, setHistoryStatus] = useState('');
  const [stats, setStats] = useState<LocalStats | null>(null);

  const refreshStats = useCallback(() => {
    computeLocalStats().then(setStats).catch(console.error);
  }, []);

  // Initial load
  useEffect(() => {
    Promise.all([
      getSettings(),
      getLocalDailyGoals(),
      getSyncedDailyGoals(),
      getScheduleRules(),
      getSyncStatus(),
    ]).then(([s, lg, sg, r, st]) => {
      settingsRef.current = s;
      setSettings(s);
      setLocalGoals(lg);
      setSyncedGoals(sg);
      setRules(r);
      setSyncStatus(st);
    });
    refreshStats();

    const interval = setInterval(() => {
      getSyncStatus().then(setSyncStatus).catch(() => {});
    }, 5000);
    return () => clearInterval(interval);
  }, [refreshStats]);

  // Auto-save when settings change (debounced feel via flash)
  const updateSetting = useCallback(
    async <K extends keyof Settings>(key: K, value: Settings[K]) => {
      if (!settingsRef.current) return;
      const updated = await updateSettings({ [key]: value } as Pick<Settings, K>);
      settingsRef.current = updated;
      setSettings(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    },
    [],
  );

  // ---- Handlers ----

  const handleClearData = async () => {
    if (!confirm('Clear all local tracking data? This cannot be undone.')) return;
    setClearing(true);
    await clearAllSessions();
    setClearing(false);
    refreshStats();
  };

  const handleExportData = async () => {
    const all = (await browser.storage.local.get(null)) as Record<string, any>;
    // Never export auth credentials (access token, refresh token, expiry)
    if (all[STORAGE_KEYS.SETTINGS] && typeof all[STORAGE_KEYS.SETTINGS] === 'object') {
      all[STORAGE_KEYS.SETTINGS] = {
        ...(all[STORAGE_KEYS.SETTINGS] as Record<string, unknown>),
        authToken: '',
        refreshToken: '',
        tokenExpiresAt: 0,
      };
    }
    const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `screentrack-export-${getLocalDateString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConnect = async () => {
    setAuthError('');
    const current = settingsRef.current;
    if (!current?.apiUrl) {
      setAuthError('Enter your API URL first.');
      return;
    }

    try {
      // Request the optional identity permission if it isn't already granted
      let granted = await browser.permissions.contains({ permissions: ['identity'] });
      if (!granted) {
        granted = await browser.permissions.request({ permissions: ['identity'] });
      }
      if (!granted) {
        setAuthError('Identity permission is required to connect your account.');
        return;
      }

      const extUrl = browser.identity.getRedirectURL();
      const base = current.apiUrl.replace(/\/+$/, '');

      // 1. Ask the backend for the Supabase Auth URL
      const res = await fetch(`${base}/api/auth/extension?redirect_to=${encodeURIComponent(extUrl)}`);
      if (!res.ok) throw new Error('Failed to fetch auth URL from backend');
      const { url: authUrl } = await res.json();

      // 2. Launch the Web Auth Flow with the Supabase URL
      const redirectUri = await browser.identity.launchWebAuthFlow({
        url: authUrl,
        interactive: true,
      });

      if (!redirectUri) {
        throw new Error('No redirect URI returned from auth flow');
      }

      const url = new URL(redirectUri);
      const hashParams = new URLSearchParams(url.hash.substring(1));
      const accessToken = hashParams.get('access_token') || url.searchParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token') || url.searchParams.get('refresh_token') || '';
      const expiresIn = Number(hashParams.get('expires_in') || url.searchParams.get('expires_in') || 0);
      const expiresAt = Number(hashParams.get('expires_at') || url.searchParams.get('expires_at') || 0);

      if (!accessToken) {
        throw new Error('No access token returned from auth flow');
      }

      // A fresh OAuth connection must reset the server-side 30-day inactivity
      // clock before the first sync attempt; otherwise a returning user who was
      // inactive for 30+ days would be rejected again.
      const activityRes = await fetch(`${base}/api/auth/activity`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!activityRes.ok) {
        throw new Error('Could not activate your session. Please try connecting again.');
      }

      const tokenExpiresAt =
        expiresAt > 0 ? expiresAt * 1000 : expiresIn > 0 ? Date.now() + expiresIn * 1000 : 0;

      // Persist tokens together so the background worker can refresh the
      // ~1 hour Supabase access token without asking the user to reconnect.
      const updated = await updateSettings({
        authToken: accessToken,
        refreshToken,
        tokenExpiresAt,
      });
      settingsRef.current = updated;
      setSettings(updated);
      await setSyncStatus({ state: 'disconnected' });
      setSyncStatus({ state: 'disconnected' });
    } catch (err: any) {
      console.error('Auth error:', err);
      setAuthError(
        err?.message ||
          'Failed to authenticate. Ensure the API URL is reachable and OAuth is configured.',
      );
    }
  };

  const handleDisconnect = async () => {
    setAuthError('');
    const updated = await updateSettings({
      authToken: '',
      refreshToken: '',
      tokenExpiresAt: 0,
    });
    settingsRef.current = updated;
    setSettings(updated);
    await setSyncStatus({ state: 'disconnected' });
    setSyncStatus({ state: 'disconnected' });
  };

  const handleOpenDashboard = async () => {
    const base = (settingsRef.current?.apiUrl || settings?.apiUrl || '')
      .replace(/\/+$/, '')
      .replace(/\/dashboard$/, '');
    if (base) {
      await browser.tabs.create({ url: base });
    }
  };

  const handleImportHistory = async () => {
    setHistoryStatus('');
    try {
      // Optional permission must be requested from this button click
      let granted = await browser.permissions.contains({ permissions: ['history'] });
      if (!granted) {
        granted = await browser.permissions.request({ permissions: ['history'] });
      }
      if (!granted) {
        setHistoryStatus('History permission was not granted.');
        return;
      }

      const response = await browser.runtime.sendMessage({ type: 'IMPORT_HISTORY' });
      if (response?.success) {
        setHistoryStatus('Last 7 days of history imported.');
        refreshStats();
      } else {
        setHistoryStatus(response?.error || 'Import failed.');
      }
    } catch (err: any) {
      setHistoryStatus(err?.message || 'Import failed.');
    }
  };

  // ---- Local goals ----

  const handleAddGoal = async () => {
    setGoalError('');
    const minutes = parseInt(goalMinutes, 10);
    if (!Number.isFinite(minutes) || minutes < 1) {
      setGoalError('Enter a positive number of minutes.');
      return;
    }

    let domain: string | null = null;
    if (goalKind === 'domain') {
      domain = normalizeDomainInput(goalDomainInput);
      if (!domain) {
        setGoalError('Enter a valid domain, e.g. youtube.com');
        return;
      }
    }

    const newGoal: DailyGoal = {
      id: crypto.randomUUID(),
      domain,
      category: goalKind === 'category' ? goalCategory : null,
      maxMinutesDay: minutes,
      local: true,
    };

    const updated = [...localGoals, newGoal];
    setLocalGoals(updated);
    await saveLocalDailyGoals(updated);
    setGoalDomainInput('');
  };

  const handleDeleteGoal = async (id: string) => {
    const updated = localGoals.filter((g) => g.id !== id);
    setLocalGoals(updated);
    await saveLocalDailyGoals(updated);
  };

  // ---- Schedule rules ----

  const toggleRuleCat = (cat: string) => {
    setRuleCats((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const toggleRuleDay = (day: number) => {
    setRuleDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const handleAddRule = async () => {
    setRuleError('');
    const startMinute = timeStringToMinutes(ruleStart);
    const endMinute = timeStringToMinutes(ruleEnd);
    if (startMinute === null || endMinute === null) {
      setRuleError('Enter valid start and end times.');
      return;
    }
    if (startMinute === endMinute) {
      setRuleError('Start and end times must differ.');
      return;
    }

    const domains: string[] = [];
    if (ruleDomains.trim()) {
      for (const piece of ruleDomains.split(',')) {
        const trimmed = piece.trim();
        if (!trimmed) continue;
        const normalized = normalizeDomainInput(trimmed);
        if (!normalized) {
          setRuleError(`Invalid domain: ${trimmed}`);
          return;
        }
        domains.push(normalized);
      }
    }

    if (ruleCats.length === 0 && domains.length === 0) {
      setRuleError('Pick at least one category or enter a domain.');
      return;
    }

    const newRule: ScheduleRule = {
      id: crypto.randomUUID(),
      categories: [...ruleCats],
      domains,
      days: [...ruleDays].sort(),
      startMinute,
      endMinute,
    };

    const updated = [...rules, newRule];
    setRules(updated);
    await saveScheduleRules(updated);
    setRuleDomains('');
  };

  const handleDeleteRule = async (id: string) => {
    const updated = rules.filter((r) => r.id !== id);
    setRules(updated);
    await saveScheduleRules(updated);
  };

  if (!settings) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="w-6 h-6 border-2 border-accent-400/30 border-t-accent-400 rounded-full animate-spin" />
      </div>
    );
  }

  const syncConfigured = Boolean(settings.syncEnabled && settings.apiUrl && (settings.authToken || settings.refreshToken));
  const syncIndicator = !syncConfigured
    ? { label: 'Not connected', color: 'text-surface-400', dot: 'bg-surface-500' }
    : syncStatus.state === 'auth_error'
      ? { label: 'Session expired — reconnect', color: 'text-red-400', dot: 'bg-red-400' }
      : syncStatus.state === 'error'
        ? { label: 'Sync failed — retrying', color: 'text-amber-400', dot: 'bg-amber-400' }
        : syncStatus.state === 'ok'
          ? {
              label: syncStatus.lastSyncAt
                ? `Synced ${new Date(syncStatus.lastSyncAt).toLocaleTimeString()}`
                : 'Synced',
              color: 'text-green-400',
              dot: 'bg-green-400',
            }
          : { label: 'Connected — waiting for first sync', color: 'text-surface-400', dot: 'bg-surface-500' };

  const totalWeekSeconds = stats?.days.reduce((sum, d) => sum + d.totalSeconds, 0) ?? 0;

  return (
    <div className="max-w-2xl mx-auto py-10 px-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-center gap-3 mb-8">
        <img src="/icon/icon-48.png" alt="ScreenTrack Logo" className="w-10 h-10 drop-shadow-md" />
        <div>
          <h1 className="text-xl font-bold text-surface-50">ScreenTrack Settings</h1>
          <p className="text-xs text-surface-400 mt-0.5">Configure tracking, sync, focus rules, and privacy</p>
        </div>
      </div>

      {/* Saved indicator */}
      <div
        className={`fixed top-4 right-4 px-3 py-1.5 rounded-lg bg-green-500/15 border border-green-500/20 text-green-300
                    text-xs font-medium transition-all duration-300 ${
                      saved ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2 pointer-events-none'
                    }`}
      >
        ✓ Saved
      </div>

      {/* Local-first note */}
      <div className="rounded-xl bg-surface-900/40 border border-surface-800/50 p-4 text-[11px] text-surface-400 leading-relaxed">
        Tracking, daily limits, focus mode, and schedules all work locally without an account. Connecting to a
        dashboard is optional and only needed for cross-device sync.
      </div>

      {/* Privacy Section */}
      <SectionHeading title="Privacy & focus discipline" />
      <div className="rounded-xl bg-surface-900/50 border border-surface-800/50 p-4 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-surface-200">Track incognito usage</p>
            <p className="text-[11px] text-surface-400 mt-0.5 leading-relaxed max-w-[380px]">
              When enabled, browsing in incognito/private windows will be tracked and tagged separately.
              Requires "Allow in Incognito" in browser settings.
            </p>
          </div>
          <Toggle
            id="toggle-incognito"
            enabled={settings.trackIncognito}
            onChange={(val) => updateSetting('trackIncognito', val)}
          />
        </div>

        <div className="border-t border-surface-800/50 pt-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-surface-200">Strict mode</p>
            <p className="text-[11px] text-surface-400 mt-0.5 leading-relaxed max-w-[380px]">
              Disable the "Give me 5 more minutes" override when a daily limit is reached. Focus sessions
              can't be overridden either way.
            </p>
          </div>
          <Toggle
            id="toggle-strict-mode"
            enabled={settings.strictMode}
            onChange={(val) => updateSetting('strictMode', val)}
          />
        </div>
      </div>

      {/* Notifications Section */}
      <SectionHeading title="Notifications" />
      <div className="rounded-xl bg-surface-900/50 border border-surface-800/50 p-4 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-surface-200">Notify me at 80% of daily limits</p>
            <p className="text-[11px] text-surface-400 mt-0.5">
              Get a warning alert when approaching your daily time limit.
            </p>
          </div>
          <Toggle
            id="toggle-notify-80"
            enabled={settings.notify80Percent}
            onChange={(val) => updateSetting('notify80Percent', val)}
          />
        </div>

        <div className="border-t border-surface-800/50 pt-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-surface-200">Notify me when I hit a limit</p>
            <p className="text-[11px] text-surface-400 mt-0.5">
              Get notified as soon as you reach 100% of a daily site or category limit.
            </p>
          </div>
          <Toggle
            id="toggle-notify-100"
            enabled={settings.notify100Percent}
            onChange={(val) => updateSetting('notify100Percent', val)}
          />
        </div>

        <div className="border-t border-surface-800/50 pt-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-surface-200">Weekly summary notification</p>
            <p className="text-[11px] text-surface-400 mt-0.5">
              Receive a weekly recap of your total tracked screen time.
            </p>
          </div>
          <Toggle
            id="toggle-weekly-summary"
            enabled={settings.weeklySummary}
            onChange={(val) => updateSetting('weeklySummary', val)}
          />
        </div>
      </div>

      {/* Daily Limits Section */}
      <SectionHeading title="Daily limits (local)" />
      <div className="rounded-xl bg-surface-900/50 border border-surface-800/50 p-4 space-y-4">
        <p className="text-[11px] text-surface-400 leading-relaxed">
          Set daily time limits for a site or category without connecting an account. When a limit is
          reached, the site is blocked until the next day (unless strict mode is off and you take a
          5-minute override).
        </p>

        {localGoals.length > 0 && (
          <ul className="space-y-2">
            {localGoals.map((goal) => (
              <li
                key={goal.id}
                className="flex items-center justify-between bg-surface-800/60 border border-surface-700/40 rounded-lg px-3 py-2"
              >
                <div className="text-sm text-surface-200">
                  <span className="font-medium">{goal.domain || goal.category}</span>
                  <span className="text-[11px] text-surface-400 ml-2">
                    {goal.domain ? 'site' : 'category'} · {goal.maxMinutesDay} min/day
                  </span>
                </div>
                <button
                  onClick={() => handleDeleteGoal(goal.id)}
                  className="text-xs text-surface-400 hover:text-red-300 transition-colors"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        {syncedGoals.length > 0 && (
          <p className="text-[11px] text-surface-400">
            + {syncedGoals.length} limit{syncedGoals.length !== 1 ? 's' : ''} synced from your dashboard
            account.
          </p>
        )}

        <div className="border-t border-surface-800/50 pt-4 space-y-3">
          <div className="flex gap-2">
            <button
              onClick={() => setGoalKind('domain')}
              className={`px-3 py-1.5 text-xs rounded-md font-medium transition-colors ${
                goalKind === 'domain'
                  ? 'bg-accent-500 text-white'
                  : 'bg-surface-800 text-surface-300 hover:bg-surface-700'
              }`}
            >
              Domain
            </button>
            <button
              onClick={() => setGoalKind('category')}
              className={`px-3 py-1.5 text-xs rounded-md font-medium transition-colors ${
                goalKind === 'category'
                  ? 'bg-accent-500 text-white'
                  : 'bg-surface-800 text-surface-300 hover:bg-surface-700'
              }`}
            >
              Category
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {goalKind === 'domain' ? (
              <TextField
                id="goal-domain"
                label="Site"
                value={goalDomainInput}
                onChange={setGoalDomainInput}
                placeholder="youtube.com"
              />
            ) : (
              <div>
                <label htmlFor="goal-category" className="block text-xs font-medium text-surface-300 mb-1.5">
                  Category
                </label>
                <select
                  id="goal-category"
                  value={goalCategory}
                  onChange={(e) => setGoalCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-surface-800/80 border border-surface-700/50 text-surface-100
                             focus:outline-none focus:ring-2 focus:ring-accent-500/40"
                >
                  {ALL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <TextField
              id="goal-minutes"
              label="Daily limit (minutes)"
              value={goalMinutes}
              onChange={setGoalMinutes}
              type="number"
              placeholder="30"
            />
          </div>

          {goalError && <p className="text-xs text-red-400">{goalError}</p>}

          <button
            onClick={handleAddGoal}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-surface-700/60 text-surface-100 border border-surface-600/40 hover:bg-surface-700 transition-colors"
          >
            Add limit
          </button>
        </div>
      </div>

      {/* Schedule Section */}
      <SectionHeading title="Scheduled blocks" />
      <div className="rounded-xl bg-surface-900/50 border border-surface-800/50 p-4 space-y-4">
        <p className="text-[11px] text-surface-400 leading-relaxed">
          Block chosen categories or sites during recurring time windows, e.g. no Social or
          Entertainment sites on weekdays from 09:00 to 17:00. Windows that cross midnight
          (e.g. 22:00–06:00) are supported.
        </p>

        {rules.length > 0 && (
          <ul className="space-y-2">
            {rules.map((rule) => {
              const activeNow = isRuleActiveAt(rule, new Date());
              return (
                <li
                  key={rule.id}
                  className="flex items-start justify-between gap-3 bg-surface-800/60 border border-surface-700/40 rounded-lg px-3 py-2"
                >
                  <div className="text-xs text-surface-200 leading-relaxed">
                    <div className="font-medium">
                      {[...rule.categories, ...rule.domains].join(', ')}
                      {activeNow && (
                        <span className="ml-2 text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded">
                          active now
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-surface-400 mt-0.5">
                      {rule.days.length === 0 || rule.days.length === 7
                        ? 'Every day'
                        : rule.days.map((d) => DAY_LABELS[d]).join(', ')}{' '}
                      · {minutesToTimeString(rule.startMinute)}–{minutesToTimeString(rule.endMinute)}
                    </div>
                  </div>
                  <button
                    onClick={() => handleDeleteRule(rule.id)}
                    className="text-xs text-surface-400 hover:text-red-300 transition-colors shrink-0"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="border-t border-surface-800/50 pt-4 space-y-3">
          <div>
            <span className="block text-xs font-medium text-surface-300 mb-1.5">Categories</span>
            <div className="flex flex-wrap gap-2">
              {ALL_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => toggleRuleCat(cat)}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                    ruleCats.includes(cat)
                      ? 'bg-surface-200 text-surface-900 font-semibold'
                      : 'bg-surface-800 text-surface-400 hover:bg-surface-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-surface-300 mb-1.5">Days</span>
            <div className="flex flex-wrap gap-2">
              {DAY_LABELS.map((label, idx) => (
                <button
                  key={label}
                  onClick={() => toggleRuleDay(idx)}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                    ruleDays.includes(idx)
                      ? 'bg-accent-500 text-white'
                      : 'bg-surface-800 text-surface-400 hover:bg-surface-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {ruleDays.length === 0 && (
              <p className="text-[11px] text-surface-500 mt-1">No days selected = every day.</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField id="rule-start" label="Start time" value={ruleStart} onChange={setRuleStart} type="time" />
            <TextField id="rule-end" label="End time" value={ruleEnd} onChange={setRuleEnd} type="time" />
          </div>

          <TextField
            id="rule-domains"
            label="Sites (optional, comma-separated)"
            value={ruleDomains}
            onChange={setRuleDomains}
            placeholder="youtube.com, reddit.com"
          />

          {ruleError && <p className="text-xs text-red-400">{ruleError}</p>}

          <button
            onClick={handleAddRule}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-surface-700/60 text-surface-100 border border-surface-600/40 hover:bg-surface-700 transition-colors"
          >
            Add schedule rule
          </button>
        </div>
      </div>

      {/* Sync Section */}
      <SectionHeading title="Sync (optional)" />
      <div className="rounded-xl bg-surface-900/50 border border-surface-800/50 p-4 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-surface-200">Enable background sync</p>
            <p className="text-[11px] text-surface-400 mt-0.5">
              Periodically send tracking data to the backend API.
            </p>
          </div>
          <Toggle
            id="toggle-sync"
            enabled={settings.syncEnabled}
            onChange={(val) => updateSetting('syncEnabled', val)}
          />
        </div>

        <div className="border-t border-surface-800/50 pt-4 space-y-4">
          <TextField
            id="input-api-url"
            label="API URL (Web Dashboard URL)"
            value={settings.apiUrl}
            onChange={(val) => updateSetting('apiUrl', val)}
            placeholder="https://screentrack-desktop.vercel.app"
          />

          <div className="flex items-center gap-2 text-xs">
            <span className={`inline-block w-2 h-2 rounded-full ${syncIndicator.dot}`} />
            <span className={syncIndicator.color}>{syncIndicator.label}</span>
          </div>

          <p className="text-[11px] text-surface-400 leading-relaxed bg-surface-800/40 border border-surface-800/60 rounded-lg p-3">
            <span className="font-medium text-surface-300">What gets sent:</span> when you connect an
            account, the extension sends visited domain names, session start/end timestamps, active
            durations, and focus sessions to the API URL above. Tracking data is stored locally on your
            device first. You can disconnect or clear data at any time.
          </p>

          <div>
            <label className="block text-xs font-medium text-surface-300 mb-1.5">Authentication</label>
            {settings.authToken || settings.refreshToken ? (
              <div className="flex items-center justify-between gap-3 bg-surface-800/80 border border-surface-700/50 px-3 py-2 rounded-lg">
                <span className="text-sm text-green-400 flex items-center gap-2">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  Authenticated
                </span>
                <div className="flex items-center gap-2">
                  {settings.apiUrl && (
                    <button
                      onClick={handleOpenDashboard}
                      className="group inline-flex items-center gap-1.5 text-xs font-semibold text-accent-300 hover:text-white bg-accent-500/15 hover:bg-accent-500/25 border border-accent-500/30 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                    >
                      Open dashboard
                      <svg
                        className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M9 7h8v8" />
                      </svg>
                    </button>
                  )}
                  <button
                    onClick={handleDisconnect}
                    className="text-xs text-surface-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={handleConnect}
                className="group relative w-full flex items-center justify-center bg-surface-800 text-surface-200 transition-colors py-3 px-4 rounded-xl text-sm font-semibold cursor-pointer overflow-hidden shadow-lg border border-surface-700/50 hover:border-indigo-500/30 isolate"
              >
                {/* Liquid fill animation layers */}
                <div className="absolute w-[200%] aspect-square left-1/2 -translate-x-1/2 top-[110%] group-hover:-top-[60%] transition-all duration-[800ms] ease-in-out -z-10">
                  <div className="absolute inset-0 bg-indigo-500/40 rounded-[40%] animate-[spin_5s_linear_infinite] mix-blend-screen" />
                  <div className="absolute inset-0 bg-indigo-600/80 rounded-[45%] animate-[spin_7s_linear_infinite_reverse]" />
                  <div className="absolute inset-0 bg-indigo-600 rounded-[35%] animate-[spin_6s_linear_infinite]" />
                </div>

                {/* Text and Icon */}
                <span className="relative z-10 flex items-center gap-2 group-hover:text-white transition-colors duration-300">
                  <svg className="w-4 h-4 bg-white rounded-full p-0.5 text-black shadow-sm" viewBox="0 0 24 24">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.94 0 11.14-3.61 11.14-10.36c0-.66-.04-1.54-.04-1.54z"
                    />
                  </svg>
                  Connect with Google
                </span>
              </button>
            )}
            {authError && <p className="text-xs text-red-400 mt-2">{authError}</p>}
          </div>
        </div>
      </div>

      {/* Local Stats Section */}
      <SectionHeading title="Local stats (last 7 days)" />
      <div className="rounded-xl bg-surface-900/50 border border-surface-800/50 p-4 space-y-4">
        {!stats ? (
          <div className="text-xs text-surface-500">Loading…</div>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs">
              <span className="text-surface-400">Total tracked</span>
              <span className="font-mono font-semibold text-surface-100">
                {formatDuration(totalWeekSeconds)}
              </span>
            </div>

            <div className="space-y-1.5">
              {stats.days.map((day) => {
                const maxDay = Math.max(...stats.days.map((d) => d.totalSeconds), 1);
                return (
                  <div key={day.date} className="flex items-center gap-3 text-[11px]">
                    <span className="w-10 text-surface-500 font-mono shrink-0">{day.date.slice(5)}</span>
                    <div className="flex-1 h-1.5 rounded-full bg-surface-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent-500/80"
                        style={{ width: `${Math.min(100, (day.totalSeconds / maxDay) * 100)}%` }}
                      />
                    </div>
                    <span className="w-20 text-right font-mono text-surface-300 shrink-0">
                      {day.totalSeconds > 0 ? formatDuration(day.totalSeconds) : '—'}
                    </span>
                  </div>
                );
              })}
            </div>

            {stats.topDomains.length > 0 && (
              <div className="border-t border-surface-800/50 pt-4">
                <p className="text-xs font-medium text-surface-300 mb-2">Top sites</p>
                <ul className="space-y-1">
                  {stats.topDomains.map(([domain, seconds]) => (
                    <li key={domain} className="flex items-center justify-between text-[11px]">
                      <span className="text-surface-300 truncate mr-3">{domain}</span>
                      <span className="font-mono text-surface-400 shrink-0">{formatDuration(seconds)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {stats.categories.length > 0 && (
              <div className="border-t border-surface-800/50 pt-4">
                <p className="text-xs font-medium text-surface-300 mb-2">By category</p>
                <div className="flex flex-wrap gap-2">
                  {stats.categories.map(([category, seconds]) => (
                    <span
                      key={category}
                      className="text-[11px] px-2 py-1 rounded-md bg-surface-800/70 border border-surface-700/40 text-surface-300"
                    >
                      {category}: <span className="font-mono">{formatDuration(seconds)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Data Management */}
      <SectionHeading title="Data" />
      <div className="rounded-xl bg-surface-900/50 border border-surface-800/50 p-4 space-y-4">
        <div className="flex flex-wrap gap-3">
          <button
            onClick={handleExportData}
            className="flex-1 min-w-[140px] px-4 py-2.5 rounded-lg text-xs font-semibold
                       bg-surface-700/50 text-surface-200 border border-surface-600/30
                       hover:bg-surface-700/70 hover:border-surface-500/30 transition-all duration-200"
          >
            Export as JSON
          </button>
          <button
            onClick={handleImportHistory}
            className="flex-1 min-w-[140px] px-4 py-2.5 rounded-lg text-xs font-semibold
                       bg-surface-700/50 text-surface-200 border border-surface-600/30
                       hover:bg-surface-700/70 hover:border-surface-500/30 transition-all duration-200"
          >
            Import browser history
          </button>
          <button
            onClick={handleClearData}
            disabled={clearing}
            className="flex-1 min-w-[140px] px-4 py-2.5 rounded-lg text-xs font-semibold
                       bg-red-500/10 text-red-300 border border-red-500/20
                       hover:bg-red-500/20 hover:border-red-500/30 transition-all duration-200
                       disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {clearing ? 'Clearing...' : 'Clear All Data'}
          </button>
        </div>
        <p className="text-[11px] text-surface-500 leading-relaxed">
          Export excludes your authentication token. Importing browser history asks for the optional
          "history" permission and adds the last 7 days of visits (one-time).
        </p>
        {historyStatus && <p className="text-xs text-surface-300">{historyStatus}</p>}
      </div>
    </div>
  );
}
