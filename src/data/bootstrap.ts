/**
 * Start-up sequence: open the database, create the initial records on first
 * launch, run pending data migrations (with backup and rollback), purge the
 * trash and generate recurring operations.
 */
import {
  SCHEMA_VERSION,
  createDefaultAccount,
  createDefaultCategories,
  createDefaultSettings,
  createMeta,
  planMigration,
  type AppLocale,
} from '@/domain/model';
import { loadSchemas } from './schemas-loader';
import { getDb } from './db';
import { nowIso } from './clock';
import { purgeTrash } from './repositories/operations';
import { runRecurrences } from './repositories/charges';
import { readSnapshot } from './repositories/snapshot';
import { reloadOlderTabs, withMigrationLock } from './tabs';

export interface BootstrapResult {
  readonly firstLaunch: boolean;
  /** Set when this launch upgraded the data written by a previous version. */
  readonly upgrade: UpgradeReport | null;
  readonly purged: number;
  readonly generated: number;
}

export type BootstrapErrorCode = 'dataTooNew' | 'migrationFailed' | 'backupFailed';

export interface InitializeOptions {
  /** Upgrade without the local backup: only once the user has downloaded a file. */
  readonly skipBackup?: boolean;
}

export class BootstrapError extends Error {
  constructor(
    readonly code: BootstrapErrorCode,
    options?: { cause?: unknown },
  ) {
    super(code, options);
  }
}

export function detectLocale(languages: readonly string[]): AppLocale {
  return languages.some((l) => l.toLowerCase().startsWith('fr')) || languages.length === 0
    ? 'fr-FR'
    : 'en-GB';
}

export async function initialize(
  appVersion: string,
  preferredLocale: AppLocale,
  defaultAccountName: string,
  options: InitializeOptions = {},
): Promise<BootstrapResult> {
  const db = getDb();
  await db.open();
  const stamp = nowIso();
  let firstLaunch = false;
  await db.transaction('rw', [db.meta, db.settings, db.accounts, db.categories], async () => {
    const meta = await db.meta.get('meta');
    if (!meta) {
      firstLaunch = (await db.settings.count()) === 0;
      await db.meta.put(createMeta(appVersion, stamp));
    }
    let settings = await db.settings.get('settings');
    if (!settings) {
      settings = createDefaultSettings(stamp, preferredLocale);
      await db.settings.put(settings);
    }
    if ((await db.accounts.count()) === 0) {
      const account = createDefaultAccount(defaultAccountName, settings.currency, stamp);
      await db.accounts.add(account);
      await db.settings.put({ ...settings, defaultAccountId: account.id, updatedAt: stamp });
    }
    if (firstLaunch && (await db.categories.count()) === 0) {
      await db.categories.bulkAdd(createDefaultCategories(settings.locale, stamp));
    }
  });

  const upgrade = await migrateIfNeeded(appVersion, options);
  const purged = await purgeTrash();
  const generated = await runRecurrences();
  return { firstLaunch, upgrade, purged, generated };
}

/** Records written by a migration, by table, checked with the entity schemas first. */
interface UpgradeReport {
  readonly from: number;
  readonly operationCount: number;
  /** Records left exactly as they were because their upgraded form was not valid. */
  readonly skipped: number;
}

/**
 * Upgrades the local database to the current data format.
 *
 * 1. Tabs still running the previous version are asked to reload, and only one tab
 *    migrates (Web Locks).
 * 2. A backup in the old format is stored apart; it is never purged automatically.
 * 3. In ONE transaction: read, compute the changed records, write them together with
 *    the new version number. Operations are never written. Any failure or
 *    interruption leaves the database as it was, version number included.
 */
async function migrateIfNeeded(
  appVersion: string,
  options: InitializeOptions,
): Promise<UpgradeReport | null> {
  const db = getDb();
  const current = await db.meta.get('meta');
  if (!current) return null;
  if (current.schemaVersion > SCHEMA_VERSION) throw new BootstrapError('dataTooNew');
  if (current.schemaVersion === SCHEMA_VERSION) {
    if (current.appVersion !== appVersion) await db.meta.put({ ...current, appVersion });
    return null;
  }
  return withMigrationLock(async () => {
    const meta = await db.meta.get('meta');
    // Another tab did it while this one was waiting.
    if (!meta || meta.schemaVersion >= SCHEMA_VERSION) return null;
    const from = meta.schemaVersion;
    reloadOlderTabs();
    // Rare path: load validation and backup code only when a migration is due.
    const [schemas, { createBackupFrom }] = await Promise.all([loadSchemas(), import('./backups')]);
    if (!options.skipBackup) {
      try {
        await createBackupFrom(await readSnapshot(), 'migration', meta.appVersion, from);
      } catch (cause) {
        throw new BootstrapError('backupFailed', { cause });
      }
    }
    try {
      return await db.transaction('rw', [...db.dataTables, db.meta], async () => {
        // Browsers without Web Locks: another tab may have finished in the meantime.
        const latest = await db.meta.get('meta');
        if (!latest || latest.schemaVersion >= SCHEMA_VERSION) return null;
        const snapshot = await readSnapshot();
        const plan = planMigration(snapshot, from);
        let skipped = 0;
        for (const { table, record } of plan.changes) {
          const shape = schemas.exportDataSchema.shape;
          const schema = table === 'settings' ? shape.settings : shape[table].element;
          const checked = schema.safeParse(record);
          if (checked.success) await db.table(table).put(checked.data);
          else skipped += 1;
        }
        if ((await db.operations.count()) !== plan.operationCount) {
          throw new Error('Operation count changed during the upgrade');
        }
        await db.meta.put({ ...meta, schemaVersion: SCHEMA_VERSION, appVersion });
        return { from, operationCount: plan.operationCount, skipped };
      });
    } catch (cause) {
      throw new BootstrapError(isQuotaError(cause) ? 'backupFailed' : 'migrationFailed', {
        cause,
      });
    }
  });
}

/** Full storage: the browser reports it directly or wrapped by Dexie. */
function isQuotaError(error: unknown): boolean {
  for (let e = error as { name?: string; inner?: unknown } | undefined, depth = 0; e; depth += 1) {
    if (e.name === 'QuotaExceededError') return true;
    if (depth > 4) return false;
    e = e.inner as typeof e;
  }
  return false;
}
