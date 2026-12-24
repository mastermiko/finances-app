/** Safety net around updates: rescue file, backups, tolerant restore, stale tabs. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MigrationError,
  planMigration,
  SCHEMA_VERSION,
  type Migration,
  type RawData,
} from '@/domain/model';
import { parseExportJson, serializeExport } from '@/io/json/export-json';
import { account, category, exportData, operation } from '@/test/factories';
import { rescueExport } from './rescue';
import {
  addOperation,
  backupText,
  createBackup,
  createBackupFrom,
  DB_NAME,
  deleteBackupDatabase,
  FinancesDb,
  getDb,
  initialize,
  listBackups,
  MAX_BACKUPS,
  mustReload,
  readSnapshot,
  requireSettings,
  setClock,
  setDb,
} from './index';

const NOW = new Date('2026-12-24T09:00:00.000Z');

beforeEach(async () => {
  setDb(new FinancesDb());
  setClock(() => NOW);
  await initialize('1.1.0', 'fr-FR', 'Compte courant');
});

afterEach(async () => {
  await getDb().delete();
  setDb(null);
  setClock(null);
  await deleteBackupDatabase();
});

async function addSome(count: number): Promise<void> {
  const settings = await requireSettings();
  const cat = (await getDb().categories.toArray()).find((c) => c.kind === 'expense');
  for (let i = 0; i < count; i += 1) {
    await addOperation({
      accountId: settings.defaultAccountId ?? '',
      date: '2026-12-10',
      amountMinor: -100 * (i + 1),
      currency: 'EUR',
      kind: 'expense',
      categoryId: cat?.id ?? null,
      label: `Achat ${i}`,
    });
  }
}

describe('rescue file', () => {
  it('reads the browser directly and gives a file the app can restore', async () => {
    await addSome(3);
    const before = await readSnapshot();
    const file = await rescueExport('1.1.0', NOW);
    expect(file?.operationCount).toBe(3);
    const parsed = await parseExportJson(file?.text ?? '');
    if (!parsed.ok) throw new Error('unreadable');
    expect(parsed.checksumValid).toBe(true);
    expect(parsed.rejected).toEqual([]);
    expect(new Set(parsed.data.operations.map((o) => o.id))).toEqual(
      new Set(before.operations.map((o) => o.id)),
    );
  });

  it('keeps the format of the data found, even one this version does not know', async () => {
    const meta = await getDb().meta.get('meta');
    await getDb().meta.put({ ...meta!, schemaVersion: SCHEMA_VERSION + 1 });
    const file = await rescueExport('1.1.0', NOW);
    expect(JSON.parse(file?.text ?? '{}')).toMatchObject({ schemaVersion: SCHEMA_VERSION + 1 });
  });

  it('does not create an empty database when there is none', async () => {
    expect(await rescueExport('1.1.0', NOW, 'nowhere')).toBeNull();
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).toContain(DB_NAME);
    expect(names).not.toContain('nowhere');
  });
});

describe('backups', () => {
  it('keeps the backup taken before an update, whatever comes after', async () => {
    await createBackupFrom(await readSnapshot(), 'migration', '1.0.0', 1);
    for (let i = 0; i < MAX_BACKUPS + 3; i += 1) await createBackup('manual', '1.1.0');
    const backups = await listBackups();
    expect(backups.filter((b) => b.reason === 'manual')).toHaveLength(MAX_BACKUPS);
    expect(backups.filter((b) => b.reason === 'migration')).toHaveLength(1);
  });

  it('replaces the backup of a failed attempt instead of piling them up', async () => {
    await createBackupFrom(await readSnapshot(), 'migration', '1.0.0', 1);
    await addSome(2);
    await createBackupFrom(await readSnapshot(), 'migration', '1.0.0', 1);
    const [only, ...others] = await listBackups();
    expect(others).toEqual([]);
    expect(only?.operationCount).toBe(2);
    expect(JSON.parse((await backupText(only!.id)) ?? '{}')).toMatchObject({ schemaVersion: 1 });
  });
});

describe('tolerant restore', () => {
  it('leaves damaged records out and restores the others', async () => {
    const acc = account();
    const cat = category();
    const good = operation({ accountId: acc.id, categoryId: cat.id });
    const bad = operation({ accountId: acc.id, categoryId: cat.id, amountMinor: 0 });
    const data = exportData({ accounts: [acc], categories: [cat], operations: [good, bad] });
    const { text } = await serializeExport(data, '1.0.0', NOW.toISOString());
    const parsed = await parseExportJson(text);
    if (!parsed.ok) throw new Error('unreadable');
    expect(parsed.data.operations.map((o) => o.id)).toEqual([good.id]);
    expect(parsed.rejected).toMatchObject([{ table: 'operations', id: bad.id }]);
  });

  it('still refuses a file that is not a backup', async () => {
    const data = { ...exportData(), settings: { id: 'settings' } } as never;
    const { text } = await serializeExport(data, '1.0.0', NOW.toISOString());
    expect(await parseExportJson(text)).toMatchObject({
      ok: false,
      issue: { code: 'invalidData' },
    });
  });
});

describe('migration plan', () => {
  const step = (migrate: (data: RawData) => RawData): Migration[] => [
    { from: 1, to: 2, description: 'test', migrate },
  ];
  const data = {
    accounts: [{ id: 'a' }],
    operations: [{ id: 'o1', amountMinor: -100 }],
    recurrences: [{ id: 'r1' }, { id: 'r2', extra: true }],
    settings: { id: 'settings' },
  };

  it('lists the changed records only', () => {
    const plan = planMigration(
      data,
      1,
      2,
      step((d) => ({
        ...d,
        recurrences: (d.recurrences as RawData[]).map((r) => ({ ...r, extra: true })),
        settings: { ...(d.settings as RawData), option: false },
      })),
    );
    expect(plan.operationCount).toBe(1);
    expect(plan.changes).toEqual([
      { table: 'recurrences', record: { id: 'r1', extra: true } },
      { table: 'settings', record: { id: 'settings', option: false } },
    ]);
  });

  it.each([
    ['removes a record', (d: RawData) => ({ ...d, accounts: [] })],
    ['swaps a record', (d: RawData) => ({ ...d, accounts: [{ id: 'b' }] })],
    [
      'touches an operation',
      (d: RawData) => ({ ...d, operations: [{ id: 'o1', amountMinor: -101 }] }),
    ],
  ])('refuses a migration that %s', (_name, migrate) => {
    expect(() => planMigration(data, 1, 2, step(migrate))).toThrow(MigrationError);
  });
});

describe('tabs', () => {
  it('reloads a tab only when the other one uses a newer data format', () => {
    expect(mustReload({ type: 'reload', schemaVersion: SCHEMA_VERSION + 1 })).toBe(true);
    expect(mustReload({ type: 'reload', schemaVersion: SCHEMA_VERSION })).toBe(false);
    expect(mustReload({ type: 'update-available' })).toBe(false);
    expect(mustReload(null)).toBe(false);
  });
});
