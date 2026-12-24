import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Info } from 'lucide-react';
import { Button, IconButton } from './Button';
import { Dialog } from './Dialog';
import styles from './Display.module.css';

/** Amount already formatted (see `fmt.amount`). A "+" marks what comes in; expenses are plain. */
export function Amount({
  minor,
  formatted,
  kind,
  planned = false,
  className,
}: {
  readonly minor: number;
  readonly formatted: string;
  readonly kind?: 'expense' | 'income' | 'transfer';
  readonly planned?: boolean;
  readonly className?: string | undefined;
}): ReactNode {
  const tone = kind === 'transfer' ? 'transfer' : minor > 0 ? 'income' : 'expense';
  return (
    <span
      className={[styles.amount, styles[tone], planned ? styles.planned : '', className ?? ''].join(
        ' ',
      )}
    >
      {formatted}
    </span>
  );
}

/** Horizontal gauge, exposed as an ARIA meter. `marker` = elapsed share of the month. */
export function Gauge({
  ratio,
  level,
  label,
  valueText,
  marker,
}: {
  readonly ratio: number;
  readonly level: 'ok' | 'warn' | 'over' | 'none';
  readonly label: string;
  readonly valueText: string;
  readonly marker?: number;
}): ReactNode {
  const clamped = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 1;
  return (
    <div
      className={styles.gauge}
      data-level={level}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      aria-valuetext={valueText}
    >
      <div className={styles.gaugeFill} style={{ width: `${clamped * 100}%` }} />
      {marker !== undefined ? (
        <span
          className={styles.gaugeMarker}
          style={{ left: `calc(${Math.min(1, Math.max(0, marker)) * 100}% - 1px)` }}
        />
      ) : null}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  icon,
}: {
  readonly children: ReactNode;
  readonly tone?: 'neutral' | 'accent' | 'warn' | 'danger' | 'ok';
  readonly icon?: ReactNode;
}): ReactNode {
  const toneClass = {
    neutral: '',
    accent: styles.badgeAccent,
    warn: styles.badgeWarn,
    danger: styles.badgeDanger,
    ok: styles.badgeOk,
  }[tone];
  return (
    <span className={[styles.badge, toneClass].join(' ')}>
      {icon}
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  actions,
  centered = false,
  headingLevel = 2,
}: {
  readonly icon?: ReactNode;
  readonly title: ReactNode;
  readonly children?: ReactNode;
  readonly actions?: ReactNode;
  readonly centered?: boolean;
  /** 1 when the empty state is the whole screen (it then carries the page title). */
  readonly headingLevel?: 1 | 2;
}): ReactNode {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <div className={[styles.empty, centered ? styles.emptyCentered : ''].join(' ')}>
      {icon ? <span className={styles.emptyIcon}>{icon}</span> : null}
      <Heading className={styles.emptyTitle}>{title}</Heading>
      {children ? <div className={styles.emptyText}>{children}</div> : null}
      {actions ? <div className={styles.emptyActions}>{actions}</div> : null}
    </div>
  );
}

export function Skeleton({
  width = '100%',
  height = 16,
}: {
  readonly width?: string | number;
  readonly height?: number;
}): ReactNode {
  return <span className={styles.skeleton} style={{ width, height }} aria-hidden="true" />;
}

/** Toggletip: contextual help revealed on click, announced by screen readers. */
export function InfoTip({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: PointerEvent): void => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <span className={styles.tipWrap} ref={wrap}>
      <button
        type="button"
        className={styles.tipButton}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        <Info aria-hidden="true" />
      </button>
      <span id={id} role="status">
        {open ? <span className={styles.tipBubble}>{children}</span> : null}
      </span>
    </span>
  );
}

export function Section({
  title,
  actions,
  children,
  headingLevel = 2,
  id,
  panel = false,
}: {
  readonly title?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly headingLevel?: 2 | 3;
  readonly id?: string;
  readonly panel?: boolean;
}): ReactNode {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const headingId = useId();
  return (
    <section
      className={[styles.section, panel ? styles.panel : ''].join(' ')}
      aria-labelledby={title ? headingId : undefined}
      id={id}
    >
      {title || actions ? (
        <div className={styles.sectionHeader}>
          {title ? (
            <Heading id={headingId} className={styles.sectionTitle}>
              {title}
            </Heading>
          ) : (
            <span />
          )}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export interface MonthTitleProps {
  /** Name of the screen, for screen readers: several screens are titled by their month. */
  readonly page?: string;
  /** Selected month, "YYYY-MM". */
  readonly period: string;
  /** Month of today, marked in the grid. */
  readonly current: string;
  readonly onChange: (period: string) => void;
  readonly format: (period: string) => string;
  /** Short month name alone, for the grid. */
  readonly monthName: (month: number) => string;
  readonly labels: {
    readonly choose: string;
    readonly previous: string;
    readonly next: string;
    readonly previousYear: string;
    readonly nextYear: string;
    readonly today: string;
    readonly close: string;
  };
  readonly headingLevel?: 1 | 2;
}

const shift = (period: string, by: number): string => {
  const index = Number(period.slice(0, 4)) * 12 + Number(period.slice(5)) - 1 + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
};

/** Title of a monthly screen: the month itself, which opens the month picker. */
export function MonthTitle({
  page,
  period,
  current,
  onChange,
  format,
  monthName,
  labels,
  headingLevel = 1,
}: MonthTitleProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(period.slice(0, 4)));
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  const pick = (p: string): void => {
    setOpen(false);
    onChange(p);
  };
  return (
    <div className={styles.month}>
      <Heading className={styles.monthHeading}>
        {page ? <span className="visually-hidden">{page} </span> : null}
        <button
          type="button"
          className={styles.monthButton}
          aria-haspopup="dialog"
          title={labels.choose}
          onClick={() => {
            setYear(Number(period.slice(0, 4)));
            setOpen(true);
          }}
        >
          <span aria-live="polite">{format(period)}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      </Heading>
      <span className={styles.monthArrows}>
        <IconButton
          label={labels.previous}
          icon={<ChevronLeft />}
          onClick={() => onChange(shift(period, -1))}
        />
        <IconButton
          label={labels.next}
          icon={<ChevronRight />}
          onClick={() => onChange(shift(period, 1))}
        />
      </span>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={labels.choose}
        closeLabel={labels.close}
      >
        <div className={styles.monthYear}>
          <IconButton
            label={labels.previousYear}
            icon={<ChevronLeft />}
            onClick={() => setYear((y) => y - 1)}
          />
          <strong aria-live="polite">{year}</strong>
          <IconButton
            label={labels.nextYear}
            icon={<ChevronRight />}
            onClick={() => setYear((y) => y + 1)}
          />
        </div>
        <div className={styles.monthGrid}>
          {Array.from({ length: 12 }, (_, i) => {
            const p = `${year}-${String(i + 1).padStart(2, '0')}`;
            return (
              <button
                key={p}
                type="button"
                className={styles.monthCell}
                aria-pressed={p === period}
                aria-current={p === current ? 'date' : undefined}
                aria-label={format(p)}
                onClick={() => pick(p)}
              >
                {monthName(i + 1)}
              </button>
            );
          })}
        </div>
        <Button block onClick={() => pick(current)}>
          {labels.today}
        </Button>
      </Dialog>
    </div>
  );
}

export { styles as displayStyles };
