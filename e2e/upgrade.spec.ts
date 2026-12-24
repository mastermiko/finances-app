import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { trackPageErrors } from './helpers';

/**
 * Someone who used version 1 and never exported anything opens version 2: every record
 * must still be there. The database is written the way version 1 left it, by hand and
 * without the application, then the application is opened on top of it.
 */
interface V1Export {
  readonly data: Record<string, unknown>;
}

const STORES: Readonly<Record<string, string>> = {
  operations:
    'id, period, date, categoryId, accountId, [period+categoryId], updatedAt, importBatchId, transferGroupId, recurrenceId, deletedAt, *tagIds',
  categories: 'id, parentId, order',
  budgets: 'id, period, categoryId, [period+categoryId]',
  accounts: 'id, order',
  importBatches: 'id, importedAt',
  settings: 'id',
  meta: 'id',
  recurrences: 'id, nextDate',
  rules: 'id, priority',
  tags: 'id, name',
  goals: 'id',
  kv: 'key',
};

async function seedVersion1(page: Page, data: Record<string, unknown>): Promise<void> {
  // Same origin, without starting the application.
  await page.goto('robots.txt');
  await page.evaluate(
    ([stores, records]) =>
      new Promise<void>((resolve, reject) => {
        // Dexie stores its version 1 as 10.
        const request = indexedDB.open('finances', 10);
        request.onupgradeneeded = () => {
          for (const [name, definition] of Object.entries(stores)) {
            const [key = 'id', ...indexes] = definition.split(', ');
            const store = request.result.createObjectStore(name, { keyPath: key });
            for (const index of indexes) {
              if (index.startsWith('[')) {
                store.createIndex(index, index.slice(1, -1).split('+'));
              } else {
                const path = index.replace('*', '');
                store.createIndex(path, path, { multiEntry: index.startsWith('*') });
              }
            }
          }
        };
        request.onerror = () => reject(new Error(String(request.error)));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(Object.keys(stores), 'readwrite');
          for (const [name, value] of Object.entries(records)) {
            for (const record of Array.isArray(value) ? value : [value]) {
              tx.objectStore(name).put(record);
            }
          }
          tx.objectStore('meta').put({
            id: 'meta',
            schemaVersion: 1,
            appVersion: '1.0.0',
            createdAt: '2026-10-23T10:00:00.000Z',
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(new Error(String(tx.error)));
        };
      }),
    [STORES, data] as const,
  );
}

for (const name of ['v1-debutant', 'v1-historique']) {
  test(`de la version 1 à la version 2 sans rien perdre (${name})`, async ({ page }) => {
    const before = (
      JSON.parse(readFileSync(`src/test/fixtures/migrations/${name}.json`, 'utf8')) as V1Export
    ).data;
    await page.clock.setFixedTime(new Date('2026-11-02T10:00:00+01:00'));
    await seedVersion1(page, before);
    const errors = trackPageErrors(page);
    await page.goto('#/');
    await expect(page.getByText(/Mise à jour terminée/)).toBeVisible();
    await page.getByRole('button', { name: 'Fermer' }).click();

    await page.goto('#/settings/data');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exporter la sauvegarde (JSON)' }).click();
    const after = JSON.parse(readFileSync(await (await download).path(), 'utf8')) as V1Export & {
      schemaVersion: number;
    };
    expect(after.schemaVersion).toBe(2);
    let compared = 0;
    for (const [table, value] of Object.entries(before)) {
      if (!Array.isArray(value)) continue;
      const now = new Map((after.data[table] as { id: string }[]).map((r) => [r.id, r]));
      for (const record of value as { id: string }[]) {
        expect(now.get(record.id), `${table} ${record.id}`).toMatchObject(record);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(8);

    // The copy made before the upgrade stays available, and nothing is announced twice.
    await page.goto('#/settings/backups');
    await expect(page.getByText(/Avant mise à jour/).first()).toBeVisible();
    await page.reload();
    await expect(page.locator('#main')).toBeVisible();
    await expect(page.getByText(/Mise à jour terminée/)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
