/**
 * Example data for a first look at the app: a fictional budget over four months.
 * What was added is remembered, so that removing the examples leaves everything the
 * user entered meanwhile.
 */
import { addPeriods, daysInMonth, periodBounds, periodOfDate } from '@/domain/common/civil-date';
import type { Operation } from '@/domain/model';
import { buildOperation } from '@/domain/operations/operations';
import { nowIso, today } from './clock';
import { getDb } from './db';
import { runRecurrences, saveRecurrence } from './repositories/charges';
import { kvDelete, kvGet, kvSet } from './repositories/entities';
import { requireSettings } from './repositories/settings';
import { loadSchemas } from './schemas-loader';

export const EXAMPLES_KEY = 'examples';

interface ExamplesRecord {
  readonly operationIds: readonly string[];
  readonly recurrenceIds: readonly string[];
}

/** Slot of the default categories, in creation order. */
const [HOUSING, TRANSPORT, FOOD, LEISURE, SUBSCRIPTIONS, HEALTH, , INCOME] = [
  0, 1, 2, 3, 4, 5, 6, 7,
];

/** Label key, category slot, amount in cents, days of the month. */
const SPENDING: readonly (readonly [string, number, number, readonly number[]])[] = [
  ['groceries', FOOD, 4870, [2, 9, 16, 23]],
  ['bakery', FOOD, 420, [4, 11, 20, 27]],
  ['restaurant', LEISURE, 3200, [7, 21]],
  ['cinema', LEISURE, 1150, [13]],
  ['fuel', TRANSPORT, 5200, [6, 24]],
  ['pharmacy', HEALTH, 1840, [15]],
];

export type ExampleLabel =
  | 'groceries'
  | 'bakery'
  | 'restaurant'
  | 'cinema'
  | 'fuel'
  | 'pharmacy'
  | 'salary'
  | 'rent'
  | 'internet'
  | 'power'
  | 'phone'
  | 'gym';

export async function addExamples(labels: Readonly<Record<ExampleLabel, string>>): Promise<void> {
  const { operationSchema } = await loadSchemas();
  const settings = await requireSettings();
  const db = getDb();
  const startDay = settings.budgetMonthStartDay;
  const accountId = settings.defaultAccountId ?? '';
  const categories = await db.categories.orderBy('order').toArray();
  const category = (slot: number): string => categories[slot]?.id ?? categories[0]?.id ?? '';
  const day = today();
  const current = periodOfDate(day, startDay);
  const stamp = nowIso();

  const operations: Operation[] = [];
  for (let back = 3; back >= 0; back -= 1) {
    const [y = 0, m = 1] = addPeriods(current, -back).split('-').map(Number);
    for (const [label, slot, cents, days] of SPENDING) {
      // Not a monthly habit: it would be suggested as a fixed charge.
      if (label === 'cinema' && back === 2) continue;
      days.forEach((d, i) => {
        const date = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, daysInMonth(y, m))).padStart(2, '0')}`;
        if (date > day) return;
        // Steady but not identical from one time to the next.
        const amount = Math.round((cents * (90 + ((d * 7 + back * 11 + i * 5) % 24))) / 100);
        operations.push(
          operationSchema.parse(
            buildOperation(
              {
                accountId,
                date,
                amountMinor: -amount,
                currency: settings.currency,
                kind: 'expense',
                categoryId: category(slot),
                label: labels[label as ExampleLabel],
              },
              startDay,
              stamp,
            ),
          ),
        );
      });
    }
  }

  const recurrenceIds: string[] = [];
  const charges: readonly (readonly [ExampleLabel, number, number, boolean])[] = [
    ['salary', INCOME, 185000, false],
    ['rent', HOUSING, -62000, false],
    ['internet', SUBSCRIPTIONS, -2999, false],
    ['phone', SUBSCRIPTIONS, -1299, false],
    ['gym', LEISURE, -2990, false],
    ['power', HOUSING, -7000, true],
  ];
  for (const [label, slot, amountMinor, variable] of charges) {
    const rec = await saveRecurrence({
      name: labels[label],
      template: {
        accountId,
        toAccountId: null,
        amountMinor,
        currency: settings.currency,
        kind: amountMinor > 0 ? 'income' : 'expense',
        categoryId: category(slot),
        label: labels[label],
        note: '',
        tagIds: [],
      },
      rule: 'FREQ=MONTHLY;INTERVAL=1',
      dtstart: periodBounds(addPeriods(current, -3), startDay).start,
      undated: true,
      variableAmount: variable,
      settleAtPeriodEnd: !variable,
      autoConfirm: false,
      active: true,
    });
    recurrenceIds.push(rec.id);
  }
  await db.operations.bulkAdd(operations);
  await runRecurrences();
  // Past months are paid, and so is what usually falls at the start of this one.
  await db.operations
    .where('recurrenceId')
    .anyOf(recurrenceIds)
    .filter(
      (o) =>
        o.period < current ||
        (o.period === current && (o.kind === 'income' || o.label === labels.rent)),
    )
    .modify({ status: 'cleared' });
  await kvSet(EXAMPLES_KEY, {
    operationIds: operations.map((o) => o.id),
    recurrenceIds,
  } satisfies ExamplesRecord);
}

/** Removes the examples and nothing else. */
export async function removeExamples(): Promise<void> {
  const db = getDb();
  const added = await kvGet<ExamplesRecord>(EXAMPLES_KEY);
  if (added) {
    await db.transaction('rw', db.operations, db.recurrences, async () => {
      await db.operations.bulkDelete([...added.operationIds]);
      await db.operations
        .where('recurrenceId')
        .anyOf([...added.recurrenceIds])
        .delete();
      await db.recurrences.bulkDelete([...added.recurrenceIds]);
    });
  }
  await kvDelete(EXAMPLES_KEY);
}
