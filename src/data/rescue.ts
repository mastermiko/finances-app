/**
 * Emergency export: reads IndexedDB directly, without Dexie, without validation
 * and without migration, so that data can be downloaded whatever prevented the app
 * from starting. The file is a regular JSON backup in the format of the data found.
 */
import { EXPORT_FORMAT, SNAPSHOT_TABLES } from '@/domain/model';
import { canonicalJson, sha256Hex } from '@/io/checksum';
import { DB_NAME } from './db';

export interface RescueFile {
  readonly text: string;
  readonly fileName: string;
  readonly operationCount: number;
}

function openExisting(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    let missing = false;
    request.onupgradeneeded = () => {
      // No such database: do not create an empty one.
      missing = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      if (missing) resolve(null);
      else reject(request.error ?? new Error('IndexedDB'));
    };
  });
}

function readAll(db: IDBDatabase, stores: readonly string[]): Promise<Record<string, unknown[]>> {
  return new Promise((resolve, reject) => {
    const present = stores.filter((s) => db.objectStoreNames.contains(s));
    const out: Record<string, unknown[]> = {};
    if (present.length === 0) {
      resolve(out);
      return;
    }
    const tx = db.transaction(present, 'readonly');
    for (const store of present) {
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => {
        out[store] = request.result as unknown[];
      };
    }
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB'));
  });
}

/** Null when this browser holds no data. */
export async function rescueExport(
  appVersion: string,
  now: Date,
  dbName: string = DB_NAME,
): Promise<RescueFile | null> {
  const db = await openExisting(dbName);
  if (!db) return null;
  try {
    const stores = await readAll(db, [...SNAPSHOT_TABLES, 'settings', 'meta']);
    const meta = stores.meta?.[0] as { schemaVersion?: number } | undefined;
    const data: Record<string, unknown> = {};
    for (const table of SNAPSHOT_TABLES) data[table] = stores[table] ?? [];
    data.settings = stores.settings?.[0] ?? null;
    const operationCount = (data.operations as unknown[]).length;
    const envelope = {
      format: EXPORT_FORMAT,
      schemaVersion: meta?.schemaVersion ?? 1,
      appVersion,
      exportedAt: now.toISOString(),
      checksum: `sha256-${await sha256Hex(canonicalJson(data))}`,
      data,
    };
    return {
      text: JSON.stringify(envelope),
      fileName: `finances_secours_${now.toISOString().slice(0, 10)}.json`,
      operationCount,
    };
  } finally {
    db.close();
  }
}
