/** Version 1 → 2 on a real (fake-indexeddb) database: nothing may be lost. */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCHEMA_VERSION, type ExportData, type RawData } from '@/domain/model';
import { monthOverview } from '@/domain/charges/charges';
import { closingBalance } from '@/domain/analytics/totals';
import { parseExportJson } from '@/io/json/export-json';
import * as backups from './backups';
import {
  backupText,
  BootstrapError,
  deleteBackupDatabase,
  FinancesDb,
  getDb,
  initialize,
  listBackups,
  queries,
  readSnapshot,
  setClock,
  setDb,
  type InitializeOptions,
} from './index';

const fixture = (name: string): string =>
  readFileSync(new URL(`../test/fixtures/migrations/${name}.json`, import.meta.url), 'utf8');

type V1Data = Record<string, RawData[]> & { settings: RawData };
const v1 = (name: string): V1Data => (JSON.parse(fixture(name)) as { data: V1Data }).data;

/** Writes data the way version 1 left it. */
async function seedV1(data: V1Data): Promise<void> {
  const db = getDb();
  await db.open();
  await db.transaction('rw', [...db.dataTables, db.meta], async () => {
    for (const table of db.dataTables) {
      if (table.name === 'settings') await table.put(data.settings);
      else await table.bulkAdd(data[table.name] ?? []);
    }
    await db.table('meta').put({
      id: 'meta',
      schemaVersion: 1,
      appVersion: '1.0.0',
      createdAt: '2026-10-23T10:00:00.000Z',
    });
  });
}

const upgrade = (options?: InitializeOptions) =>
  initialize('2.0.0', 'fr-FR', 'Compte courant', options);

/** Every v1 field of every record, unchanged. */
function expectNothingLost(before: V1Data, after: ExportData): void {
  for (const [table, records] of Object.entries(before)) {
    if (!Array.isArray(records)) continue;
    const now = new Map(
      (after[table as keyof ExportData] as unknown as RawData[]).map((r) => [r.id, r]),
    );
    for (const record of records) expect(now.get(record.id)).toMatchObject(record);
  }
  expect(after.settings).toMatchObject(before.settings);
}

let counter = 0;
beforeEach(() => {
  counter += 1;
  setDb(new FinancesDb(`upgrade-${counter}`));
  // Same day as the data: no occurrence to generate, no trash to purge.
  setClock(() => new Date('2026-11-02T09:00:00.000Z'));
});
afterEach(async () => {
  await getDb().delete();
  setDb(null);
  setClock(null);
  await deleteBackupDatabase();
});

describe('upgrade from version 1', () => {
  it.each(['v1-debutant', 'v1-historique'])('keeps everything in %s', async (name) => {
    const before = v1(name);
    await seedV1(before);
    const result = await upgrade();
    expect(result.upgrade).toEqual({
      from: 1,
      operationCount: before.operations?.length,
      skipped: 0,
    });
    const after = await readSnapshot();
    expect(after.operations).toHaveLength(before.operations?.length ?? 0);
    expectNothingLost(before, after);
    expect(await getDb().meta.get('meta')).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      appVersion: '2.0.0',
    });
    // Launching again changes nothing more.
    expect((await upgrade()).upgrade).toBeNull();
    expect(await readSnapshot()).toEqual(after);
  });

  it('keeps 50 000 operations untouched', async () => {
    const before = v1('v1-historique');
    const model = before.operations?.[0] ?? {};
    before.operations = Array.from({ length: 50_000 }, (_, i) => ({
      ...model,
      id: `01920000-0000-7000-8000-${i.toString(16).padStart(12, '0')}`,
      amountMinor: -(i + 1),
    }));
    await seedV1(before);
    const put = vi.spyOn(getDb().operations, 'put');
    const bulkPut = vi.spyOn(getDb().operations, 'bulkPut');
    expect((await upgrade()).upgrade?.operationCount).toBe(50_000);
    expect(put).not.toHaveBeenCalled();
    expect(bulkPut).not.toHaveBeenCalled();
    const sum = (await getDb().operations.toArray()).reduce((s, o) => s + o.amountMinor, 0);
    expect(sum).toBe(-(50_000 * 50_001) / 2);
  }, 60_000);

  it('keeps the envelopes displayed for those who had some, the carried balance for the others', async () => {
    await seedV1(v1('v1-historique'));
    await upgrade();
    expect(await queries.settings()).toMatchObject({ showCaps: true, carryOver: false });
    await getDb().delete();
    setDb(new FinancesDb(`upgrade-${counter}-b`));
    await seedV1(v1('v1-debutant'));
    await upgrade();
    expect(await queries.settings()).toMatchObject({ showCaps: false, carryOver: true });
    // Same figure as on the version 1 dashboard.
    const { operations, accounts } = await readSnapshot();
    expect(monthOverview(operations, accounts, '2026-11', true).remainingMinor).toBe(
      closingBalance(operations, accounts, '2026-11'),
    );
  });

  it('never settles by itself a recurrence created in version 1', async () => {
    await seedV1(v1('v1-historique'));
    await upgrade();
    const recurrences = await queries.recurrences();
    expect(recurrences.every((r) => !r.settleAtPeriodEnd && !r.variableAmount)).toBe(true);
  });

  it('stores a backup in the old format first, which version 2 can restore', async () => {
    const before = v1('v1-historique');
    await seedV1(before);
    await upgrade();
    const [backup] = await listBackups();
    expect(backup).toMatchObject({ reason: 'migration', schemaVersion: 1 });
    const parsed = await parseExportJson((await backupText(backup?.id ?? '')) ?? '');
    if (!parsed.ok) throw new Error('unreadable');
    expect(parsed).toMatchObject({ checksumValid: true, migrated: true, rejected: [] });
    expectNothingLost(before, parsed.data);
  });
});

