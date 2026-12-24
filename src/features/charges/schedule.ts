/** The few schedules offered by the form, and how a recurrence rule maps to them. */
import { formatRRule, parseRRule, type RecurrenceRule } from '@/domain/recurrences/recurrences';

export const SCHEDULES = {
  month: { freq: 'MONTHLY', interval: 1 },
  month2: { freq: 'MONTHLY', interval: 2 },
  month3: { freq: 'MONTHLY', interval: 3 },
  month6: { freq: 'MONTHLY', interval: 6 },
  year: { freq: 'YEARLY', interval: 1 },
  week: { freq: 'WEEKLY', interval: 1 },
  week2: { freq: 'WEEKLY', interval: 2 },
} as const;

export type Schedule = keyof typeof SCHEDULES;
export const SCHEDULE_KEYS = Object.keys(SCHEDULES) as Schedule[];

/** `custom` = a rule version 1 allowed (every 10 days, 12 times…): kept as it is. */
export function scheduleOf(ruleText: string): { schedule: Schedule | 'custom'; until: string } {
  const parsed = parseRRule(ruleText);
  if (!parsed.ok) return { schedule: 'custom', until: '' };
  const { freq, interval, byMonthDay, count, until } = parsed.rule;
  const found = SCHEDULE_KEYS.find(
    (k) => SCHEDULES[k].freq === freq && SCHEDULES[k].interval === interval,
  );
  if (!found || byMonthDay !== null || count !== null) {
    return { schedule: 'custom', until: until ?? '' };
  }
  return { schedule: found, until: until ?? '' };
}

export function ruleOf(schedule: Schedule | 'custom', until: string, previous: string): string {
  if (schedule === 'custom') return previous;
  const rule: RecurrenceRule = {
    ...SCHEDULES[schedule],
    byMonthDay: null,
    until: until || null,
    count: null,
  };
  return formatRRule(rule);
}
