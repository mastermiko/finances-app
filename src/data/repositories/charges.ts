/**
 * Fixed charges (and fixed income, fixed savings): a recurrence generates one
 * operation "to pay" per occurrence; ticking it makes it count as paid.
 */
import {
  addPeriods,
  diffDays,
  periodBounds,
  periodOfDate,
  type CivilDate,
  type Period,
} from '@/domain/common/civil-date';
import { uuidv7 } from '@/domain/common/uuid';
import { pickOneOff, type ChargeSuggestion } from '@/domain/charges/charges';
import type { Operation, Recurrence } from '@/domain/model';
import {
  formatRRule,
  generateOccurrences,
  nextOccurrenceAfter,
  occurrencesBetween,
  parseRRule,
  presetRule,
} from '@/domain/recurrences/recurrences';
import { nowIso, today } from '../clock';
import { completeRecurrence } from '../complete';
import { getDb } from '../db';
import { loadSchemas } from '../schemas-loader';
import { requireSettings } from './settings';

export type RecurrenceDraft = Omit<
  Recurrence,
  'id' | 'createdAt' | 'updatedAt' | 'nextDate' | 'skippedPeriods'
> & { readonly id?: string };

/** Occurrences not paid yet, trash excluded or not (they can always be generated again). */
const unpaid = (op: Operation): boolean => op.status === 'planned';

/**
 * Creates or edits a charge.
 *
 * - Name, amount, category, account: applied to every occurrence not paid yet.
 * - Schedule: unpaid occurrences are generated again from the current month on. Months
 *   already paid keep their operation, and past months are never filled in.
 */
