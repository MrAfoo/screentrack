import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getDomainFromUrl,
  finalizeSession,
  createActiveSession,
  formatDuration,
} from '@/utils/tracker';

afterEach(() => {
  vi.useRealTimers();
});

describe('getDomainFromUrl', () => {
  it('extracts hostnames from http/https URLs', () => {
    expect(getDomainFromUrl('https://www.youtube.com/watch?v=abc')).toBe('www.youtube.com');
    expect(getDomainFromUrl('http://localhost:3000/dashboard')).toBe('localhost');
  });

  it('skips internal browser URLs and non-http protocols', () => {
    expect(getDomainFromUrl('chrome://extensions')).toBeNull();
    expect(getDomainFromUrl('chrome-extension://abc/popup.html')).toBeNull();
    expect(getDomainFromUrl('edge://settings')).toBeNull();
    expect(getDomainFromUrl('file:///C:/test.html')).toBeNull();
    expect(getDomainFromUrl('about:blank')).toBeNull();
    expect(getDomainFromUrl('mailto:test@example.com')).toBeNull();
  });

  it('returns null for missing or invalid URLs', () => {
    expect(getDomainFromUrl(undefined)).toBeNull();
    expect(getDomainFromUrl('')).toBeNull();
    expect(getDomainFromUrl('not a url')).toBeNull();
  });
});

describe('createActiveSession', () => {
  it('creates a session with the current timestamp and tab id', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 24, 10, 0, 0));
    const session = createActiveSession('github.com', false, 42);
    expect(session).toEqual({
      domain: 'github.com',
      startTime: Date.now(),
      isIncognito: false,
      activeSeconds: 0,
      tabId: 42,
    });
  });
});

describe('finalizeSession', () => {
  it('builds a TrackingSession with rounded durations and local date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 24, 10, 0, 12, 400));
    const session = finalizeSession(
      {
        domain: 'youtube.com',
        startTime: new Date(2026, 5, 24, 10, 0, 0).getTime(),
        isIncognito: true,
        activeSeconds: 7.6,
        tabId: 1,
      },
      'chrome',
    );

    expect(session).not.toBeNull();
    expect(session).toMatchObject({
      domain: 'youtube.com',
      duration: 12,
      activeSeconds: 8,
      isIncognito: true,
      sourceName: 'chrome',
      synced: false,
      date: '2026-06-24',
    });
    expect(typeof session!.id).toBe('string');
    expect(session!.endTime - session!.startTime).toBe(12400);
  });

  it('drops sub-second sessions as noise', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 24, 10, 0, 0, 400));
    const session = finalizeSession(
      {
        domain: 'youtube.com',
        startTime: new Date(2026, 5, 24, 10, 0, 0).getTime(),
        isIncognito: false,
        activeSeconds: 0,
      },
      'chrome',
    );
    expect(session).toBeNull();
  });
});

describe('formatDuration', () => {
  it('formats hours, minutes, and seconds', () => {
    expect(formatDuration(3661)).toBe('1h 01m');
    expect(formatDuration(125)).toBe('2m 05s');
    expect(formatDuration(42)).toBe('42s');
    expect(formatDuration(0)).toBe('0s');
  });
});
