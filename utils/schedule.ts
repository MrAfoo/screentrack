// ============================================================
// Schedule rule helpers (pure logic, easy to unit test)
// ============================================================

import type { ScheduleRule } from './types';
import { domainMatchesTarget } from './domain';

/** Parse "HH:MM" into minutes since midnight. Returns null when invalid. */
export function timeStringToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Format minutes since midnight into "HH:MM". */
export function minutesToTimeString(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, totalMinutes));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Is the rule active at the given moment?
 * Supports windows that cross midnight (e.g. 22:00 -> 06:00).
 */
export function isRuleActiveAt(rule: ScheduleRule, date: Date): boolean {
  if (rule.days.length > 0 && !rule.days.includes(date.getDay())) {
    return false;
  }

  const { startMinute, endMinute } = rule;
  if (startMinute === endMinute) return false;

  const current = date.getHours() * 60 + date.getMinutes();

  if (startMinute < endMinute) {
    return current >= startMinute && current < endMinute;
  }

  // Crosses midnight
  return current >= startMinute || current < endMinute;
}

/** Does the rule block the given domain/category? */
export function doesRuleBlock(rule: ScheduleRule, domain: string, category: string): boolean {
  if (category && rule.categories.includes(category)) return true;
  if (rule.domains.some((target) => domainMatchesTarget(domain, target))) return true;
  return false;
}

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
