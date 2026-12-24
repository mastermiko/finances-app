import { useMemo, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { dailySpending, type MonthOverview } from '@/domain/charges/charges';
import { today, updateSettings } from '@/data';
import { T, useT, type MessageId } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { Button, Dialog, Switch } from '@/ui';
import { reportError } from '../shared/actions';
import { useAppData } from '../shared/app-data';
import styles from './MonthHero.module.css';

/** What is left to spend, and how the month went so far, day by day. */
export function MonthHero({
  overview,
  onAddIncome,
}: {
  readonly overview: MonthOverview;
  readonly onAddIncome: () => void;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const { settings, operations, accounts, currentPeriod } = useAppData();
  const [explaining, setExplaining] = useState(false);
  const { period } = overview;
  const daily = useMemo(
    () => dailySpending(operations, accounts, period, today(), settings.budgetMonthStartDay),
    [operations, accounts, period, settings.budgetMonthStartDay],
  );
  const isCurrent = period === currentPeriod;
  // Without any income the subtraction would show a misleading negative figure.
  const known = overview.incomeMinor > 0 || (settings.carryOver && overview.carryMinor > 0);
  const value = known
    ? overview.remainingMinor
    : overview.chargesMinor > 0
      ? overview.chargesMinor
      : overview.otherMinor;
  const label: MessageId = !known
    ? overview.chargesMinor > 0
      ? 'home.chargesOfMonth'
      : 'home.spentThisMonth'
    : isCurrent
      ? 'home.leftToSpend'
      : period < currentPeriod
        ? 'home.wasLeft'
        : 'home.willBeLeft';
  const perDay =
    known && isCurrent && daily.daysLeft > 0 && value > 0 ? Math.floor(value / daily.daysLeft) : 0;
  // What is left is rounded down on purpose; a total of expenses must stay exact.
  const text = known ? fmt.whole(value) : fmt.round(value);

  return (
    <section className={styles.hero} aria-labelledby="hero-label">
      <div className={styles.top}>
        <h2 id="hero-label" className={styles.label}>
          <T id={label} />
        </h2>
        {known ? (
          <button
            type="button"
            className={styles.explain}
            aria-label={t('home.explain')}
            title={t('home.explain')}
            onClick={() => setExplaining(true)}
          >
            <Info aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <p className={styles.value} data-length={text.length > 9 ? 'long' : undefined}>
        {text}
      </p>
      {known ? (
        <p className={styles.sentence}>
          {!isCurrent ? (
            <T id="home.spentTotal" values={{ amount: fmt.whole(overview.otherMinor) }} />
          ) : value <= 0 ? (
            <T id="home.over" />
          ) : (
            <T id="home.perDay" values={{ days: daily.daysLeft, amount: fmt.whole(perDay) }} />
          )}
        </p>
      ) : (
        <div className={styles.missing}>
          <p>
            <T id="home.noIncome" />
          </p>
          <button type="button" className={styles.heroButton} onClick={onAddIncome}>
            <T id="home.addIncome" />
          </button>
        </div>
      )}
      <DailyBars
        days={daily.days}
        todayIndex={daily.todayIndex}
        future={period > currentPeriod}
        perDay={perDay}
      />

      <Dialog
        open={explaining}
        onClose={() => setExplaining(false)}
        size="sm"
        title={<T id={label} />}
        closeLabel={t('common.close')}
        footer={
          <Button variant="primary" onClick={() => setExplaining(false)}>
            <T id="common.close" />
          </Button>
        }
      >
        <dl className={styles.breakdown}>
          {settings.carryOver ? (
            <Line id="home.part.carry" text={fmt.round(overview.carryMinor)} />
          ) : null}
          <Line id="home.part.income" text={fmt.round(overview.incomeMinor)} />
          <Line id="home.part.charges" text={fmt.round(-overview.chargesMinor)} />
          <Line id="home.part.other" text={fmt.round(-overview.otherMinor)} />
          {overview.savedMinor !== 0 ? (
            <Line id="home.part.saved" text={fmt.round(-overview.savedMinor)} />
          ) : null}
          <Line id={label} text={fmt.round(overview.remainingMinor)} total />
        </dl>
        <Switch
          label={<T id="general.carryOver" />}
          description={<T id="general.carryOverHint" />}
          checked={settings.carryOver}
          onChange={(carryOver) =>
            void updateSettings({ carryOver }).catch((error: unknown) => reportError(error, t))
          }
        />
      </Dialog>
    </section>
  );
}

function Line({
  id,
  text,
  total = false,
}: {
  readonly id: MessageId;
  readonly text: string;
  readonly total?: boolean;
}): ReactNode {
  return (
    <div className={total ? styles.total : undefined}>
      <dt>
        <T id={id} />
      </dt>
      <dd>{text}</dd>
    </div>
  );
}

const CHART_HEIGHT = 92;

function DailyBars({
  days,
  todayIndex,
  future,
  perDay,
}: {
  readonly days: readonly number[];
  readonly todayIndex: number | null;
  readonly future: boolean;
  readonly perDay: number;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const last = future ? -1 : (todayIndex ?? days.length - 1);
  const spent = days.reduce((a, b) => a + b, 0);
  if (spent === 0) return null;
  const max = Math.max(...days);
  // The daily allowance stays visible, unless a single day dwarfs everything.
  const top = Math.max(max, perDay * 1.35);
  const height = (v: number): number => Math.max(3, Math.round((v / top) * CHART_HEIGHT));
  const peak = days.indexOf(max);
  return (
    <figure className={styles.chart}>
      <div
        className={styles.bars}
        role="img"
        aria-label={t('home.chartLabel', {
          total: fmt.round(spent),
          max: fmt.round(max),
          day: peak + 1,
        })}
      >
        {perDay > 0 ? (
          <span className={styles.allowance} style={{ bottom: height(perDay) }}>
            <span>
              <T id="home.allowance" values={{ amount: fmt.whole(perDay) }} />
            </span>
          </span>
        ) : null}
        {days.map((v, i) => (
          <span
            key={i}
            className={styles.bar}
            data-when={i > last ? 'future' : i === todayIndex ? 'today' : undefined}
            style={{ height: i > last ? 3 : height(v) }}
            title={i > last ? undefined : `${i + 1} : ${fmt.round(v)}`}
          />
        ))}
      </div>
      <div className={styles.axis} aria-hidden="true">
        <span>{fmt.day('2026-01-01')}</span>
        {todayIndex !== null && todayIndex > 4 && todayIndex < days.length - 4 ? (
          <span
            className={styles.today}
            style={{ left: `${((todayIndex + 0.5) / days.length) * 100}%` }}
          >
            <T id="home.today" />
          </span>
        ) : null}
        <span>{days.length}</span>
      </div>
    </figure>
  );
}
