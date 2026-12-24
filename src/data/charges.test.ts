/** Fixed charges in the database: ticking, skipping, month end, editing. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { monthOverview, suggestCharges } from '@/domain/charges/charges';
import {
  acceptSuggestion,
  addOperation,
  createAccount,
  dateOccurrence,
  deleteBackupDatabase,
  FinancesDb,
  getDb,
  initialize,
  payOccurrence,
  queries,
  requireSettings,
  restorePeriod,
  runRecurrences,
  saveRecurrence,
  setClock,
  setDb,
  setRecurrenceActive,
  skipPeriod,
  unpayOccurrence,
  type RecurrenceDraft,
} from './index';

let counter = 0;
const at = (day: string): void => setClock(() => new Date(`${day}T09:00:00.000Z`));

beforeEach(async () => {
  counter += 1;
  setDb(new FinancesDb(`charges-${counter}`));
  at('2026-10-23');
  await initialize('2.0.0', 'fr-FR', 'Compte courant');
});
afterEach(async () => {
  await getDb().delete();
  setDb(null);
  setClock(null);
  await deleteBackupDatabase();
});

async function draft(
  name: string,
  amountMinor: number,
  o: Partial<RecurrenceDraft> = {},
): Promise<RecurrenceDraft> {
  const { defaultAccountId } = await requireSettings();
  const cat = (await getDb().categories.toArray()).find((c) => c.name === 'Logement');
  return {
    name,
    template: {
      accountId: defaultAccountId ?? '',
      toAccountId: null,
      amountMinor,
      currency: 'EUR',
      kind: 'expense',
      categoryId: cat?.id ?? null,
      label: name,
      note: '',
      tagIds: [],
    },
    rule: 'FREQ=MONTHLY;INTERVAL=1',
    dtstart: '2026-10-01',
    undated: true,
    variableAmount: false,
    settleAtPeriodEnd: true,
    autoConfirm: false,
    active: true,
    ...o,
  };
}
const create = async (...args: Parameters<typeof draft>) => {
  const rec = await saveRecurrence(await draft(...args));
  await runRecurrences();
  return rec;
};
const occurrences = async (id: string) =>
  (await getDb().operations.where('recurrenceId').equals(id).sortBy('period')).map((o) => [
    o.period,
    o.status,
    o.amountMinor,
    o.date,
  ]);
const occurrence = async (id: string, period: string) => {
  const op = (await getDb().operations.where('recurrenceId').equals(id).toArray()).find(
    (o) => o.period === period,
  );
  if (!op) throw new Error(`${period} missing`);
  return op;
};

describe('fixed charges', () => {
  it('is ticked without a date, which can be added or removed later', async () => {
    const rent = await create('Loyer', -52000);
    const october = await occurrence(rent.id, '2026-10');
    await payOccurrence(october.id);
    expect(await occurrences(rent.id)).toEqual([
      ['2026-10', 'cleared', -52000, null],
      ['2026-11', 'planned', -52000, null],
    ]);
    // Paid a few days late: the charge stays in its month.
    await dateOccurrence(october.id, '2026-11-02');
    expect(await occurrence(rent.id, '2026-10')).toMatchObject({ date: '2026-11-02' });
    await dateOccurrence(october.id, null);
    await unpayOccurrence(october.id);
    expect((await occurrences(rent.id))[0]).toEqual(['2026-10', 'planned', -52000, null]);
  });

  it('counts an unticked fixed amount as paid once the month is over, never a variable one', async () => {
    const rent = await create('Loyer', -52000);
    const power = await create('Électricité', -7000, { variableAmount: true });
    const manual = await create('Cours', -4000, { settleAtPeriodEnd: false });
    at('2026-11-02');
    await runRecurrences();
    expect((await occurrences(rent.id)).map((o) => o.slice(0, 2))).toEqual([
      ['2026-10', 'cleared'],
      ['2026-11', 'planned'],
      ['2026-12', 'planned'],
    ]);
    expect((await occurrences(power.id))[0]?.[1]).toBe('planned');
    expect((await occurrences(manual.id))[0]?.[1]).toBe('planned');
    const october = await occurrence(power.id, '2026-10');
    await payOccurrence(october.id, { amountMinor: -8312 });
    expect((await occurrences(power.id))[0]).toEqual(['2026-10', 'cleared', -8312, null]);
  });

  it('applies a new amount to what is not paid yet', async () => {
    const rent = await create('Loyer', -52000);
    await payOccurrence((await occurrence(rent.id, '2026-10')).id);
    await saveRecurrence({ ...(await draft('Loyer', -54000)), id: rent.id });
    expect(await occurrences(rent.id)).toEqual([
      ['2026-10', 'cleared', -52000, null],
      ['2026-11', 'planned', -54000, null],
    ]);
  });

  it('gets a day of the month without doubling a month already paid', async () => {
    const rent = await create('Loyer', -52000);
    await payOccurrence((await occurrence(rent.id, '2026-10')).id);
    await saveRecurrence({
      ...(await draft('Loyer', -52000, { undated: false, dtstart: '2026-10-05' })),
      id: rent.id,
    });
    await runRecurrences();
    expect(await occurrences(rent.id)).toEqual([
      ['2026-10', 'cleared', -52000, null],
      ['2026-11', 'planned', -52000, '2026-11-05'],
    ]);
  });

  it('does not fill in past months when its schedule changes', async () => {
    const rent = await create('Loyer', -52000);
    await saveRecurrence({
      ...(await draft('Loyer', -52000, { dtstart: '2026-01-01' })),
      id: rent.id,
    });
    await runRecurrences();
    expect((await occurrences(rent.id)).map((o) => o[0])).toEqual(['2026-10', '2026-11']);
  });

  it('skips a month without being deleted, and comes back', async () => {
    const rent = await create('Loyer', -52000);
    await skipPeriod(rent.id, '2026-11');
    await runRecurrences();
    expect((await occurrences(rent.id)).map((o) => o[0])).toEqual(['2026-10']);
    await restorePeriod(rent.id, '2026-11');
    expect((await occurrences(rent.id)).map((o) => o[0])).toEqual(['2026-10', '2026-11']);
    await restorePeriod(rent.id, '2026-11');
    expect(await occurrences(rent.id)).toHaveLength(2);
  });

  it('stops and resumes from the current month', async () => {
    const rent = await create('Loyer', -52000);
    await payOccurrence((await occurrence(rent.id, '2026-10')).id);
    await setRecurrenceActive(rent.id, false);
    expect((await occurrences(rent.id)).map((o) => o[0])).toEqual(['2026-10']);
    at('2027-01-10');
    await runRecurrences();
    expect(await occurrences(rent.id)).toHaveLength(1);
    await setRecurrenceActive(rent.id, true);
    expect((await occurrences(rent.id)).map((o) => o[0])).toEqual([
      '2026-10',
      '2027-01',
      '2027-02',
    ]);
  });

  it('ticks both sides of a fixed transfer to savings', async () => {
    const savings = await createAccount({
      name: 'Livret',
      type: 'savings',
      currency: 'EUR',
      openingBalanceMinor: 0,
      openingDate: null,
    });
    const base = await draft('Épargne', 10000);
    const rec = await saveRecurrence({
      ...base,
      template: { ...base.template, kind: 'transfer', categoryId: null, toAccountId: savings.id },
    });
    await runRecurrences();
    const [leg] = await getDb().operations.where('recurrenceId').equals(rec.id).sortBy('period');
    await payOccurrence(leg?.id ?? '', { amountMinor: 15000 });
    const legs = (await getDb().operations.toArray()).filter((o) => o.period === '2026-10');
    expect(legs.map((o) => [o.status, o.amountMinor]).sort()).toEqual([
      ['cleared', -15000],
      ['cleared', 15000],
    ]);
    const { operations, accounts } = {
      operations: await getDb().operations.toArray(),
      accounts: await getDb().accounts.toArray(),
    };
    expect(monthOverview(operations, accounts, '2026-10', false).chargesMinor).toBe(15000);
  });

  it('turns a habit into a charge without counting this month twice', async () => {
    const { defaultAccountId } = await requireSettings();
    const cat = (await getDb().categories.toArray()).find((c) => c.name === 'Abonnements');
    for (const period of ['2026-07', '2026-08', '2026-09', '2026-10']) {
      await addOperation({
        accountId: defaultAccountId ?? '',
        date: `${period}-03`,
        amountMinor: -999,
        currency: 'EUR',
        kind: 'expense',
        categoryId: cat?.id ?? null,
        label: 'Musique',
      });
    }
    const all = async () => getDb().operations.toArray();
    const [suggestion] = suggestCharges(await all(), [], '2026-10', new Set());
    if (!suggestion) throw new Error('no suggestion');
    const rec = await acceptSuggestion(suggestion);
    expect(await occurrences(rec.id)).toEqual([
      ['2026-10', 'cleared', -999, '2026-10-03'],
      ['2026-11', 'planned', -999, null],
    ]);
    expect(suggestCharges(await all(), await queries.recurrences(), '2026-10', new Set())).toEqual(
      [],
    );
  });
});
