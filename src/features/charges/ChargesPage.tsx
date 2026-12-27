import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { monthCharges, suggestCharges, type ChargeSuggestion } from '@/domain/charges/charges';
import { labelKey } from '@/domain/common/text';
import { evaluateAmountExpression } from '@/domain/money/expression';
import { currencyExponent } from '@/domain/money/money';
import { buildLabelIndex } from '@/domain/operations/operations';
import { addPeriods, periodBounds } from '@/domain/common/civil-date';
import { acceptSuggestion, createCharge, kvSet, queries } from '@/data';
import { T, useT } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { Button, Section, TextInput, toast } from '@/ui';
import { reportError } from '../shared/actions';
import { useAppData } from '../shared/app-data';
import { MonthHeader } from '../shared/MonthHeader';
import { ChargeList } from './ChargeList';
import { ChargeSheet, type ChargeRequest } from './ChargeSheet';
import styles from './ChargesPage.module.css';

const DISMISSED_KEY = 'dismissedChargeSuggestions';

export function ChargesPage(): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const data = useAppData();
  const { settings, operations, recurrences, currentPeriod } = data;
  const search = useSearch({ from: '/charges' });
  const navigate = useNavigate({ from: '/charges' });
  const period = search.m ?? currentPeriod;
  const [editing, setEditing] = useState(false);
  const [request, setRequest] = useState<ChargeRequest | null>(null);
  const month = useMemo(
    () =>
      monthCharges(operations, recurrences, period, currentPeriod, settings.budgetMonthStartDay),
    [operations, recurrences, period, currentPeriod, settings.budgetMonthStartDay],
  );
  const stopped = recurrences.filter((r) => !r.active);
  const dismissed = useLiveQuery(() => queries.kv(DISMISSED_KEY), []);
  const suggestions = useMemo(() => {
    if (period !== currentPeriod) return [];
    const keys = Array.isArray(dismissed?.value) ? (dismissed.value as string[]) : [];
    return suggestCharges(operations, recurrences, currentPeriod, new Set(keys)).slice(0, 5);
  }, [period, currentPeriod, operations, recurrences, dismissed]);
  const late = operations.filter(
    (o) =>
      o.status === 'planned' &&
      (o.recurrenceId !== null || o.date === null) &&
      o.period < currentPeriod &&
      (o.kind !== 'transfer' || o.amountMinor < 0),
  );
  const paid = month.totalMinor - month.unpaidMinor;
  const anything = month.charges.length + month.income.length > 0;

  return (
    <div className={styles.page}>
      <MonthHeader
        page="charges.title"
        period={period}
        onChange={(p) =>
          void navigate({ search: { m: p === currentPeriod ? undefined : p }, replace: true })
        }
        actions={
          anything ? (
            <Button variant="ghost" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
              <T id={editing ? 'charges.editDone' : 'charges.editMode'} />
            </Button>
          ) : null
        }
      />

      {month.charges.length > 0 ? (
        <div className={styles.summary}>
          <p>
            <strong>{fmt.round(month.unpaidMinor)}</strong>{' '}
            <T id="charges.toPayOf" values={{ total: fmt.round(month.totalMinor) }} />
          </p>
          <div
            className={styles.progress}
            role="img"
            aria-label={t('charges.paidOf', {
              paid: fmt.round(paid),
              total: fmt.round(month.totalMinor),
            })}
          >
            <span
              style={{ width: `${month.totalMinor > 0 ? (paid / month.totalMinor) * 100 : 0}%` }}
            />
          </div>
        </div>
      ) : (
        <p className={styles.intro}>
          <T id="charges.intro" />
        </p>
      )}

      {late.length > 0 && period === currentPeriod ? (
        <p className={styles.late}>
          <T id="charges.late" values={{ count: late.length }} />{' '}
          <button
            type="button"
            className={styles.link}
            onClick={() =>
              void navigate({ search: { m: late.map((o) => o.period).sort()[0] }, replace: true })
            }
          >
            <T id="charges.lateSee" />
          </button>
        </p>
      ) : null}

      <div>
        <ChargeList
          lines={month.charges}
          label={t('charges.title')}
          editing={editing}
          onEdit={(line) => setRequest({ recurrence: line.recurrence, line })}
        />
        <QuickAdd period={period} onDetails={setRequest} />
      </div>

      {suggestions.length > 0 ? (
        <Suggestions
          items={suggestions}
          onDismiss={(key) => {
            const keys = Array.isArray(dismissed?.value) ? (dismissed.value as string[]) : [];
            void kvSet(DISMISSED_KEY, [...new Set([...keys, key])].slice(-200));
          }}
        />
      ) : null}

      <Section title={<T id="charges.incomeTitle" />}>
        {month.income.length > 0 ? (
          <ChargeList
            lines={month.income}
            label={t('charges.incomeTitle')}
            editing={editing}
            onEdit={(line) => setRequest({ recurrence: line.recurrence, line })}
          />
        ) : (
          <p className={styles.muted}>
            <T id="charges.incomeEmpty" />
          </p>
        )}
        <div>
          <Button icon={<Plus />} onClick={() => setRequest({ kind: 'income' })}>
            <T id="charges.addIncome" />
          </Button>
        </div>
      </Section>

      {stopped.length > 0 ? (
        <Section title={<T id="charges.stoppedTitle" />}>
          <ul className={styles.stopped} role="list">
            {stopped.map((rec) => (
              <li key={rec.id}>
                <button type="button" onClick={() => setRequest({ recurrence: rec })}>
                  <span>{rec.name}</span>
                  <span>{fmt.round(Math.abs(rec.template.amountMinor))}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <ChargeSheet request={request} period={period} onClose={() => setRequest(null)} />
    </div>
  );
}

/**
 * Name, amount, done: the category is the one this name usually has. When there is
 * none, the form opens to choose it.
 */
function QuickAdd({
  period,
  onDetails,
}: {
  readonly period: string;
  readonly onDetails: (request: ChargeRequest) => void;
}): ReactNode {
  const t = useT();
  const { settings, operations, categoriesById, currentPeriod, defaultAccountId } = useAppData();
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');

  const submit = async (): Promise<void> => {
    const label = name.trim();
    const amount = evaluateAmountExpression(amountText, currencyExponent(settings.currency));
    const from = addPeriods(currentPeriod, -24);
    const habit = buildLabelIndex(operations.filter((o) => o.period >= from)).find(
      (s) => s.key === labelKey(label) && s.kind === 'expense',
    );
    const category = habit?.categoryId ? categoriesById.get(habit.categoryId) : undefined;
    if (!label || !amount.ok || amount.minor === 0 || category?.kind !== 'expense') {
      onDetails({ kind: 'expense', name: label, amountText });
    } else {
      await createCharge({
        name: label,
        template: {
          accountId: defaultAccountId,
          toAccountId: null,
          amountMinor: -Math.abs(amount.minor),
          currency: settings.currency,
          kind: 'expense',
          categoryId: category.id,
          label,
          note: '',
          tagIds: [],
        },
        rule: 'FREQ=MONTHLY;INTERVAL=1',
        // From the month on screen when it is a coming one, never back in time.
        dtstart: periodBounds(
          period > currentPeriod ? period : currentPeriod,
          settings.budgetMonthStartDay,
        ).start,
        undated: true,
        variableAmount: false,
        settleAtPeriodEnd: true,
        autoConfirm: false,
        active: true,
      });
      toast(t('charges.createdIn', { name: label, category: category.name }), { tone: 'success' });
    }
    setName('');
    setAmountText('');
  };

  return (
    <form
      className={styles.quick}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit().catch((error: unknown) => reportError(error, t));
      }}
    >
      <TextInput
        aria-label={t('charges.name')}
        placeholder={t('charges.quickName')}
        value={name}
        maxLength={80}
        autoComplete="off"
        onChange={(e) => setName(e.target.value)}
      />
      <TextInput
        aria-label={t('entry.amount')}
        placeholder={t('charges.quickAmount')}
        inputMode="decimal"
        value={amountText}
        autoComplete="off"
        className={styles.quickAmount}
        onChange={(e) => setAmountText(e.target.value)}
      />
      <Button type="submit">
        <T id="entry.add" />
      </Button>
    </form>
  );
}

function Suggestions({
  items,
  onDismiss,
}: {
  readonly items: readonly ChargeSuggestion[];
  readonly onDismiss: (key: string) => void;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  return (
    <section className={styles.suggestions} aria-labelledby="charge-suggestions">
      <h2 id="charge-suggestions">
        <T id="charges.suggestTitle" />
      </h2>
      <p>
        <T id="charges.suggestText" />
      </p>
      <ul role="list">
        {items.map((s) => (
          <li key={s.key}>
            <span className={styles.suggestionName}>{s.label}</span>
            <span>{fmt.round(Math.abs(s.amountMinor))}</span>
            <span className={styles.suggestionActions}>
              <Button
                size="sm"
                variant="primary"
                aria-label={t('charges.suggestAcceptOne', { name: s.label })}
                onClick={() =>
                  void acceptSuggestion(s)
                    .then(() => toast(t('charges.created', { name: s.label }), { tone: 'success' }))
                    .catch((error: unknown) => reportError(error, t))
                }
              >
                <T id="charges.suggestAccept" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('charges.suggestDismissOne', { name: s.label })}
                onClick={() => onDismiss(s.key)}
              >
                <T id="charges.suggestDismiss" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
