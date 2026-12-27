import { describe, expect, it } from 'vitest';
import { account, operation, recurrence } from '@/test/factories';
import type { Operation } from '../model/types';
import {
  dailySpending,
  matchCharge,
  monthCharges,
  monthOverview,
  pickOneOff,
  spendableAccountIds,
  suggestCharges,
} from './charges';

const M = '2026-10';
const main = account({ openingBalanceMinor: 10000 });
const savings = account({ type: 'savings', name: 'Livret', openingBalanceMinor: 500000 });
const accounts = [main, savings];
const rent = recurrence({
  name: 'Loyer',
  template: { accountId: main.id, amountMinor: -52000 },
});
const internet = recurrence({
  name: 'Internet',
  undated: false,
  dtstart: '2026-01-05',
  template: { accountId: main.id, amountMinor: -3000 },
});

const op = (o: Partial<Operation>): Operation =>
  operation({ accountId: main.id, period: M, date: `${M}-10`, ...o });
const occurrence = (rec: typeof rent, o: Partial<Operation> = {}): Operation =>
  op({
    date: null,
    label: rec.name,
    amountMinor: rec.template.amountMinor,
    categoryId: rec.template.categoryId,
    recurrenceId: rec.id,
    recurrenceKey: M,
    status: 'planned',
    ...o,
  });
const salary = op({ kind: 'income', amountMinor: 180000, label: 'Salaire' });

describe('left to spend', () => {
  it('is income − fixed charges − other expenses, whether charges are ticked or not', () => {
    const base = [salary, op({ amountMinor: -41000, label: 'Courses' })];
    const due = monthOverview([...base, occurrence(rent)], accounts, M, false);
    const paid = monthOverview(
      [...base, occurrence(rent, { status: 'cleared' })],
      accounts,
      M,
      false,
    );
    expect(due).toMatchObject({
      incomeMinor: 180000,
      chargesMinor: 52000,
      unpaidMinor: 52000,
      otherMinor: 41000,
      remainingMinor: 87000,
    });
    expect(paid.remainingMinor).toBe(due.remainingMinor);
    expect(paid.unpaidMinor).toBe(0);
  });

  it('adds what was left last month only when asked to, savings excluded', () => {
    const ops = [
      op({ period: '2026-09', date: '2026-09-15', amountMinor: -2500 }),
      op({ kind: 'income', amountMinor: 1000 }),
    ];
    expect(monthOverview(ops, accounts, M, false).remainingMinor).toBe(1000);
    // 100.00 opening − 25.00 in September + 10.00; the 5 000.00 of savings do not count.
    expect(monthOverview(ops, accounts, M, true)).toMatchObject({
      carryMinor: 7500,
      remainingMinor: 8500,
    });
  });

  it('treats money moved to savings as no longer available, between current accounts as neutral', () => {
    const cash = account({ type: 'cash', name: 'Espèces' });
    const all = [main, savings, cash];
    const leg = (accountId: string, amountMinor: number, o: Partial<Operation> = {}) =>
      op({
        kind: 'transfer',
        categoryId: null,
        transferGroupId: rent.id,
        accountId,
        amountMinor,
        ...o,
      });
    const toCash = [leg(main.id, -5000), leg(cash.id, 5000)];
    expect(monthOverview([salary, ...toCash], all, M, false).remainingMinor).toBe(180000);
    const toSavings = [leg(main.id, -20000), leg(savings.id, 20000)];
    expect(monthOverview([salary, ...toSavings], all, M, false)).toMatchObject({
      savedMinor: 20000,
      remainingMinor: 160000,
    });
    const fixed = toSavings.map((o) => ({ ...o, recurrenceId: rent.id }));
    expect(monthOverview([salary, ...fixed], all, M, false)).toMatchObject({
      chargesMinor: 20000,
      savedMinor: 0,
      remainingMinor: 160000,
    });
  });

  it('spends from savings when there is no other account', () => {
    expect([...spendableAccountIds([savings])]).toEqual([savings.id]);
  });

  it('gives one value per day, fixed charges excluded', () => {
    const ops = [
      op({ date: '2026-10-01', amountMinor: -500 }),
      op({ date: '2026-10-01', amountMinor: -700 }),
      op({ date: '2026-09-29', amountMinor: -100 }), // attached to October: first day
      occurrence(internet, { date: '2026-10-05' }),
      op({ date: '2026-10-08', amountMinor: 900 }), // refund: never a negative bar
    ];
    const d = dailySpending(ops, accounts, M, '2026-10-23', 1);
    expect(d.days).toHaveLength(31);
    expect(d.days[0]).toBe(1300);
    expect(d.days[4]).toBe(0);
    expect(d.days[7]).toBe(0);
    expect(d).toMatchObject({ todayIndex: 22, daysLeft: 9 });
    expect(dailySpending(ops, accounts, M, '2026-11-02', 1)).toMatchObject({
      todayIndex: null,
      daysLeft: 0,
    });
  });
});

