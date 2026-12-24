import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Copy } from 'lucide-react';
import { addPeriods } from '@/domain/common/civil-date';
import { budgetOverview, effectiveBudget, type BudgetLine } from '@/domain/budgets/budgets';
import { buildCategoryTree, flattenTree } from '@/domain/categories/categories';
import { evaluateAmountExpression } from '@/domain/money/expression';
import { currencyExponent } from '@/domain/money/money';
import type { Category } from '@/domain/model';
import { copyPreviousBudgets, deleteBudget, setBudget } from '@/data';
import { T, useT } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { Badge, Button, Checkbox, ColorSwatch, Gauge, TextInput, toast } from '@/ui';
import { useSwipe } from '../shared/hooks';
import { reportError } from '../shared/actions';
import { useAppData } from '../shared/app-data';
import { MonthHeader } from '../shared/MonthHeader';
import styles from './CapsPage.module.css';

/** Optional spending caps, for the whole month and per category (the envelopes of version 1). */
export function CapsPage(): ReactNode {
  const t = useT();
  const data = useAppData();
  const search = useSearch({ from: '/caps' });
  const navigate = useNavigate({ from: '/caps' });
  const period = search.m ?? data.currentPeriod;
  const setPeriod = (p: string): void =>
    void navigate({ search: { m: p === data.currentPeriod ? undefined : p } });
  const swipe = useSwipe(
    () => setPeriod(addPeriods(period, 1)),
    () => setPeriod(addPeriods(period, -1)),
  );
  const { settings, categories, totals } = data;
  const overview = useMemo(
    () =>
      budgetOverview(
        {
          budgets: data.budgets,
          categories,
          totalsByPeriod: totals,
          autoRenew: settings.budgetAutoRenew,
        },
        period,
      ),
    [data.budgets, categories, totals, settings.budgetAutoRenew, period],
  );
  const tree = useMemo(
    () =>
      flattenTree(buildCategoryTree(categories.filter((c) => c.kind === 'expense' && !c.archived))),
    [categories],
  );
  const lineFor = (id: string | null): BudgetLine | undefined =>
    id === null
      ? (overview.global ?? undefined)
      : overview.categories.find((l) => l.categoryId === id);
  const ownBudgets = data.budgets.filter((b) => b.period === period);
  const hasPrevious = data.budgets.some((b) => b.period < period);

  return (
    <div {...swipe}>
      <MonthHeader
        page="caps.title"
        period={period}
        onChange={setPeriod}
        actions={
          hasPrevious ? (
            <Button
              variant="ghost"
              icon={<Copy />}
              onClick={() => {
                void copyPreviousBudgets(period)
                  .then((n) => toast(t('caps.copied', { count: n }), { tone: 'success' }))
                  .catch((e: unknown) => reportError(e, t));
              }}
            >
              <T id="caps.copyPrevious" />
            </Button>
          ) : null
        }
      />

      <h2 className={styles.title}>
        <T id="caps.title" />
      </h2>
      <p className={styles.intro}>
        <T id="caps.intro" />
      </p>

      <div className={styles.global}>
        <CapRow
          label={t('caps.global')}
          categoryId={null}
          period={period}
          line={lineFor(null)}
          own={ownBudgets.some((b) => b.categoryId === null)}
          rolloverDefault={
            effectiveBudget(data.budgets, period, null, settings.budgetAutoRenew)?.rollover ?? false
          }
        />
      </div>

      <section aria-label={t('caps.byCategory')}>
        <ul className={styles.list} role="list">
          {tree.map((node) => (
            <li key={node.category.id} className={node.depth > 0 ? styles.child : undefined}>
              <CapRow
                category={node.category}
                label={node.category.name}
                categoryId={node.category.id}
                period={period}
                line={lineFor(node.category.id)}
                own={ownBudgets.some((b) => b.categoryId === node.category.id)}
                rolloverDefault={
                  effectiveBudget(data.budgets, period, node.category.id, settings.budgetAutoRenew)
                    ?.rollover ?? false
                }
                spentWithoutBudget={
                  totals.get(period)?.expenseByCategory.get(node.category.id) ?? 0
                }
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function CapRow({
  label,
  category,
  categoryId,
  period,
  line,
  own,
  rolloverDefault,
  spentWithoutBudget = 0,
}: {
  label: string;
  category?: Category;
  categoryId: string | null;
  period: string;
  line: BudgetLine | undefined;
  own: boolean;
  rolloverDefault: boolean;
  spentWithoutBudget?: number;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const { settings } = useAppData();
  const [text, setText] = useState(line ? fmt.amountInput(line.envelopeMinor) : '');
  const [error, setError] = useState(false);
  useEffect(() => {
    setText(line ? fmt.amountInput(line.envelopeMinor) : '');
    setError(false);
  }, [line?.envelopeMinor, period, fmt, line]);

  const save = async (rollover: boolean = line?.rollover ?? rolloverDefault): Promise<void> => {
    try {
      if (text.trim() === '') {
        if (own) await deleteBudget(period, categoryId);
        return;
      }
      const r = evaluateAmountExpression(text, currencyExponent(settings.currency));
      if (!r.ok) {
        setError(true);
        return;
      }
      setError(false);
      const amount = Math.abs(r.minor);
      if (line && amount === line.envelopeMinor && rollover === line.rollover && own) return;
      await setBudget(period, categoryId, amount, rollover);
    } catch (e) {
      reportError(e, t);
    }
  };
  const inputId = `budget-${categoryId ?? 'global'}`;
  const spent = line?.spentMinor ?? spentWithoutBudget;
  return (
    <div className={styles.row}>
      <div className={styles.rowHead}>
        {category ? <ColorSwatch color={category.color} /> : null}
        <label htmlFor={inputId} className={styles.name}>
          {label}
        </label>
        {line?.inherited && line.sourcePeriod ? (
          <Badge>
            <T id="caps.inherited" values={{ month: fmt.period(line.sourcePeriod) }} />
          </Badge>
        ) : null}
        <div className={styles.inputWrap}>
          <TextInput
            id={inputId}
            inputMode="decimal"
            className={styles.input}
            value={text}
            placeholder="0"
            aria-invalid={error || undefined}
            aria-describedby={error ? `${inputId}-error` : undefined}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
            }}
          />
          <span className={styles.currency} aria-hidden="true">
            {settings.currency === 'EUR' ? '€' : settings.currency}
          </span>
        </div>
      </div>
      {error ? (
        <p id={`${inputId}-error`} className={styles.error} role="alert">
          <T id="entry.error.amountInvalid" />
        </p>
      ) : null}
      {line ? (
        <>
          <Gauge
            ratio={line.ratio}
            level={line.level}
            label={t('caps.gauge', { name: label })}
            valueText={t('caps.spentOf', {
              spent: fmt.round(line.spentMinor),
              total: fmt.round(line.availableMinor),
            })}
          />
          <div className={styles.rowFoot}>
            <span>
              <T
                id="caps.spentOf"
                values={{
                  spent: fmt.round(line.spentMinor),
                  total: fmt.round(line.availableMinor),
                }}
              />
            </span>
            <span className={styles.remaining}>
              <T
                id={line.remainingMinor < 0 ? 'caps.overBy' : 'caps.remaining'}
                values={{ amount: fmt.round(Math.abs(line.remainingMinor)) }}
              />
            </span>
          </div>
          <Checkbox
            label={<T id="caps.rollover" />}
            checked={line.rollover}
            onChange={(checked) => void save(checked)}
          />
        </>
      ) : spent > 0 ? (
        <p className={styles.rowFoot}>
          <T id="caps.spent" values={{ amount: fmt.round(spent) }} />
        </p>
      ) : null}
    </div>
  );
}
