import { useState, type ReactNode } from 'react';
import { Check, ChevronRight, Minus } from 'lucide-react';
import type { ChargeLine } from '@/domain/charges/charges';
import { evaluateAmountExpression } from '@/domain/money/expression';
import { currencyExponent } from '@/domain/money/money';
import { T, useT } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { Button, Dialog, Field, TextInput } from '@/ui';
import { useAppData } from '../shared/app-data';
import { useUi } from '../shared/ui-store';
import { payLine, unpayLine } from './actions';
import styles from './ChargeList.module.css';

/**
 * Charges of a month. One tap ticks or unticks; in edit mode, one tap opens the
 * charge. A variable amount is asked for before ticking.
 */
export function ChargeList({
  lines,
  label,
  onEdit,
  editing = false,
}: {
  readonly lines: readonly ChargeLine[];
  readonly label: string;
  readonly onEdit: (line: ChargeLine) => void;
  readonly editing?: boolean;
}): ReactNode {
  const t = useT();
  const openEntry = useUi((s) => s.openEntry);
  const [asking, setAsking] = useState<ChargeLine | null>(null);

  const press = (line: ChargeLine): void => {
    if (editing || line.state === 'skipped' || line.state === 'upcoming') {
      // A refund entered by hand cannot come back every month.
      if (line.recurrence === null && line.operation && line.amountMinor < 0) {
        openEntry({ editId: line.operation.id });
      } else onEdit(line);
    } else if (line.state === 'paid') {
      void unpayLine(line, t);
    } else if (line.variable) {
      setAsking(line);
    } else {
      void payLine(line, t);
    }
  };

  return (
    <>
      <ul className={styles.list} role="list" aria-label={label}>
        {lines.map((line) => (
          <li key={line.key}>
            <ChargeRow line={line} editing={editing} onPress={() => press(line)} />
          </li>
        ))}
      </ul>
      {asking ? (
        <AmountDialog
          line={asking}
          onClose={() => setAsking(null)}
          onConfirm={(minor) => {
            setAsking(null);
            void payLine(asking, t, minor);
          }}
        />
      ) : null}
    </>
  );
}

function ChargeRow({
  line,
  editing,
  onPress,
}: {
  readonly line: ChargeLine;
  readonly editing: boolean;
  readonly onPress: () => void;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const { currentPeriod } = useAppData();
  const toggles = !editing && (line.state === 'due' || line.state === 'paid');
  // Entered by hand: say so while it matters, not on every line of past months.
  const once =
    line.recurrence === null && line.operation !== null && line.operation.period >= currentPeriod;
  const amount = `${line.variable && line.state !== 'paid' ? '≈ ' : ''}${fmt.round(line.amountMinor)}`;
  const detail = [
    line.state === 'skipped'
      ? t('charges.skipped')
      : line.date
        ? t('charges.onDay', { day: fmt.day(line.date) })
        : line.variable && line.state !== 'paid'
          ? t('charges.variable')
          : '',
    once ? t('charges.onlyThisMonth') : '',
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <button
      type="button"
      className={styles.row}
      data-state={line.state}
      {...(toggles ? { 'aria-pressed': line.state === 'paid' } : {})}
      onClick={onPress}
    >
      <span className={styles.box} aria-hidden="true">
        {line.state === 'paid' ? <Check /> : line.state === 'skipped' ? <Minus /> : null}
      </span>
      <span className={styles.name}>
        {line.name}
        {detail ? <span className={styles.detail}>{detail}</span> : null}
      </span>
      <span className={styles.amount}>{amount}</span>
      {editing ? <ChevronRight className={styles.chevron} aria-hidden="true" /> : null}
    </button>
  );
}

function AmountDialog({
  line,
  onClose,
  onConfirm,
}: {
  readonly line: ChargeLine;
  readonly onClose: () => void;
  readonly onConfirm: (minor: number) => void;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const [text, setText] = useState(fmt.amountInput(line.amountMinor));
  const [invalid, setInvalid] = useState(false);
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={<T id="charges.amountTitle" values={{ name: line.name }} />}
      closeLabel={t('common.close')}
    >
      <form
        className={styles.amountForm}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const result = evaluateAmountExpression(text, currencyExponent(fmt.currency));
          if (result.ok && result.minor !== 0) onConfirm(Math.abs(result.minor));
          else setInvalid(true);
        }}
      >
        <Field
          label={<T id="charges.amountActual" />}
          error={invalid ? <T id="entry.error.amountInvalid" /> : undefined}
        >
          <TextInput
            inputMode="decimal"
            autoComplete="off"
            // The dialog exists only to type this amount.

            autoFocus
            value={text}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              setText(e.target.value);
              setInvalid(false);
            }}
          />
        </Field>
        <Button type="submit" variant="primary" block>
          <T id={line.kind === 'income' ? 'charges.markReceived' : 'charges.markPaid'} />
        </Button>
      </form>
    </Dialog>
  );
}