export async function saveRecurrence(draft: RecurrenceDraft): Promise<Recurrence> {
  const { recurrenceSchema, operationSchema } = await loadSchemas();
  const db = getDb();
  const { budgetMonthStartDay } = await requireSettings();
  const parsed = parseRRule(draft.rule);
  if (!parsed.ok) throw new Error(`Invalid rule: ${parsed.error}`);
  const { rule } = parsed;
  return db.transaction('rw', db.recurrences, db.operations, async () => {
    const stamp = nowIso();
    const found = draft.id ? await db.recurrences.get(draft.id) : undefined;
    const existing = found ? completeRecurrence(found) : undefined;
    const rescheduled =
      !existing ||
      existing.rule !== draft.rule ||
      existing.dtstart !== draft.dtstart ||
      existing.undated !== draft.undated ||
      existing.template.kind !== draft.template.kind ||
      existing.template.toAccountId !== draft.template.toAccountId;
    const occurrences = existing
      ? await db.operations.where('recurrenceId').equals(existing.id).toArray()
      : [];
    let nextDate = existing?.nextDate ?? null;
    if (rescheduled) {
      nextDate = nextOccurrenceAfter(rule, draft.dtstart, null);
      if (existing) {
        await db.operations.bulkDelete(occurrences.filter(unpaid).map((o) => o.id));
        const from = periodBounds(
          periodOfDate(today(), budgetMonthStartDay),
          budgetMonthStartDay,
        ).start;
        const paid = occurrences.filter((o) => !unpaid(o));
        const paidPeriods = new Set(paid.map((o) => o.period));
        const lastPaidDate = paid
          .map((o) => o.date)
          .filter((d): d is CivilDate => d !== null)
          .sort()
          .at(-1);
        const oncePerMonth = rule.freq === 'MONTHLY' || rule.freq === 'YEARLY';
        while (
          nextDate !== null &&
          (nextDate < from ||
            (oncePerMonth
              ? paidPeriods.has(periodOfDate(nextDate, budgetMonthStartDay))
              : lastPaidDate !== undefined && nextDate <= lastPaidDate))
        ) {
          nextDate = nextOccurrenceAfter(rule, draft.dtstart, nextDate);
        }
      }
    }
    const rec = recurrenceSchema.parse({
      ...existing,
      ...draft,
      id: existing?.id ?? uuidv7(),
      skippedPeriods: existing?.skippedPeriods ?? [],
      nextDate,
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    if (existing && !rescheduled) {
      const t = rec.template;
      const changed = occurrences.filter(unpaid).map((op) => {
        const incoming = op.kind === 'transfer' && op.amountMinor > 0;
        return operationSchema.parse({
          ...op,
          accountId: incoming ? (t.toAccountId ?? op.accountId) : t.accountId,
          amountMinor: incoming
            ? Math.abs(t.amountMinor)
            : op.kind === 'transfer'
              ? -Math.abs(t.amountMinor)
              : t.amountMinor,
          currency: t.currency,
          categoryId: t.categoryId,
          label: t.label,
          note: t.note,
          tagIds: t.tagIds,
          updatedAt: stamp,
        });
      });
      await db.operations.bulkPut(changed);
    }
    await db.recurrences.put(rec);
    return rec;
  });
}

/**
 * Creates a charge, and makes it take over what was already entered by hand for it, from
 * its first month on: nothing is counted twice. `operationId` is the line it is made from.
 */
export async function createCharge(
  draft: Omit<RecurrenceDraft, 'id'>,
  operationId?: string,
): Promise<Recurrence> {
  const { budgetMonthStartDay } = await requireSettings();
  const db = getDb();
  const rec = await saveRecurrence(draft);
  const parsed = parseRRule(rec.rule);

  const keyOf = (op: Operation): string => {
    if (rec.undated || !parsed.ok) return op.period;
    const { start, end } = periodBounds(op.period, budgetMonthStartDay);
    const dates = occurrencesBetween(parsed.rule, rec.dtstart, start, end, 40);
    const near = (d: CivilDate): number => (op.date === null ? 0 : Math.abs(diffDays(d, op.date)));
    return [...dates].sort((a, b) => near(a) - near(b))[0] ?? op.period;
  };

  await db.transaction('rw', db.recurrences, db.operations, async () => {
    const known = new Set(await db.recurrences.toCollection().primaryKeys());
    const isFree = (op: Operation): boolean =>
      op.deletedAt === null &&
      op.kind !== 'transfer' &&
      (op.recurrenceId === null || !known.has(op.recurrenceId));
    const chosen = operationId === undefined ? undefined : await db.operations.get(operationId);
    const taken = new Map<Period, Operation>();
    if (chosen && isFree(chosen)) taken.set(chosen.period, chosen);
    const entered = await db.operations
      .where('period')
      .aboveOrEqual(periodOfDate(rec.dtstart, budgetMonthStartDay))
      .filter(isFree)
      .toArray();
    for (const period of new Set(entered.map((o) => o.period))) {
      if (taken.has(period)) continue;
      const found = pickOneOff(
        entered.filter((o) => o.period === period),
        rec.template,
      );
      if (found) taken.set(period, found);
    }
    const stamp = nowIso();
    await db.operations.bulkPut(
      [...taken.values()].map((op) => ({
        ...op,
        // Not paid yet: the amount just given is the right one.
        amountMinor: unpaid(op) ? rec.template.amountMinor : op.amountMinor,
        recurrenceId: rec.id,
        recurrenceKey: keyOf(op),
        updatedAt: stamp,
      })),
    );
  });
  await runRecurrences();
  return rec;
}

/**
 * Deletes a charge. What was already paid stays in the history, and so does `keepId`,
 * the line of a month in which it still counts although it no longer comes back.
 */
export async function deleteRecurrence(
  id: string,
  deletePlanned: boolean,
  keepId?: string,
): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.recurrences, db.operations, async () => {
    if (deletePlanned) {
      await db.operations
        .where('recurrenceId')
        .equals(id)
        .filter((op) => unpaid(op) && op.id !== keepId)
        .delete();
    }
    await db.recurrences.delete(id);
  });
}

/** Stops or resumes a charge; months without it are not filled in when it resumes. */
export async function setRecurrenceActive(id: string, active: boolean): Promise<void> {
  const db = getDb();
  const { budgetMonthStartDay } = await requireSettings();
  await db.transaction('rw', db.recurrences, db.operations, async () => {
    const found = await db.recurrences.get(id);
    if (!found) return;
    const rec = completeRecurrence(found);
    let nextDate = rec.nextDate;
    if (active) {
      const parsed = parseRRule(rec.rule);
      const from = periodBounds(
        periodOfDate(today(), budgetMonthStartDay),
        budgetMonthStartDay,
      ).start;
      const occurrences = await db.operations.where('recurrenceId').equals(id).toArray();
      const covered = new Set(occurrences.map((o) => o.recurrenceKey));
      nextDate = parsed.ok ? nextOccurrenceAfter(parsed.rule, rec.dtstart, null) : null;
      while (
        parsed.ok &&
        nextDate !== null &&
        (nextDate < from ||
          covered.has(nextDate) ||
          covered.has(periodOfDate(nextDate, budgetMonthStartDay)))
      ) {
        nextDate = nextOccurrenceAfter(parsed.rule, rec.dtstart, nextDate);
      }
    } else {
      await db.operations.where('recurrenceId').equals(id).filter(unpaid).delete();
    }
    await db.recurrences.put({ ...rec, active, nextDate, updatedAt: nowIso() });
  });
  if (active) await runRecurrences();
}

