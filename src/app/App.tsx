import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { RouterProvider } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { SCHEMA_VERSION, type AppLocale } from '@/domain/model';
import {
  BootstrapError,
  detectLocale,
  getSettings,
  initialize,
  logError,
  queries,
  requestPersistence,
  runRecurrences,
  type InitializeOptions,
} from '@/data';
import { FormatProvider, I18nProvider, loadCatalog } from '@/i18n';
import { Skeleton } from '@/ui';
import { DataProvider } from '@/features/shared/app-data';
import { BootError, type BootErrorCode } from './BootError';
import styles from './Layout.module.css';
import { ErrorBoundary } from './ErrorBoundary';
import { createAppRouter, type AppRouter } from './router';
import { useUpgradeNotice } from './upgrade-notice';

const APP_VERSION = __APP_VERSION__;

type Boot = { state: 'loading' } | { state: 'ready' } | { state: 'error'; code: BootErrorCode };

export function Loading(): ReactNode {
  return (
    <div className={styles.main} aria-busy="true">
      <Skeleton height={48} width="40%" />
      <div style={{ height: 24 }} />
      <Skeleton height={140} />
      <div style={{ height: 24 }} />
      <Skeleton height={64} />
    </div>
  );
}

/** Applies theme and language to <html>. */
function useDocumentSettings(locale: AppLocale, theme: string): void {
  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale.slice(0, 2);
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [locale, theme]);
}

export function Shell({ router: injected }: { router?: AppRouter }): ReactNode {
  const settings = useLiveQuery(queries.settings);
  const meta = useLiveQuery(queries.meta);
  const locale: AppLocale = settings?.locale ?? 'fr-FR';
  useDocumentSettings(locale, settings?.theme ?? 'system');
  const router = useMemo(() => injected ?? createAppRouter(), [injected]);
  // Recurring operations: generate again when the app comes back to the foreground.
  useEffect(() => {
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void runRecurrences().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  // Another tab upgraded the data: this one must stop writing in the old format.
  if (meta && meta.schemaVersion > SCHEMA_VERSION) return <BootError code="dataTooNew" />;
  return (
    <I18nProvider locale={locale}>
      <FormatProvider
        value={{
          currency: settings?.currency ?? 'EUR',
          dateFormat: settings?.dateFormat ?? 'locale',
        }}
      >
        <DataProvider fallback={<Loading />}>
          <RouterProvider router={router} />
        </DataProvider>
      </FormatProvider>
    </I18nProvider>
  );
}

async function start(options: InitializeOptions): Promise<void> {
  const detected = detectLocale(navigator.languages ?? [navigator.language]);
  // Catalogue and database open in parallel (getSettings opens IndexedDB).
  const [messages, stored] = await Promise.all([loadCatalog(detected), getSettings()]);
  const result = await initialize(APP_VERSION, detected, messages['account.default'], options);
  // Load the chosen language before the first render (no flash of French).
  if (stored && stored.locale !== detected) await loadCatalog(stored.locale);
  if (result.upgrade) useUpgradeNotice.getState().show(result.upgrade);
  if (result.firstLaunch) void requestPersistence();
}

export function App(): ReactNode {
  const [boot, setBoot] = useState<Boot>({ state: 'loading' });
  const launch = useCallback((options: InitializeOptions = {}): void => {
    start(options)
      .then(() => setBoot({ state: 'ready' }))
      .catch((error: unknown) => {
        void logError(error, 'bootstrap', APP_VERSION);
        setBoot({
          state: 'error',
          code: error instanceof BootstrapError ? error.code : 'unavailable',
        });
      });
  }, []);
  useEffect(() => launch(), [launch]);

  if (boot.state === 'loading') return <Loading />;
  if (boot.state === 'error') {
    return (
      <BootError
        code={boot.code}
        onContinue={() => {
          setBoot({ state: 'loading' });
          launch({ skipBackup: true });
        }}
      />
    );
  }
  return (
    <ErrorBoundary>
      <Shell />
    </ErrorBoundary>
  );
}
