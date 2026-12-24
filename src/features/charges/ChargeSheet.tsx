import { useId, useMemo, useState, type ReactNode } from 'react';
import { CalendarX2, Pause, Play, RotateCcw, Trash2 } from 'lucide-react';
import type { ChargeLine } from '@/domain/charges/charges';
import { isCivilDate, periodBounds } from '@/domain/common/civil-date';
import { evaluateAmountExpression } from '@/domain/money/expression';
import { currencyExponent } from '@/domain/money/money';
import { recentCategoryOrder } from '@/domain/operations/operations';
import type { OperationKind, Recurrence } from '@/domain/model';
import {
  dateOccurrence,
  deleteRecurrence,
  restorePeriod,
  runRecurrences,
  saveRecurrence,
  setRecurrenceActive,
  skipPeriod,
} from '@/data';
import { T, useT } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { Button, Dialog, Field, Segmented, Select, Switch, TextInput, toast } from '@/ui';
import { reportError } from '../shared/actions';
import { useAppData } from '../shared/app-data';
import { CategoryPicker } from '../shared/CategoryPicker';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ruleOf, SCHEDULE_KEYS, scheduleOf, type Schedule } from './schedule';
import styles from './ChargeSheet.module.css';

export interface ChargeRequest {
  readonly recurrence?: Recurrence | null;
  /** Occurrence of the month being looked at, when editing from the list. */
  readonly line?: ChargeLine;
  readonly kind?: OperationKind;
  readonly name?: string;
  readonly amountText?: string;
}

interface Form {
  readonly kind: OperationKind;
  readonly name: string;
  readonly amountText: string;
  readonly categoryId: string | null;
  readonly variable: boolean;
  readonly schedule: Schedule | 'custom';
  readonly dated: boolean;
  readonly start: string;
  readonly until: string;
  readonly autoPay: boolean;
  readonly settle: boolean;
  readonly accountId: string;
  readonly toAccountId: string;
}

export function ChargeSheet({
  request,
  period,
  onClose,
}: {
  readonly request: ChargeRequest | null;
  readonly period: string;
  readonly onClose: () => void;
}): ReactNode {
  const t = useT();
  const income = (request?.recurrence?.template.kind ?? request?.kind) === 'income';
  return (
    <Dialog
      open={request !== null}
      onClose={onClose}
      size="sheet"
      closeLabel={t('common.close')}
      title={
        request?.recurrence ? (
          <T id={income ? 'charges.editIncome' : 'charges.edit'} />
        ) : (
          <T id={income ? 'charges.newIncome' : 'charges.new'} />
        )
      }
    >
      {request ? (
        <ChargeForm
          key={request.recurrence?.id ?? 'new'}
          request={request}
          period={period}
          onClose={onClose}
        />
      ) : null}
    </Dialog>
  );
}