describe('upgrade that goes wrong', () => {
  it('leaves everything in version 1 when interrupted, then succeeds at the next launch', async () => {
    const before = v1('v1-historique');
    await seedV1(before);
    const db = getDb();
    const raw = async () =>
      Promise.all([...db.dataTables, db.meta].map(async (t) => [t.name, await t.toArray()]));
    const untouched = await raw();
    // The very last write fails, as if the tab had been closed.
    const put = vi.spyOn(db.meta, 'put').mockRejectedValueOnce(new Error('closed'));
    await expect(upgrade()).rejects.toMatchObject({ code: 'migrationFailed' });
    put.mockRestore();
    expect(await raw()).toEqual(untouched);
    expect((await upgrade()).upgrade?.operationCount).toBe(before.operations?.length);
    expect(await listBackups()).toHaveLength(1);
  });

  it('waits when the device is full, and continues once the user has a file', async () => {
    await seedV1(v1('v1-debutant'));
    const full = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    vi.spyOn(backups, 'createBackupFrom').mockRejectedValue(full);
    const failure = await upgrade().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(BootstrapError);
    expect(failure).toMatchObject({ code: 'backupFailed' });
    expect(await getDb().meta.get('meta')).toMatchObject({ schemaVersion: 1 });
    expect((await upgrade({ skipBackup: true })).upgrade?.operationCount).toBe(3);
  });

  it('works around a damaged record: it stays as it was and is reported', async () => {
    const before = v1('v1-historique');
    const [damaged] = before.recurrences ?? [];
    if (!damaged) throw new Error('fixture');
    damaged.rule = '';
    before.operations?.push({ id: 'damaged', amountMinor: 'abc', period: '2026-10' });
    await seedV1(before);
    expect((await upgrade()).upgrade).toMatchObject({
      skipped: 1,
      operationCount: before.operations?.length,
    });
    expect(await getDb().recurrences.get(damaged.id as string)).toEqual(damaged);
    expect(await getDb().operations.get('damaged')).toMatchObject({ amountMinor: 'abc' });
    // Read back with the options off instead of missing.
    const read = (await queries.recurrences()).find((r) => r.id === damaged.id);
    expect(read).toMatchObject({ skippedPeriods: [], variableAmount: false });
  });

  it('is done by one tab only when two of them start together', async () => {
    await seedV1(v1('v1-debutant'));
    const results = await Promise.all([upgrade(), upgrade()]);
    expect(results.filter((r) => r.upgrade !== null)).toHaveLength(1);
  });
});

describe('version 1 files', () => {
  it.each(['v1-debutant', 'v1-historique'])('%s.json can be imported', async (name) => {
    const parsed = await parseExportJson(fixture(name));
    if (!parsed.ok) throw new Error('unreadable');
    expect(parsed).toMatchObject({ checksumValid: true, migrated: true, rejected: [] });
    expectNothingLost(v1(name), parsed.data);
  });
});
