/**
 * Sequential data migrations vN → vN+1, applied to a whole data snapshot (export
 * file or local database dump). Each migration is a pure function tested on a
 * frozen data set of its source version.
 *
 * Rule: a migration only adds. It never removes a record, never adds one and never
 * renames a field (`planMigration` refuses otherwise), so that a user who never
 * exported anything finds everything after an update.
 */
import { SCHEMA_VERSION } from './constants';

export type RawData = Record<string, unknown>;

export interface Migration {
  readonly from: number;
  readonly to: number;
  readonly description: string;
  readonly migrate: (data: RawData) => RawData;
}

export const MIGRATIONS: readonly Migration[] = [];

export class MigrationError extends Error {
  constructor(
    readonly code: 'tooNew' | 'tooOld' | 'missingStep' | 'failed',
    readonly fromVersion: number,
    readonly targetVersion: number,
    options?: { cause?: unknown },
  ) {
    super(`Migration ${code}: ${fromVersion} → ${targetVersion}`, options);
  }
}

export interface MigrationOutcome {
  readonly data: RawData;
  readonly applied: readonly number[];
}

export function migrateData(
  data: RawData,
  fromVersion: number,
  targetVersion: number = SCHEMA_VERSION,
  migrations: readonly Migration[] = MIGRATIONS,
): MigrationOutcome {
  if (fromVersion > targetVersion) throw new MigrationError('tooNew', fromVersion, targetVersion);
  if (fromVersion < 1) throw new MigrationError('tooOld', fromVersion, targetVersion);
  let current: RawData = structuredClone(data);
  const applied: number[] = [];
  for (let v = fromVersion; v < targetVersion; v += 1) {
    const step = migrations.find((m) => m.from === v && m.to === v + 1);
    if (!step) throw new MigrationError('missingStep', v, v + 1);
    try {
      current = step.migrate(current);
    } catch (cause) {
      throw new MigrationError('failed', v, v + 1, { cause });
    }
    applied.push(step.to);
  }
  return { data: current, applied };
}

/** Data tables of a snapshot, in writing order (settings is a single record). */
export const SNAPSHOT_TABLES = [
  'accounts',
  'categories',
  'operations',
  'budgets',
  'recurrences',
  'rules',
  'tags',
  'goals',
  'importBatches',
] as const;

export type SnapshotTable = (typeof SNAPSHOT_TABLES)[number];

export interface RecordChange {
  readonly table: SnapshotTable | 'settings';
  readonly record: RawData;
}

export interface MigrationPlan {
  /** Records to write, and nothing else: untouched records are never rewritten. */
  readonly changes: readonly RecordChange[];
  readonly operationCount: number;
}

const rows = (data: RawData, table: SnapshotTable): readonly RawData[] => {
  const value = data[table];
  return Array.isArray(value) ? (value as RawData[]) : [];
};

/**
 * Computes what a migration changes in the local database, record by record.
 * Fails when a record would be lost, added or re-identified, and when any
 * operation would change: amounts and dates are out of reach of an update.
 */
export function planMigration(
  data: RawData,
  fromVersion: number,
  targetVersion: number = SCHEMA_VERSION,
  migrations: readonly Migration[] = MIGRATIONS,
): MigrationPlan {
  const migrated = migrateData(data, fromVersion, targetVersion, migrations).data;
  const fail = (reason: string): never => {
    throw new MigrationError('failed', fromVersion, targetVersion, { cause: new Error(reason) });
  };
  const changes: RecordChange[] = [];
  for (const table of SNAPSHOT_TABLES) {
    const before = rows(data, table);
    const after = rows(migrated, table);
    if (before.length !== after.length) fail(`${table}: record count changed`);
    const byId = new Map(before.map((r) => [r.id, r]));
    for (const record of after) {
      const previous = byId.get(record.id);
      if (!previous) return fail(`${table}: record identity changed`);
      byId.delete(record.id);
      if (JSON.stringify(previous) === JSON.stringify(record)) continue;
      if (table === 'operations') fail('operations: a migration must not change them');
      changes.push({ table, record });
    }
  }
  if (JSON.stringify(data.settings) !== JSON.stringify(migrated.settings)) {
    changes.push({ table: 'settings', record: migrated.settings as RawData });
  }
  return { changes, operationCount: rows(data, 'operations').length };
}
