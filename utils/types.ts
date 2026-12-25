// ============================================================
// Shared types for ScreenTrack extension
// ============================================================

/** A completed tracking session for a single domain visit */
export interface TrackingSession {
  /** Unique ID (UUID v4) */
  id: string;
  /** Full hostname, e.g. "mail.google.com" */
  domain: string;
  /** Unix timestamp (ms) when tracking started */
  startTime: number;
  /** Unix timestamp (ms) when tracking ended */
  endTime: number;
  /** Duration in seconds (endTime - startTime) / 1000 */
  duration: number;
  /** Whether this session occurred in an incognito window */
  isIncognito: boolean;
  /** Browser identifier: "chrome" | "edge" | "brave" */
  sourceName: string;
  /** Whether this session has been synced to the backend */
  synced: boolean;
  /** Date string for grouping, e.g. "2026-06-24" */
  date: string;
  /** Active interaction seconds (mousemove/scroll) */
  activeSeconds: number;
  /** True if this session was imported from browser history */
  isImported?: boolean;
}

/** User-configurable settings persisted in chrome.storage.local */
export interface Settings {
  /** Track usage in incognito windows (default: false, opt-in) */
  trackIncognito: boolean;
  /** Enable periodic background sync to backend (default: true) */
  syncEnabled: boolean;
  /** Backend API URL for syncing events */
  apiUrl: string;
  /** Auth access token sent with sync requests */
  authToken: string;
  /** Refresh token used to renew authToken without asking the user to reconnect */
  refreshToken: string;
  /** Epoch ms when authToken expires (0 when unknown, e.g. legacy tokens) */
  tokenExpiresAt: number;
  /** Unique device identifier (auto-generated UUID on first install) */
  deviceId: string;
  /** Notify at 80% limit threshold (default: true) */
  notify80Percent: boolean;
  /** Notify at 100% limit threshold (default: true) */
  notify100Percent: boolean;
  /** Weekly summary notification (default: true) */
  weeklySummary: boolean;
  /** Disable 5-minute limit overrides (default: false) */
  strictMode: boolean;
}

/** The shape of a usage event sent to / received from the backend API */
export interface UsageEvent {
  source_type: 'browser' | 'app';
  source_name: string;
  target: string;
  is_incognito: boolean;
  start_time: string; // ISO 8601
  end_time: string;   // ISO 8601
  duration_seconds: number;
  active_seconds: number;
  is_imported: boolean;
  device_id: string;
}

/** The shape of a focus session sent to the backend API */
export interface FocusSessionEvent {
  id: string;
  started_at: string; // ISO 8601
  ended_at: string;   // ISO 8601
  planned_duration_minutes: number;
  completed_fully: boolean;
}

/** Internal state tracked by the background service worker */
export interface ActiveSession {
  domain: string;
  startTime: number;
  isIncognito: boolean;
  activeSeconds: number;
  /** Tab currently being tracked (used to attribute heartbeats) */
  tabId?: number;
}

/** Active focus session state */
export interface ActiveFocusSession {
  endsAt: number;
  blockedCategories: string[];
  blockedDomains: string[];
  durationMinutes: number;
}

/** A completed focus session */
export interface CompletedFocusSession {
  id: string;
  startedAt: number;
  endedAt: number;
  plannedDurationMinutes: number;
  completedFully: boolean;
  synced: boolean;
}

/** Aggregated domain usage for the popup UI */
export interface DomainUsage {
  domain: string;
  totalSeconds: number;
  isIncognito: boolean;
  sessionCount: number;
}

/** A daily limit goal (synced from backend or created locally) */
export interface DailyGoal {
  id: string;
  category: string | null;
  domain: string | null;
  maxMinutesDay: number;
  /** True for goals created locally in the extension */
  local?: boolean;
}

/** Local tracking of cumulative usage for the current day (key is category/domain/root domain, value is seconds) */
export type DailyUsageMap = Record<string, number>;

/** A time-of-day blocking rule stored locally */
export interface ScheduleRule {
  id: string;
  categories: string[];
  domains: string[];
  /** Days of week (0 = Sunday .. 6 = Saturday) */
  days: number[];
  /** Minutes since midnight */
  startMinute: number;
  endMinute: number;
}

/** Connection/sync health surfaced in the UI */
export interface SyncStatus {
  state: 'disconnected' | 'ok' | 'auth_error' | 'error';
  lastSyncAt?: number;
  message?: string;
}

/** State returned to the popup by the background worker */
export interface TrackingStateResponse {
  activeSession: ActiveSession | null;
  isPaused: boolean;
  isUserIdle: boolean;
  syncStatus: SyncStatus;
}

/** Default settings applied on first install */
export const DEFAULT_SETTINGS: Settings = {
  trackIncognito: false,
  syncEnabled: true,
  apiUrl: 'https://screentrack-desktop.vercel.app',
  authToken: '',
  refreshToken: '',
  tokenExpiresAt: 0,
  deviceId: '',
  notify80Percent: true,
  notify100Percent: true,
  weeklySummary: true,
  strictMode: false,
};

/** Storage keys used in chrome.storage.local (and session for runtime state) */
export const STORAGE_KEYS = {
  SETTINGS: 'screentrack_settings',
  SESSIONS_PREFIX: 'sessions_', // followed by date: sessions_2026-06-24
  DEVICE_ID: 'screentrack_device_id',
  ACTIVE_FOCUS_SESSION: 'screentrack_active_focus_session',
  FOCUS_SESSIONS_PREFIX: 'focus_sessions_', // followed by date
  DOMAIN_OVERRIDES: 'screentrack_domain_overrides',
  HISTORY_IMPORTED: 'screentrack_history_imported',
  DAILY_GOALS: 'screentrack_daily_goals',
  LOCAL_GOALS: 'screentrack_local_goals',
  DAILY_USAGE_PREFIX: 'daily_usage_', // followed by date: daily_usage_2026-06-24
  LIMIT_OVERRIDES: 'screentrack_limit_overrides',
  SCHEDULE_RULES: 'screentrack_schedule_rules',
  TRACKING_PAUSED: 'screentrack_tracking_paused',
  SYNC_STATUS: 'screentrack_sync_status',
  /** Session-storage key for the in-flight session (survives SW restarts) */
  ACTIVE_SESSION: 'screentrack_active_session',
} as const;

/** Alarm names */
export const ALARM_NAMES = {
  SYNC: 'screentrack_sync',
  FOCUS_END: 'screentrack_focus_end',
  WEEKLY_SUMMARY: 'screentrack_weekly_summary',
} as const;

/** Runtime message broadcast when the active Focus Mode session changes */
export const FOCUS_STATE_CHANGED = 'FOCUS_STATE_CHANGED';

/** URLs/protocols to skip tracking */
export const SKIP_PROTOCOLS = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'brave://',
  'about:',
  'moz-extension://',
  'devtools://',
  'data:',
  'blob:',
  'file://',
  'view-source:',
] as const;