/**
 * Generates the occurrences of every active charge up to the end of next month, then
 * settles what settles by itself:
 *   - charges paid on their date, once it is reached;
 *   - charges with a fixed amount left unticked in a month that is over.
 * Idempotent: occurrences are keyed by (recurrenceId, date or month).
 */
export async function runRecurrences(): Promise<number> {
  const db = getDb();
  // Most launches have nothing to do: skip loading the validation code then.
  if ((await db.recurrences.count()) === 0) return 0;
  const { operationSchema } = await loadSchemas();
  const settings = await requireSettings();
  const day = today();
  const currentPeriod = periodOfDate(day, settings.budgetMonthStartDay);
  const horizon = periodBounds(addPeriods(currentPeriod, 1), settings.budgetMonthStartDay).end;
  return db.transaction('rw', db.recurrences, db.operations, async () => {
    const all = (await db.recurrences.toArray()).map(completeRecurrence);
    let created = 0;
    const stamp = nowIso();
    for (const rec of all) {
      if (!rec.active || rec.nextDate === null || rec.nextDate > horizon) continue;
      const existing = await db.operations.where('recurrenceId').equals(rec.id).toArray();
      const keys = new Set(
        existing.map((o) => o.recurrenceKey).filter((k): k is string => k !== null),
      );
      const result = generateOccurrences(
        rec,
        horizon,
        day,
        settings.budgetMonthStartDay,
        stamp,
        keys,
      );
      const valid = result.operations.map((o) => operationSchema.parse(o));
      if (valid.length > 0) await db.operations.bulkAdd(valid);
      created += valid.length;
      await db.recurrences.put({ ...rec, nextDate: result.nextDate, updatedAt: stamp });
    }
    const onDate = new Set(all.filter((r) => r.autoConfirm).map((r) => r.id));
    const atMonthEnd = new Set(
      all.filter((r) => r.settleAtPeriodEnd && !r.variableAmount).map((r) => r.id),
    );
    const settling = [...new Set([...onDate, ...atMonthEnd])];
    if (settling.length > 0) {
      await db.operations
        .where('recurrenceId')
        .anyOf(settling)
        .filter((o) => {
          if (o.status !== 'planned' || o.deletedAt !== null || o.recurrenceId === null)
            return false;
          if (atMonthEnd.has(o.recurrenceId) && o.period < currentPeriod) return true;
          return (
            onDate.has(o.recurrenceId) &&
            (o.date === null ? o.period <= currentPeriod : o.date <= day)
          );
        })
        .modify((o: Operation) => {
          o.status = 'cleared';
          o.updatedAt = stamp;
        });
    }
    return created;
  });
}

// ---------------------------------------------------------------------------
// Ticking

export interface SettlePatch {
  /** Actual amount of a variable charge (same sign as the operation). */
  readonly amountMinor?: number;
  readonly date?: CivilDate | null;
}

/** Both legs when the occurrence is a transfer. */
async function occurrenceLegs(id: string): Promise<Operation[]> {
  const db = getDb();
  const op = await db.operations.get(id);
  if (!op) throw new Error(`Operation ${id} not found`);
  if (!op.transferGroupId) return [op];
  return db.operations.where('transferGroupId').equals(op.transferGroupId).toArray();
}

async function patchOccurrence(
  id: string,
  change: (op: Operation) => Partial<Operation>,
): Promise<Operation[]> {
  const { operationSchema } = await loadSchemas();
  const db = getDb();
  return db.transaction('rw', db.operations, async () => {
    const before = await occurrenceLegs(id);
    const stamp = nowIso();
    await db.operations.bulkPut(
      // The month never changes here: a charge of January paid on 2 February stays in January.
      before.map((op) => operationSchema.parse({ ...op, ...change(op), updatedAt: stamp })),
    );
    return before;
  });
}