function ChargeForm({
  request,
  period,
  onClose,
}: {
  readonly request: ChargeRequest;
  readonly period: string;
  readonly onClose: () => void;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const data = useAppData();
  const { settings, accounts, categories, categoriesById, currentPeriod } = data;
  const formId = useId();
  const rec = request.recurrence ?? null;
  const line = request.line;
  const monthStart = periodBounds(currentPeriod, settings.budgetMonthStartDay).start;
  const savings = accounts.find((a) => a.type === 'savings' && !a.archived);
  const [form, setForm] = useState<Form>(() => {
    if (rec) {
      const { schedule, until } = scheduleOf(rec.rule);
      return {
        kind: rec.template.kind,
        name: rec.name,
        amountText: fmt.amountInput(rec.template.amountMinor),
        categoryId: rec.template.categoryId,
        variable: rec.variableAmount,
        schedule,
        dated: !rec.undated,
        start: rec.dtstart,
        until,
        autoPay: rec.autoConfirm,
        settle: rec.settleAtPeriodEnd,
        accountId: rec.template.accountId,
        toAccountId: rec.template.toAccountId ?? '',
      };
    }
    return {
      kind: request.kind ?? 'expense',
      name: request.name ?? '',
      amountText: request.amountText ?? '',
      categoryId: null,
      variable: false,
      schedule: 'month',
      dated: false,
      start: monthStart,
      until: '',
      autoPay: false,
      settle: true,
      accountId: data.defaultAccountId,
      toAccountId: savings?.id ?? '',
    };
  });
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const update = (patch: Partial<Form>): void => setForm((f) => ({ ...f, ...patch }));

  const amount = evaluateAmountExpression(form.amountText, currencyExponent(settings.currency));
  const amountOk = amount.ok && amount.minor !== 0;
  const transfer = form.kind === 'transfer';
  const incomeKind = form.kind === 'income';
  const needsDate = form.dated || form.schedule !== 'month';
  const errors = {
    name: form.name.trim() === '',
    amount: !amountOk,
    category: !transfer && !form.categoryId,
    start: needsDate && !isCivilDate(form.start),
    toAccount: transfer && (form.toAccountId === '' || form.toAccountId === form.accountId),
  };
  const invalid = Object.values(errors).some(Boolean);

  const choices = useMemo(
    () =>
      transfer
        ? []
        : recentCategoryOrder(
            data.operations.filter((o) => o.kind === form.kind).slice(-400),
            categories.filter((c) => c.kind === form.kind && !c.archived),
          ),
    [transfer, data.operations, form.kind, categories],
  );
  const openAccounts = accounts.filter(
    (a) => !a.archived || a.id === form.accountId || a.id === form.toAccountId,
  );

  const run = async (task: () => Promise<void>, message?: string): Promise<void> => {
    setSaving(true);
    try {
      await task();
      if (message) toast(message, { tone: 'success' });
      onClose();
    } catch (error) {
      reportError(error, t);
    } finally {
      setSaving(false);
    }
  };

  const save = (): void => {
    setTried(true);
    if (invalid || !amount.ok) {
      const first = (Object.keys(errors) as (keyof typeof errors)[]).find((k) => errors[k]);
      document.getElementById(`${formId}-${first ?? 'name'}`)?.focus();
      return;
    }
    const minor = Math.abs(amount.minor);
    const name = form.name.trim();
    void run(
      async () => {
        await saveRecurrence({
          ...(rec ? { id: rec.id } : {}),
          name,
          template: {
            accountId: form.accountId,
            toAccountId: transfer ? form.toAccountId : null,
            amountMinor: form.kind === 'expense' ? -minor : minor,
            currency: settings.currency,
            kind: form.kind,
            categoryId: transfer ? null : form.categoryId,
            label: name,
            note: rec?.template.note ?? '',
            tagIds: rec?.template.tagIds ?? [],
          },
          rule: ruleOf(form.schedule, form.until, rec?.rule ?? 'FREQ=MONTHLY;INTERVAL=1'),
          dtstart: needsDate ? form.start : rec?.undated ? rec.dtstart : monthStart,
          undated: !form.dated,
          variableAmount: form.variable,
          settleAtPeriodEnd: form.settle && !form.variable,
          autoConfirm: form.autoPay && form.dated && !form.variable,
          active: rec?.active ?? true,
        });
        await runRecurrences();
      },
      rec ? t('charges.saved', { name }) : t('charges.created', { name }),
    );
  };

  return (
    <form
      id={formId}
      className={styles.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {!rec ? (
        <Segmented<OperationKind>
          name={`${formId}-kind`}
          legend={t('charges.kind')}
          value={form.kind}
          onChange={(kind) => update({ kind, categoryId: null })}
          options={[
            { value: 'expense', label: t('charges.kind.expense') },
            { value: 'income', label: t('charges.kind.income') },
            ...(accounts.length > 1
              ? [{ value: 'transfer' as const, label: t('charges.kind.transfer') }]
              : []),
          ]}
        />
      ) : null}

      <div className={styles.main}>
        <Field
          id={`${formId}-name`}
          label={<T id="charges.name" />}
          error={tried && errors.name ? <T id="charges.error.name" /> : undefined}
        >
          <TextInput
            value={form.name}
            maxLength={80}
            autoComplete="off"
            onChange={(e) => update({ name: e.target.value })}
          />
        </Field>
        <Field
          id={`${formId}-amount`}
          label={<T id="entry.amount" />}
          error={tried && errors.amount ? <T id="entry.error.amountInvalid" /> : undefined}
        >
          <TextInput
            inputMode="decimal"
            autoComplete="off"
            value={form.amountText}
            onChange={(e) => update({ amountText: e.target.value })}
          />
        </Field>
      </div>

      {!transfer ? (
        <div id={`${formId}-category`} tabIndex={-1}>
          <CategoryPicker
            name={`${formId}-cat`}
            legend={<T id="entry.category" />}
            categories={choices}
            byId={categoriesById}
            value={form.categoryId}
            onChange={(categoryId) => update({ categoryId })}
            invalid={tried && errors.category}
          />
          {tried && errors.category ? (
            <p className={styles.error} role="alert">
              <T id="entry.error.categoryRequired" />
            </p>
          ) : null}
        </div>
      ) : null}

      {accounts.length > 1 ? (
        <div className={styles.pair}>
          <Field label={<T id={transfer ? 'entry.fromAccount' : 'entry.account'} />}>
            <Select value={form.accountId} onChange={(e) => update({ accountId: e.target.value })}>
              {openAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          {transfer ? (
            <Field
              id={`${formId}-toAccount`}
              label={<T id="entry.toAccount" />}
              error={tried && errors.toAccount ? <T id="entry.error.toAccount" /> : undefined}
            >
              <Select
                value={form.toAccountId}
                onChange={(e) => update({ toAccountId: e.target.value })}
              >
                <option value="">{t('entry.chooseAccount')}</option>
                {openAccounts
                  .filter((a) => a.id !== form.accountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </Select>
            </Field>
          ) : null}
        </div>
      ) : null}

      <div className={styles.options}>
        <Switch
          label={<T id="charges.variableLabel" />}
          description={<T id="charges.variableHint" />}
          checked={form.variable}
          onChange={(variable) => update({ variable })}
        />
        <Switch
          label={<T id="charges.datedLabel" />}
          description={<T id="charges.datedHint" />}
          checked={form.dated}
          onChange={(dated) => update({ dated })}
        />
        <div className={styles.pair}>
          <Field label={<T id="charges.schedule" />}>
            <Select
              value={form.schedule}
              onChange={(e) => update({ schedule: e.target.value as Schedule | 'custom' })}
            >
              {SCHEDULE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {t(`charges.schedule.${k}`)}
                </option>
              ))}
              {form.schedule === 'custom' ? (
                <option value="custom">{t('charges.schedule.custom')}</option>
              ) : null}
            </Select>
          </Field>
          {needsDate ? (
            <Field
              id={`${formId}-start`}
              label={<T id="charges.start" />}
              error={tried && errors.start ? <T id="entry.error.date" /> : undefined}
            >
              <TextInput
                type="date"
                value={form.start}
                onChange={(e) => update({ start: e.target.value })}
              />
            </Field>
          ) : null}
          {form.schedule !== 'custom' ? (
            <Field label={<T id="charges.until" />} optionalLabel={<T id="common.optional" />}>
              <TextInput
                type="date"
                value={form.until}
                onChange={(e) => update({ until: e.target.value })}
              />
            </Field>
          ) : null}
        </div>
        {form.dated && !form.variable ? (
          <Switch
            label={<T id={incomeKind ? 'charges.autoReceive' : 'charges.autoPay'} />}
            checked={form.autoPay}
            onChange={(autoPay) => update({ autoPay })}
          />
        ) : null}
        {!form.variable ? (
          <Switch
            label={<T id={incomeKind ? 'charges.settleIncome' : 'charges.settle'} />}
            description={<T id="charges.settleHint" />}
            checked={form.settle}
            onChange={(settle) => update({ settle })}
          />
        ) : null}
      </div>

      {rec && line ? (
        <fieldset className={styles.month}>
          <legend>{fmt.period(period)}</legend>
          {line.operation && line.state === 'paid' ? (
            <Field label={<T id="charges.paidOn" />} optionalLabel={<T id="common.optional" />}>
              <TextInput
                type="date"
                defaultValue={line.operation.date ?? ''}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value !== '' && !isCivilDate(value)) return;
                  void dateOccurrence(line.operation?.id ?? '', value || null).catch((x: unknown) =>
                    reportError(x, t),
                  );
                }}
              />
            </Field>
          ) : line.state === 'skipped' ? (
            <Button
              icon={<RotateCcw />}
              onClick={() => void run(() => restorePeriod(rec.id, period))}
            >
              <T id="charges.restoreMonth" />
            </Button>
          ) : (
            <Button
              icon={<CalendarX2 />}
              onClick={() =>
                void run(
                  () => skipPeriod(rec.id, period),
                  t('charges.skippedToast', { name: rec.name }),
                )
              }
            >
              <T id="charges.skipMonth" />
            </Button>
          )}
        </fieldset>
      ) : null}

      {rec ? (
        <div className={styles.secondary}>
          <Button
            variant="ghost"
            icon={rec.active ? <Pause /> : <Play />}
            disabled={saving}
            onClick={() => void run(() => setRecurrenceActive(rec.id, !rec.active))}
          >
            <T id={rec.active ? 'charges.stop' : 'charges.resume'} />
          </Button>
          <Button
            variant="ghost"
            icon={<Trash2 />}
            disabled={saving}
            onClick={() => setConfirming(true)}
          >
            <T id="common.delete" />
          </Button>
        </div>
      ) : null}

      <div className={styles.footer}>
        <Button type="submit" variant="primary" block loading={saving}>
          <T id="common.save" />
        </Button>
      </div>

      {rec ? (
        <ConfirmDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          title={<T id="charges.deleteTitle" values={{ name: rec.name }} />}
          confirmLabel={<T id="common.delete" />}
          onConfirm={() => {
            setConfirming(false);
            void run(() => deleteRecurrence(rec.id, true));
          }}
        >
          <p>
            <T id="charges.deleteText" />
          </p>
        </ConfirmDialog>
      ) : null}
    </form>
  );
}
