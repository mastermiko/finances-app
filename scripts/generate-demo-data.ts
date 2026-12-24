/**
 * Generates fictional data sets in the export format:
 *   docs/demo/finances-demo.json        ~18 months of a fictional budget
 *   e2e/.data/perf-50000.json        50 000 operations for the volume tests
 * Deterministic (seeded PRNG); nothing comes from real data.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  addPeriods,
  formatYmd,
  daysInMonth,
  parsePeriod,
  periodOfDate,
} from '../src/domain/common/civil-date';
import {
  createDefaultAccount,
  createDefaultCategories,
  createDefaultSettings,
  type ExportData,
  type Operation,
  type Recurrence,
} from '../src/domain/model';
import { serializeExport } from '../src/io/json/export-json';

let seed = 42;
const random = (): number => {
  seed = (seed * 1664525 + 1013904223) % 2 ** 32;
  return seed / 2 ** 32;
};
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
let counter = 0;
const id = (): string => {
  counter += 1;
  const hex = counter.toString(16).padStart(12, '0');
  return `01900000-0000-7000-8000-${hex}`;
};

const NOW = '2026-10-23T10:00:00.000Z';

export function generate(months: number, perMonth: number, endPeriod = '2026-10'): ExportData {
  const settings = createDefaultSettings(NOW);
  const account = {
    ...createDefaultAccount('Compte courant', 'EUR', NOW),
    id: id(),
    openingBalanceMinor: 25000,
  };
  const categories = createDefaultCategories('fr-FR', NOW).map((c) => ({ ...c, id: id() }));
  const cat = (name: string): string => categories.find((c) => c.name === name)?.id ?? '';
  const variable: [string, string, number, number][] = [
    ['Alimentation', 'Courses', 1500, 6000],
    ['Alimentation', 'Café', 120, 350],
    ['Alimentation', 'Boulangerie', 110, 600],
    ['Alimentation', 'Cantine', 330, 330],
    ['Transport', 'Essence', 2500, 6000],
    ['Transport', 'Parking', 150, 400],
    ['Transport', 'Tram', 170, 170],
    ['Loisirs', 'Cinéma', 800, 1200],
    ['Loisirs', 'Sport', 900, 1500],
    ['Loisirs', 'Concert', 2500, 6000],
    ['Santé', 'Pharmacie', 500, 2500],
  ];
  const operations: Operation[] = [];
  const start = addPeriods(endPeriod, -(months - 1));
  // Name, category, amount in cents, variable.
  const fixed: [string, string, number, boolean][] = [
    ['Salaire', 'Revenu', 132000, false],
    ['Loyer', 'Logement', -42000, false],
    ['Électricité', 'Logement', -5200, true],
    ['Abonnement musique', 'Abonnements', -1399, false],
    ['Téléphone', 'Abonnements', -1299, false],
  ];
  const recurrences: Recurrence[] = fixed.map(([name, category, amountMinor, variableAmount]) => ({
    id: id(),
    name,
    template: {
      accountId: account.id,
      toAccountId: null,
      amountMinor,
      currency: 'EUR',
      kind: amountMinor > 0 ? 'income' : 'expense',
      categoryId: cat(category),
      label: name,
      note: '',
      tagIds: [],
    },
    rule: 'FREQ=MONTHLY;INTERVAL=1',
    dtstart: `${start}-01`,
    undated: true,
    variableAmount,
    skippedPeriods: [],
    settleAtPeriodEnd: !variableAmount,
    nextDate: `${addPeriods(endPeriod, 1)}-01`,
    autoConfirm: false,
    active: true,
    createdAt: NOW,
    updatedAt: NOW,
  }));
  for (let m = 0; m < months; m += 1) {
    const period = addPeriods(start, m);
    const { y, m: month } = parsePeriod(period);
    const push = (
      o: Partial<Operation> & Pick<Operation, 'amountMinor' | 'categoryId' | 'kind' | 'label'>,
    ): void => {
      operations.push({
        id: id(),
        accountId: account.id,
        date: null,
        period,
        currency: 'EUR',
        amountExpression: null,
        note: '',
        tagIds: [],
        status: 'cleared',
        recurrenceId: null,
        recurrenceKey: null,
        transferGroupId: null,
        importBatchId: null,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
        ...o,
      });
    };
    for (const rec of recurrences) {
      const t = rec.template;
      push({
        amountMinor: rec.variableAmount
          ? Math.round(t.amountMinor * (0.8 + random() * 0.4))
          : t.amountMinor,
        categoryId: t.categoryId,
        kind: t.kind,
        label: t.label,
        // This month's bill is still to come.
        status: rec.variableAmount && period === endPeriod ? 'planned' : 'cleared',
        recurrenceId: rec.id,
        recurrenceKey: period,
      });
    }
    for (let i = 0; i < perMonth; i += 1) {
      const [category, label, min, max] = pick(variable);
      const day = 1 + Math.floor(random() * daysInMonth(y, month));
      const date = formatYmd({ y, m: month, d: day });
      push({
        amountMinor: -(min + Math.floor(random() * (max - min + 1))),
        categoryId: cat(category),
        kind: 'expense',
        label,
        date,
        period: periodOfDate(date, 1),
      });
    }
  }
  return {
    accounts: [account],
    categories,
    operations,
    budgets: [],
    recurrences,
    rules: [],
    tags: [],
    goals: [],
    importBatches: [],
    settings: { ...settings, defaultAccountId: account.id },
  };
}

const demo = await serializeExport(generate(18, 30), '2.0.0', NOW);
mkdirSync('docs/demo', { recursive: true });
writeFileSync('docs/demo/finances-demo.json', demo.text);
console.log(`docs/demo/finances-demo.json: ${demo.envelope.data.operations.length} operations`);

if (process.argv.includes('--perf')) {
  const perf = await serializeExport(generate(600, 80), '2.0.0', NOW);
  mkdirSync('e2e/.data', { recursive: true });
  writeFileSync('e2e/.data/perf-50000.json', perf.text);
  console.log(
    `e2e/.data/perf-50000.json: ${perf.envelope.data.operations.length} operations, ${(perf.text.length / 1e6).toFixed(1)} MB`,
  );
}
