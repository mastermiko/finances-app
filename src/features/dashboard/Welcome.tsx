import { useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { periodBounds, periodOfDate } from '@/domain/common/civil-date';
import { evaluateAmountExpression } from '@/domain/money/expression';
import { currencyExponent } from '@/domain/money/money';
import { CURRENCIES } from '@/domain/model';
import {
  addExamples,
  runRecurrences,
  saveRecurrence,
  today,
  updateSettings,
  type ExampleLabel,
} from '@/data';
import { T, useT } from '@/i18n';
import { Button, Checkbox, Field, Select, TextInput } from '@/ui';
import { reportError } from '../shared/actions';
import { useAppData } from '../shared/app-data';
import styles from './Welcome.module.css';

/** Usual charges, with the default category they belong to (creation order). */
const USUAL = [
  { id: 'rent', slot: 0, variable: false },
  { id: 'power', slot: 0, variable: true },
  { id: 'internet', slot: 4, variable: false },
  { id: 'phone', slot: 4, variable: false },
  { id: 'insurance', slot: 1, variable: false },
  { id: 'transport', slot: 1, variable: false },
  { id: 'streaming', slot: 4, variable: false },
  { id: 'gym', slot: 3, variable: false },
] as const;

type Step = 'month' | 'income' | 'charges';
const STEPS: readonly Step[] = ['month', 'income', 'charges'];

/** First launch: three questions, each of which can be skipped. Nothing is written before the end. */
export function Welcome(): ReactNode {
  const t = useT();
  const navigate = useNavigate();
  const { settings, categories, defaultAccountId } = useAppData();
  const formId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>('month');
  const [currency, setCurrency] = useState(settings.currency);
  const [startDay, setStartDay] = useState(settings.budgetMonthStartDay);
  const [income, setIncome] = useState('');
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({});
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const index = STEPS.indexOf(step);

  const minorOf = (text: string): number | null => {
    if (text.trim() === '') return 0;
    const result = evaluateAmountExpression(text, currencyExponent(currency));
    return result.ok ? Math.abs(result.minor) : null;
  };

  const finish = async (charges: Readonly<Record<string, string>>): Promise<void> => {
    setBusy(true);
    try {
      await updateSettings({ currency, budgetMonthStartDay: startDay });
      const dtstart = periodBounds(periodOfDate(today(), startDay), startDay).start;
      const save = (
        name: string,
        amountMinor: number,
        categoryId: string | undefined,
        variable: boolean,
      ) =>
        saveRecurrence({
          name,
          template: {
            accountId: defaultAccountId,
            toAccountId: null,
            amountMinor,
            currency,
            kind: amountMinor > 0 ? 'income' : 'expense',
            categoryId: categoryId ?? categories.find((c) => c.kind === 'expense')?.id ?? null,
            label: name,
            note: '',
            tagIds: [],
          },
          rule: 'FREQ=MONTHLY;INTERVAL=1',
          dtstart,
          undated: true,
          variableAmount: variable,
          settleAtPeriodEnd: !variable,
          autoConfirm: false,
          active: true,
        });
      const salary = minorOf(income) ?? 0;
      if (salary > 0) {
        const incomeCategory = categories.find((c) => c.kind === 'income')?.id;
        await save(t('welcome.incomeName'), salary, incomeCategory, false);
      }
      const expenses = categories.filter((c) => c.kind === 'expense');
      for (const { id, slot, variable } of USUAL) {
        const amount = minorOf(charges[id] ?? '') ?? 0;
        if (amount > 0) {
          await save(t(`welcome.charge.${id}`), -amount, expenses[slot]?.id, variable);
        }
      }
      await runRecurrences();
      // Nothing was filled in: the home page would still be empty, so go where things start.
      if (salary === 0 && Object.values(charges).every((v) => (minorOf(v) ?? 0) === 0)) {
        void navigate({ to: '/charges' });
      }
    } catch (error) {
      reportError(error, t);
    } finally {
      setBusy(false);
    }
  };

  const go = (next: Step | undefined): void => {
    setInvalid(false);
    if (next) {
      setStep(next);
      window.requestAnimationFrame(() => heading.current?.focus());
    } else {
      void finish(picked);
    }
  };

  const submit = (): void => {
    const amounts = step === 'income' ? [income] : step === 'charges' ? Object.values(picked) : [];
    if (amounts.some((a) => minorOf(a) === null)) {
      setInvalid(true);
      return;
    }
    go(STEPS[index + 1]);
  };

  const showExamples = async (): Promise<void> => {
    setBusy(true);
    try {
      const ids: readonly ExampleLabel[] = [
        'groceries',
        'bakery',
        'restaurant',
        'cinema',
        'fuel',
        'pharmacy',
        'salary',
        'rent',
        'internet',
        'power',
        'phone',
        'gym',
      ];
      const labels = Object.fromEntries(ids.map((id) => [id, t(`example.${id}`)])) as Record<
        ExampleLabel,
        string
      >;
      await addExamples(labels);
    } catch (error) {
      reportError(error, t);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.page}>
      <form
        id={formId}
        className={styles.card}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className={styles.step}>
          <T id="welcome.step" values={{ n: index + 1, total: STEPS.length }} />
        </p>
        <h1 ref={heading} tabIndex={-1} className={styles.title}>
          <T id={`welcome.${step}.title`} />
        </h1>
        <p className={styles.text}>
          <T id={`welcome.${step}.text`} />
        </p>

        {step === 'month' ? (
          <div className={styles.pair}>
            <Field label={<T id="settings.currency" />}>
              <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={<T id="settings.startDay" />} hint={<T id="welcome.startDayHint" />}>
              <Select value={startDay} onChange={(e) => setStartDay(Number(e.target.value))}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {d === 1
                      ? t('settings.startDay.first')
                      : t('settings.startDay.nth', { day: d })}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}

        {step === 'income' ? (
          <Field
            label={<T id="welcome.income.label" />}
            error={invalid ? <T id="entry.error.amountInvalid" /> : undefined}
          >
            <TextInput
              inputMode="decimal"
              autoComplete="off"
              className={styles.big}
              placeholder="0"
              value={income}
              onChange={(e) => {
                setIncome(e.target.value);
                setInvalid(false);
              }}
            />
          </Field>
        ) : null}

        {step === 'charges' ? (
          <>
            <ul className={styles.usual} role="list">
              {USUAL.map(({ id }) => {
                const on = picked[id] !== undefined;
                const name = t(`welcome.charge.${id}`);
                return (
                  <li key={id}>
                    <Checkbox
                      label={name}
                      checked={on}
                      onChange={(checked) =>
                        setPicked((p) =>
                          checked
                            ? { ...p, [id]: '' }
                            : Object.fromEntries(Object.entries(p).filter(([k]) => k !== id)),
                        )
                      }
                    />
                    {on ? (
                      <TextInput
                        aria-label={t('welcome.chargeAmount', { name })}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0"
                        // Ticking a line leads straight to its amount.

                        autoFocus
                        value={picked[id]}
                        onChange={(e) => {
                          const value = e.target.value;
                          setPicked((p) => ({ ...p, [id]: value }));
                          setInvalid(false);
                        }}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {invalid ? (
              <p className={styles.error} role="alert">
                <T id="entry.error.amountInvalid" />
              </p>
            ) : null}
          </>
        ) : null}

        <div className={styles.actions}>
          <Button type="submit" variant="primary" loading={busy}>
            <T id={index === STEPS.length - 1 ? 'welcome.finish' : 'common.next'} />
          </Button>
          {step === 'income' || step === 'charges' ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (step === 'income') {
                  setIncome('');
                  go('charges');
                } else {
                  setPicked({});
                  void finish({});
                }
              }}
            >
              <T id="welcome.skip" />
            </Button>
          ) : null}
          {index > 0 ? (
            <Button variant="ghost" disabled={busy} onClick={() => go(STEPS[index - 1])}>
              <T id="common.back" />
            </Button>
          ) : null}
        </div>
      </form>

      {step === 'month' ? (
        <div className={styles.shortcuts}>
          <Button onClick={() => void navigate({ to: '/import' })}>
            <T id="welcome.haveFile" />
          </Button>
          <Button disabled={busy} onClick={() => void showExamples()}>
            <T id="welcome.examples" />
          </Button>
        </div>
      ) : null}
      <p className={styles.privacy}>
        <T id="welcome.privacy" />
      </p>
    </div>
  );
}
