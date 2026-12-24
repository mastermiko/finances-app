import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { DatabaseBackup, HardDrive, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { addPeriods } from '@/domain/common/civil-date';
import { accountBalances } from '@/domain/analytics/totals';
import { goalProgress } from '@/domain/analytics/series';
import { budgetOverview } from '@/domain/budgets/budgets';
import { indexById, rootCategoryId } from '@/domain/categories/categories';
import { monthCharges, monthOverview } from '@/domain/charges/charges';
import {
  EXAMPLES_KEY,
  isStorageCritical,
  now,
  queries,
  removeExamples,
  storageStatus,
  today,
  type StorageStatus,
} from '@/data';
import { T, useT } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { Button, ColorSwatch, Gauge, Section, toast } from '@/ui';
import { ChargeList } from '../charges/ChargeList';
import type { ChargeRequest } from '../charges/ChargeSheet';
import { reportError } from '../shared/actions';
import { useSwipe } from '../shared/hooks';
import { MonthHeader } from '../shared/MonthHeader';
import { useUi } from '../shared/ui-store';
import { useAppData } from '../shared/app-data';
import { useRenderMeasure } from '../shared/perf';
import { MonthHero } from './MonthHero';
import { Welcome } from './Welcome';
import styles from './DashboardPage.module.css';

// Neither is on the first screen of a regular launch.
const ChargeSheet = lazy(() =>
  import('../charges/ChargeSheet').then((m) => ({ default: m.ChargeSheet })),
);

/** Charges listed on the home page before "see all". */
const DUE_LIMIT = 5;

export function DashboardPage(): ReactNode {
  useRenderMeasure('finances:dashboard');
  const t = useT();
  const fmt = useFormat();
  const data = useAppData();
  const search = useSearch({ from: '/' });
  const navigate = useNavigate({ from: '/' });
  const openEntry = useUi((s) => s.openEntry);
  const { settings, operations, accounts, categories, recurrences, totals, currentPeriod } = data;
  const period = search.m ?? currentPeriod;
  const setPeriod = (p: string): void =>
    void navigate({ search: (prev) => ({ ...prev, m: p === currentPeriod ? undefined : p }) });
  const swipe = useSwipe(
    () => setPeriod(addPeriods(period, 1)),
    () => setPeriod(addPeriods(period, -1)),
  );
  const [request, setRequest] = useState<ChargeRequest | null>(null);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  useEffect(() => {
    void storageStatus().then(setStorage);
  }, []);
  // PWA shortcut "?new=1"
  useEffect(() => {
    if (search.new) {
      openEntry();
      void navigate({ search: (prev) => ({ ...prev, new: undefined }), replace: true });
    }
  }, [search.new, openEntry, navigate]);

  const overview = useMemo(
    () => monthOverview(operations, accounts, period, settings.carryOver),
    [operations, accounts, period, settings.carryOver],
  );
  const month = useMemo(
    () =>
      monthCharges(operations, recurrences, period, currentPeriod, settings.budgetMonthStartDay),
    [operations, recurrences, period, currentPeriod, settings.budgetMonthStartDay],
  );
  const caps = useMemo(
    () =>
      settings.showCaps
        ? budgetOverview(
            {
              budgets: data.budgets,
              categories,
              totalsByPeriod: totals,
              autoRenew: settings.budgetAutoRenew,
            },
            period,
          )
        : null,
    [settings.showCaps, settings.budgetAutoRenew, data.budgets, categories, totals, period],
  );
  const spending = useMemo(() => {
    const byId = indexById(categories);
    const roots = new Map<string, number>();
    for (const [id, amount] of overview.otherByCategory) {
      const root = id === '' ? '' : rootCategoryId(id, byId);
      roots.set(root, (roots.get(root) ?? 0) + amount);
    }
    return [...roots.entries()].sort((a, b) => b[1] - a[1]);
  }, [overview, categories]);
  const balances = useMemo(() => accountBalances(operations, accounts), [operations, accounts]);

  if (operations.length === 0 && recurrences.length === 0 && data.importBatches.length === 0) {
    return <Welcome />;
  }

  const due = month.charges.filter((l) => l.state === 'due' || l.state === 'upcoming');
  const capLines = caps ? [...(caps.global ? [caps.global] : []), ...caps.categories] : [];
  const activeGoals = data.goals.filter((g) => !g.archived);
  const shownAccounts = accounts.filter((a) => !a.archived);
  const balanceTotal = shownAccounts.reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);

  const lastBackup = settings.lastBackupAt;
  const backupAgeDays = lastBackup
    ? Math.floor((now().getTime() - Date.parse(lastBackup)) / 86_400_000)
    : null;
  // Never exported: remind after a week of use, not from the first minute.
  const oldest = operations.reduce((min, o) => (o.createdAt < min ? o.createdAt : min), '9999');
  const usedForDays =
    oldest === '9999' ? 0 : Math.floor((now().getTime() - Date.parse(oldest)) / 86_400_000);
  const backupDue =
    settings.backupReminderDays > 0 &&
    (backupAgeDays === null ? usedForDays >= 7 : backupAgeDays >= settings.backupReminderDays);

  return (
    <div className={styles.page} {...swipe}>
      <MonthHeader
        page="nav.dashboard"
        period={period}
        onChange={setPeriod}
        actions={
          <Link to="/settings" className={styles.settings} aria-label={t('nav.settings')}>
            <SlidersHorizontal aria-hidden="true" />
          </Link>
        }
      />

      <ExamplesNotice />

      <div className={styles.columns}>
        <div className={styles.column}>
          <MonthHero overview={overview} onAddIncome={() => setRequest({ kind: 'income' })} />

          <section className={styles.block} aria-labelledby="home-due">
            <div className={styles.heading}>
              <h2 id="home-due">
                <T id={due.length > 0 ? 'home.toPay' : 'home.charges'} />
              </h2>
              {due.length > 0 ? <span>{fmt.round(month.unpaidMinor)}</span> : null}
            </div>
            {due.length > 0 ? (
              <ChargeList
                lines={due.slice(0, DUE_LIMIT)}
                label={t('home.toPay')}
                onEdit={(line) => setRequest({ recurrence: line.recurrence, line })}
              />
            ) : (
              <p className={styles.muted}>
                <T id={month.charges.length > 0 ? 'home.allPaid' : 'home.noCharges'} />
              </p>
            )}
            {due.length > DUE_LIMIT || due.length === 0 ? (
              <Link
                to="/charges"
                search={{ m: period === currentPeriod ? undefined : period }}
                className={styles.more}
              >
                {due.length > DUE_LIMIT ? (
                  <T id="home.moreCharges" values={{ count: due.length - DUE_LIMIT }} />
                ) : (
                  <T id={month.charges.length > 0 ? 'home.seeCharges' : 'home.addCharges'} />
                )}
              </Link>
            ) : null}
          </section>

          {storage && isStorageCritical(storage) ? (
            <p className={styles.notice} data-tone="danger">
              <HardDrive aria-hidden="true" />
              <span>
                <T
                  id="dashboard.alert.storage"
                  values={{ percent: fmt.percent(storage.ratio ?? 0) }}
                />
              </span>
            </p>
          ) : null}

          {backupDue ? (
            <div className={styles.notice}>
              <DatabaseBackup aria-hidden="true" />
              <span>
                {backupAgeDays === null ? (
                  <T id="dashboard.alert.noBackup" />
                ) : (
                  <T id="dashboard.alert.oldBackup" values={{ days: backupAgeDays }} />
                )}
              </span>
              <Button
                size="sm"
                onClick={() => void import('../io/export-actions').then((m) => m.exportJson(t))}
              >
                <T id="dashboard.alert.exportNow" />
              </Button>
            </div>
          ) : null}
        </div>

        <div className={styles.column}>
          <section className={styles.block} aria-labelledby="home-spent">
            <div className={styles.heading}>
              <h2 id="home-spent">
                <T id="home.byCategory" />
              </h2>
              <span>{fmt.round(overview.otherMinor)}</span>
            </div>
            {spending.length === 0 ? (
              <p className={styles.muted}>
                <T id="dashboard.noExpense" />
              </p>
            ) : (
              <>
                <div className={styles.stack} aria-hidden="true">
                  {spending
                    .filter(([, amount]) => amount > 0)
                    .map(([id, amount]) => (
                      <span key={id} style={{ flexGrow: amount }}>
                        <ColorSwatch color={data.categoriesById.get(id)?.color ?? '#7c86a6'} />
                      </span>
                    ))}
                </div>
                <ul className={styles.legend} role="list">
                  {spending.map(([id, amount]) => {
                    const category = data.categoriesById.get(id);
                    return (
                      <li key={id}>
                        <Link
                          to="/operations"
                          search={{ preset: 'month', from: period, cat: id || undefined }}
                        >
                          <ColorSwatch color={category?.color ?? '#7c86a6'} />
                          <span>{category?.name ?? t('category.none')}</span>
                          <span className={styles.legendAmount}>{fmt.round(amount)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          {settings.showCaps ? (
            <Section
              title={<T id="caps.title" />}
              actions={
                <Link
                  to="/caps"
                  search={{ m: period === currentPeriod ? undefined : period }}
                  className={styles.more}
                >
                  <T id="caps.edit" />
                </Link>
              }
            >
              {capLines.length === 0 ? (
                <p className={styles.muted}>
                  <T id="caps.empty" />
                </p>
              ) : (
                <ul className={styles.gauges} role="list">
                  {capLines.map((line) => {
                    const name = line.categoryId
                      ? (data.categoriesById.get(line.categoryId)?.name ?? '')
                      : t('caps.global');
                    const over = line.remainingMinor < 0;
                    return (
                      <li key={line.categoryId ?? 'global'}>
                        <span className={styles.gaugeTop}>
                          <span>{name}</span>
                          <span className={over ? styles.over : undefined}>
                            {over ? <TriangleAlert aria-hidden="true" /> : null}
                            <T
                              id={over ? 'caps.over' : 'caps.left'}
                              values={{
                                amount: fmt.round(Math.abs(line.remainingMinor)),
                                total: fmt.round(line.availableMinor),
                              }}
                            />
                          </span>
                        </span>
                        <Gauge
                          ratio={line.ratio}
                          level={line.level}
                          label={t('caps.gauge', { name })}
                          valueText={t('caps.spentOf', {
                            spent: fmt.round(line.spentMinor),
                            total: fmt.round(line.availableMinor),
                          })}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          ) : null}

          {activeGoals.length > 0 ? (
            <Section title={<T id="dashboard.goals" />}>
              <ul className={styles.gauges} role="list">
                {activeGoals.map((goal) => {
                  const p = goalProgress(goal, balances, today(), accounts);
                  return (
                    <li key={goal.id}>
                      <span className={styles.gaugeTop}>
                        <span>{goal.name}</span>
                        <span>
                          {p.reached ? (
                            <T id="goals.reached" />
                          ) : (
                            <T
                              id="home.goalOf"
                              values={{
                                amount: fmt.round(p.currentMinor),
                                total: fmt.round(goal.targetMinor),
                              }}
                            />
                          )}
                        </span>
                      </span>
                      <Gauge
                        ratio={p.ratio}
                        level="ok"
                        label={goal.name}
                        valueText={fmt.percent(p.ratio)}
                      />
                      {!p.reached && p.monthlyEffortMinor !== null ? (
                        <span className={styles.muted}>
                          <T
                            id="goals.effort"
                            values={{
                              amount: fmt.money(p.monthlyEffortMinor, { sign: 'never' }),
                              months: p.monthsLeft ?? 0,
                            }}
                          />
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : null}

          <section className={styles.block} aria-labelledby="home-accounts">
            <div className={styles.heading}>
              <h2 id="home-accounts">
                <T id="dashboard.accounts" />
              </h2>
              <span>{fmt.round(balanceTotal)}</span>
            </div>
            {shownAccounts.length > 1 ? (
              <ul className={styles.accounts} role="list">
                {shownAccounts.map((a) => (
                  <li key={a.id}>
                    <span>{a.name}</span>
                    <span>{fmt.round(balances.get(a.id) ?? 0)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      </div>

      {request ? (
        <Suspense fallback={null}>
          <ChargeSheet request={request} period={period} onClose={() => setRequest(null)} />
        </Suspense>
      ) : null}
    </div>
  );
}

/** While the example data is there: say so, and take it away in one tap. */
function ExamplesNotice(): ReactNode {
  const t = useT();
  const examples = useLiveQuery(() => queries.kv(EXAMPLES_KEY), []);
  if (!examples) return null;
  return (
    <div className={[styles.notice, styles.examples].join(' ')}>
      <span>
        <T id="examples.notice" />
      </span>
      <Button
        size="sm"
        onClick={() =>
          void removeExamples()
            .then(() => toast(t('examples.removed'), { tone: 'success' }))
            .catch((error: unknown) => reportError(error, t))
        }
      >
        <T id="examples.remove" />
      </Button>
    </div>
  );
}
