/**
 * Fields added by version 2 may be missing on a record that could not be upgraded,
 * or that an old tab rewrote: read it as if the option had never been used.
 */
import type { Recurrence, Settings } from '@/domain/model';

export function completeRecurrence(record: Recurrence): Recurrence {
  const partial: Partial<Recurrence> = record;
  if (partial.skippedPeriods && partial.variableAmount !== undefined) return record;
  return { ...record, variableAmount: false, skippedPeriods: [], settleAtPeriodEnd: false };
}

export function completeSettings(record: Settings): Settings {
  const partial: Partial<Settings> = record;
  if (partial.showCaps !== undefined && partial.carryOver !== undefined) return record;
  return { ...record, showCaps: partial.showCaps ?? false, carryOver: partial.carryOver ?? false };
}
