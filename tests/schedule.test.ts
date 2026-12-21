import { describe, it, expect } from 'vitest';
import {
  timeStringToMinutes,
  minutesToTimeString,
  isRuleActiveAt,
  doesRuleBlock,
} from '@/utils/schedule';
import type { ScheduleRule } from '@/utils/types';

function makeRule(overrides: Partial<ScheduleRule> = {}): ScheduleRule {
  return {
    id: 'rule-1',
    categories: ['Social'],
    domains: [],
    days: [1, 2, 3, 4, 5], // Mon–Fri
    startMinute: 9 * 60,
    endMinute: 17 * 60,
    ...overrides,
  };
}

/** Wednesday at the given local time */
function wednesdayAt(hour: number, minute = 0): Date {
  return new Date(2026, 5, 24, hour, minute, 0, 0); // June 24, 2026 is a Wednesday
}

describe('time helpers', () => {
  it('parses HH:MM and rejects invalid values', () => {
    expect(timeStringToMinutes('09:30')).toBe(570);
    expect(timeStringToMinutes('00:00')).toBe(0);
    expect(timeStringToMinutes('23:59')).toBe(1439);
    expect(timeStringToMinutes('24:00')).toBeNull();
    expect(timeStringToMinutes('9:30')).toBe(570);
    expect(timeStringToMinutes('bad')).toBeNull();
  });

  it('formats minutes back to HH:MM', () => {
    expect(minutesToTimeString(570)).toBe('09:30');
    expect(minutesToTimeString(0)).toBe('00:00');
  });
});

describe('isRuleActiveAt', () => {
  it('is active inside a same-day window on selected days', () => {
    const rule = makeRule();
    expect(isRuleActiveAt(rule, wednesdayAt(9, 0))).toBe(true);
    expect(isRuleActiveAt(rule, wednesdayAt(12, 30))).toBe(true);
    expect(isRuleActiveAt(rule, wednesdayAt(16, 59))).toBe(true);
  });

  it('is inactive outside the window or on unselected days', () => {
    const rule = makeRule();
    expect(isRuleActiveAt(rule, wednesdayAt(8, 59))).toBe(false);
    expect(isRuleActiveAt(rule, wednesdayAt(17, 0))).toBe(false);
    const saturday = new Date(2026, 5, 27, 12, 0);
    expect(isRuleActiveAt(rule, saturday)).toBe(false);
  });

  it('treats an empty days list as every day', () => {
    const rule = makeRule({ days: [] });
    const sunday = new Date(2026, 5, 28, 12, 0);
    expect(isRuleActiveAt(rule, sunday)).toBe(true);
  });

  it('supports windows crossing midnight', () => {
    const rule = makeRule({ startMinute: 22 * 60, endMinute: 6 * 60 });
    expect(isRuleActiveAt(rule, wednesdayAt(23, 0))).toBe(true);
    expect(isRuleActiveAt(rule, wednesdayAt(2, 0))).toBe(true);
    expect(isRuleActiveAt(rule, wednesdayAt(6, 0))).toBe(false);
    expect(isRuleActiveAt(rule, wednesdayAt(12, 0))).toBe(false);
  });

  it('never activates when start equals end', () => {
    const rule = makeRule({ startMinute: 600, endMinute: 600 });
    expect(isRuleActiveAt(rule, wednesdayAt(10, 0))).toBe(false);
  });
});

describe('doesRuleBlock', () => {
  it('blocks matching categories', () => {
    const rule = makeRule();
    expect(doesRuleBlock(rule, 'reddit.com', 'Social')).toBe(true);
    expect(doesRuleBlock(rule, 'github.com', 'Work')).toBe(false);
  });

  it('blocks matching domains including subdomains', () => {
    const rule = makeRule({ categories: [], domains: ['youtube.com'] });
    expect(doesRuleBlock(rule, 'music.youtube.com', 'Entertainment')).toBe(true);
    expect(doesRuleBlock(rule, 'vimeo.com', 'Entertainment')).toBe(false);
  });
});