/** Ticks a charge. No date is asked for: the one it already had, if any, is kept. */
export function payOccurrence(id: string, patch: SettlePatch = {}): Promise<Operation[]> {
  const { amountMinor, date } = patch;
  return patchOccurrence(id, (op) => ({
    status: 'cleared',
    ...(amountMinor === undefined
      ? {}
      : {
          amountMinor:
            op.kind === 'transfer' && op.amountMinor > 0
              ? Math.abs(amountMinor)
              : op.kind === 'transfer'
                ? -Math.abs(amountMinor)
                : amountMinor,
        }),
    ...(date === undefined ? {} : { date }),
  }));
}

export function unpayOccurrence(id: string): Promise<Operation[]> {
  return patchOccurrence(id, () => ({ status: 'planned' }));
}

/** Adds, changes or removes the payment date of a charge. */
export function dateOccurrence(id: string, date: CivilDate | null): Promise<Operation[]> {
  return patchOccurrence(id, () => ({ date }));
}

/** The charge does not apply this month: its unpaid occurrence is removed. */
export async function skipPeriod(recurrenceId: string, period: Period): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.recurrences, db.operations, async () => {
    const found = await db.recurrences.get(recurrenceId);
    if (!found) return;
    const rec = completeRecurrence(found);
    await db.recurrences.put({
      ...rec,
      skippedPeriods: [...new Set([...rec.skippedPeriods, period])].sort(),
      updatedAt: nowIso(),
    });
    await db.operations
      .where('recurrenceId')
      .equals(recurrenceId)
      .filter((o) => o.period === period && unpaid(o))
      .delete();
  });
}

/** Puts a skipped month back, or a charge whose import was undone. */
export async function restorePeriod(recurrenceId: string, period: Period): Promise<void> {
  const { operationSchema } = await loadSchemas();
  const { budgetMonthStartDay } = await requireSettings();
  const db = getDb();
  await db.transaction('rw', db.recurrences, db.operations, async () => {
    const found = await db.recurrences.get(recurrenceId);
    if (!found) return;
    const stamp = nowIso();
    const rec = completeRecurrence(found);
    const next = { ...rec, skippedPeriods: rec.skippedPeriods.filter((p) => p !== period) };
    await db.recurrences.put({ ...next, updatedAt: stamp });
    const parsed = parseRRule(rec.rule);
    if (!parsed.ok || !rec.active) return;
    const { start, end } = periodBounds(period, budgetMonthStartDay);
    let first = nextOccurrenceAfter(parsed.rule, rec.dtstart, null);
    while (first !== null && first < start) {
      first = nextOccurrenceAfter(parsed.rule, rec.dtstart, first);
    }
    if (first === null || diffDays(first, end) > 0) return;
    const existing = await db.operations.where('recurrenceId').equals(recurrenceId).toArray();
    const { operations } = generateOccurrences(
      { ...next, nextDate: first },
      end,
      today(),
      budgetMonthStartDay,
      stamp,
      new Set(existing.map((o) => o.recurrenceKey).filter((k): k is string => k !== null)),
    );
    await db.operations.bulkAdd(operations.map((o) => operationSchema.parse(o)));
  });
}

/**
 * Turns a suggestion into a fixed charge. The operation already entered this month
 * becomes its first occurrence, so nothing is counted twice.
 */
export async function acceptSuggestion(suggestion: ChargeSuggestion): Promise<Recurrence> {
  const settings = await requireSettings();
  const current = periodOfDate(today(), settings.budgetMonthStartDay);
  return createCharge(
    {
      name: suggestion.label,
      template: {
        accountId: suggestion.accountId,
        toAccountId: null,
        amountMinor: suggestion.amountMinor,
        currency: settings.currency,
        kind: suggestion.kind,
        categoryId: suggestion.categoryId,
        label: suggestion.label,
        note: '',
        tagIds: [],
      },
      rule: formatRRule(presetRule('monthly')),
      dtstart: periodBounds(current, settings.budgetMonthStartDay).start,
      undated: true,
      variableAmount: false,
      settleAtPeriodEnd: true,
      autoConfirm: false,
      active: true,
    },
    suggestion.currentOperationId ?? undefined,
  );
}