describe('charges of a month', () => {
  it('lists what is due first, then paid, then skipped, with totals', () => {
    const gym = recurrence({
      name: 'Salle',
      skippedPeriods: [M],
      template: { accountId: main.id, amountMinor: -3500 },
    });
    const month = monthCharges(
      [
        occurrence(rent, { status: 'cleared' }),
        occurrence(internet, { date: '2026-10-05' }),
        op({ date: null, label: 'Mutuelle', amountMinor: -1500 }),
        op({ label: 'Courses' }),
        op({ label: 'Cadeau', amountMinor: -2000, status: 'planned', date: '2026-10-28' }),
        salary,
      ],
      [rent, internet, gym],
      M,
      M,
      1,
    );
    expect(month.charges.map((l) => [l.name, l.state, l.amountMinor])).toEqual([
      ['Internet', 'due', 3000],
      ['Cadeau', 'due', 2000],
      ['Loyer', 'paid', 52000],
      ['Mutuelle', 'paid', 1500],
      ['Salle', 'skipped', 3500],
    ]);
    expect(month).toMatchObject({ totalMinor: 58500, unpaidMinor: 5000, paidCount: 2, income: [] });
  });

  it('shows the charges to come in months not generated yet, yearly ones in their month', () => {
    const tax = recurrence({
      name: 'Taxe',
      rule: 'FREQ=YEARLY;INTERVAL=1',
      dtstart: '2026-02-10',
      undated: false,
      template: { accountId: main.id, amountMinor: -9000 },
    });
    const names = (period: string) =>
      monthCharges([], [rent, tax], period, M, 1).charges.map((l) => [l.name, l.state, l.date]);
    expect(names('2027-01')).toEqual([['Loyer', 'upcoming', null]]);
    expect(names('2027-02')).toEqual([
      ['Taxe', 'upcoming', '2027-02-10'],
      ['Loyer', 'upcoming', null],
    ]);
  });
});

describe('no double counting', () => {
  const recurrences = new Map([rent, internet].map((r) => [r.id, r]));
  const due = [occurrence(rent), occurrence(internet, { date: '2026-10-31' })];
  const candidate = (o: Partial<Operation>) => {
    const c = op(o);
    return matchCharge(c, due, recurrences);
  };

  it('recognises the charge by its name, with a slightly different amount or date', () => {
    expect(candidate({ label: 'PRLV INTERNET FIBRE', amountMinor: -3099 })).toMatchObject({
      strength: 'label',
      operation: { label: 'Internet' },
    });
    expect(
      candidate({
        label: 'Internet',
        amountMinor: -3000,
        period: '2026-11',
        date: '2026-11-02',
      })?.operation.label,
    ).toBe('Internet');
  });

  it('only hints when the amount and the category agree', () => {
    expect(
      candidate({ label: 'VIR SCI', amountMinor: -52000, categoryId: rent.template.categoryId }),
    ).toMatchObject({ strength: 'amount' });
  });

  it('leaves other expenses alone', () => {
    expect(candidate({ label: 'Courses', amountMinor: -3000 })).toBeNull();
    expect(candidate({ label: 'Internet', amountMinor: -12000 })).toBeNull();
    expect(candidate({ label: 'Internet', amountMinor: 3000, kind: 'income' })).toBeNull();
  });
});

describe('suggestions', () => {
  const cat = '0190a0a0-0000-7000-8000-000000000003';
  const monthly = (label: string, amounts: number[], start = 7) =>
    amounts.map((amountMinor, i) => {
      const period = `2026-${String(start + i).padStart(2, '0')}`;
      return op({ label, amountMinor, period, date: `${period}-03`, categoryId: cat });
    });

  it('proposes labels seen once a month, three months in a row, with close amounts', () => {
    const ops = [
      ...monthly('Musique', [-999, -999, -1099]),
      ...monthly('Loyer', [-52000, -52000, -52000]), // already a fixed charge
      ...monthly('Courses', [-1200, -8000, -4500]), // too different
      ...monthly('Café', [-150, -150, -150]),
      op({ label: 'Café', amountMinor: -150, period: '2026-08', date: '2026-08-20' }), // twice a month
      ...monthly('Assurance', [-2000, -2000], 8), // two months only
    ];
    expect(suggestCharges(ops, [rent], M, new Set())).toMatchObject([
      { label: 'Musique', amountMinor: -1099, currentOperationId: null },
    ]);
    expect(suggestCharges(ops, [rent], M, new Set(['expense|musique']))).toEqual([]);
  });

  it('counts this month as the third one', () => {
    const ops = monthly('Loyer', [-55000, -55000, -55000], 8);
    expect(suggestCharges(ops, [], M, new Set())).toMatchObject([
      { label: 'Loyer', amountMinor: -55000, currentOperationId: ops[2]?.id },
    ]);
  });

  it('attaches the operation already entered this month', () => {
    const ops = monthly('Musique', [-999, -999, -999, -999]);
    expect(suggestCharges(ops, [], M, new Set())[0]?.currentOperationId).toBe(ops[3]?.id);
  });
});

describe('line entered by hand that a new charge takes over', () => {
  const charge = { label: 'Internet', amountMinor: -3000, kind: 'expense' } as const;

  it('goes by name when undated or still to pay', () => {
    const undated = op({ label: 'internet ', amountMinor: -2500, date: null });
    const planned = op({ label: 'Internet', amountMinor: -9000, status: 'planned' });
    expect(pickOneOff([op({ label: 'Courses' }), undated], charge)).toBe(undated);
    expect(pickOneOff([planned], charge)).toBe(planned);
  });

  it('is careful with dated purchases', () => {
    const bill = op({ label: 'Internet', amountMinor: -3100 });
    expect(pickOneOff([bill], charge)).toBe(bill);
    expect(pickOneOff([bill, op({ label: 'Internet', amountMinor: -3000 })], charge)).toBeNull();
    expect(pickOneOff([op({ label: 'Internet', amountMinor: -9000 })], charge)).toBeNull();
  });

  it('is never a refund, another kind of line or a transfer', () => {
    expect(
      pickOneOff([op({ label: 'Internet', amountMinor: 3000, date: null })], charge),
    ).toBeNull();
    expect(pickOneOff([op({ label: '', date: null })], { ...charge, label: '' })).toBeNull();
    expect(
      pickOneOff([op({ label: 'Internet', date: null })], { ...charge, kind: 'transfer' }),
    ).toBeNull();
  });
});
