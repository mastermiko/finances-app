/**
 * Coordination between the tabs of the app. Version 1.0.0 already reloads on a
 * `reload` message, whatever its content: sending one before a migration is what
 * keeps an old tab from writing old-format data afterwards.
 */
import { SCHEMA_VERSION } from '@/domain/model';

export const TAB_CHANNEL = 'finances-app';

export interface TabMessage {
  readonly type?: 'update-available' | 'reload';
  readonly schemaVersion?: number;
}

/** Asks the tabs running an older data format to reload. */
export function reloadOlderTabs(): void {
  if (!('BroadcastChannel' in globalThis)) return;
  const channel = new BroadcastChannel(TAB_CHANNEL);
  channel.postMessage({ type: 'reload', schemaVersion: SCHEMA_VERSION } satisfies TabMessage);
  channel.close();
}

/** True when this tab runs an older data format than the sender of the message. */
export function mustReload(message: TabMessage | null | undefined): boolean {
  return message?.type === 'reload' && (message.schemaVersion ?? 0) > SCHEMA_VERSION;
}

/** Runs `task` in one tab at a time (Web Locks), so two tabs never migrate together. */
export async function withMigrationLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) return task();
  let result: T | undefined;
  await locks.request('finances-migration', async () => {
    result = await task();
  });
  return result as T;
}
