import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import {
  CalendarCheck2,
  ChartNoAxesColumn,
  House,
  List,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { preloadSchemas } from '@/data';
import { T, useT } from '@/i18n';
import { Toaster } from '@/ui';
import { useUi } from '@/features/shared/ui-store';
import styles from './Layout.module.css';
import { UpdateBanner } from './UpdateBanner';

const loadEntrySheet = () => import('@/features/entry/EntrySheet');
/** The entry sheet is a separate chunk, prefetched once the first screen is displayed. */
const EntrySheet = lazy(() => loadEntrySheet().then((m) => ({ default: m.EntrySheet })));

/** Keyboard shortcut opening the entry sheet (a key name, not translatable text). */
const NEW_ENTRY_KEY = 'N';

/** On phones: two screens, the add button, two screens. Settings open from the home page. */
const NAV = [
  { to: '/', label: 'nav.dashboard', icon: House },
  { to: '/operations', label: 'nav.operations', icon: List },
  { to: '/charges', label: 'nav.charges', icon: CalendarCheck2 },
  { to: '/analytics', label: 'nav.analytics', icon: ChartNoAxesColumn },
  { to: '/settings', label: 'nav.settings', icon: SlidersHorizontal },
] as const;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function Layout(): ReactNode {
  const t = useT();
  const openEntry = useUi((s) => s.openEntry);
  const entryOpen = useUi((s) => s.entry !== null);
  /** Month being looked at: a new operation is entered there. */
  const month = useRouterState({
    select: (s) => (s.location.search as { m?: string; from?: string }).m,
  });
  const addHere = useCallback(
    () => openEntry(month ? { period: month } : undefined),
    [openEntry, month],
  );
  // Mounted on first use, then kept (dialog state and closing animation).
  const [entryMounted, setEntryMounted] = useState(false);
  if (entryOpen && !entryMounted) setEntryMounted(true);

  // Prefetch what a first entry needs (form chunk, validation) when the browser is idle.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEntrySheet().catch(() => undefined);
      preloadSchemas();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  // Keyboard shortcut N: new operation from any screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (
        e.key.toUpperCase() !== NEW_ENTRY_KEY ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        isTyping(e.target)
      )
        return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      addHere();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [addHere]);

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        <T id="a11y.skipToContent" />
      </a>
      <div className={styles.shell}>
        <nav className={styles.nav} aria-label={t('nav.label')}>
          <p className={styles.brand}>
            <T id="app.name" />
          </p>
          <ul className={styles.navList}>
            {NAV.map(({ to, label, icon: Icon }) => (
              <li key={to} className={to === '/settings' ? styles.wideOnly : undefined}>
                <Link
                  to={to}
                  className={styles.navLink}
                  activeOptions={{ exact: to === '/', includeSearch: false }}
                >
                  <Icon aria-hidden="true" />
                  <span className={styles.navLabel}>
                    <T id={label} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className={styles.add}
            onClick={addHere}
            aria-keyshortcuts={NEW_ENTRY_KEY}
            aria-label={t('entry.new')}
          >
            <Plus aria-hidden="true" />
            <span className={styles.addText} data-key={NEW_ENTRY_KEY}>
              <T id="entry.add" />
            </span>
          </button>
        </nav>
        <main id="main" className={styles.main} tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      {entryMounted ? (
        <Suspense fallback={null}>
          <EntrySheet />
        </Suspense>
      ) : null}
      <UpdateBanner />
      <Toaster closeLabel={t('common.close')} regionLabel={t('a11y.notifications')} />
    </>
  );
}

export function PageHeader({
  title,
  actions,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}): ReactNode {
  return (
    <header className={styles.pageHeader}>
      <h1 className={styles.pageTitle}>{title}</h1>
      {children}
      {actions ? <div className={styles.pageActions}>{actions}</div> : null}
    </header>
  );
}

export { styles as layoutStyles };
