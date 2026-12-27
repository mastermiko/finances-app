/** What a tap on a charge does, with the message that follows. */
import { payOccurrence, dateOccurrence, today, unpayOccurrence } from '@/data';
import type { ChargeLine } from '@/domain/charges/charges';
import type { Translate } from '@/i18n';
import { toast } from '@/ui';
import { reportError } from '../shared/actions';

/** Pays a charge; `amountMinor` (positive) is the actual amount of a variable one. */
export async function payLine(line: ChargeLine, t: Translate, amountMinor?: number): Promise<void> {
  const op = line.operation;
  if (!op) return;
  try {
    const signed =
      amountMinor === undefined
        ? undefined
        : op.kind === 'income'
          ? Math.abs(amountMinor)
          : -Math.abs(amountMinor);
    await payOccurrence(op.id, signed === undefined ? {} : { amountMinor: signed });
    toast(t(op.kind === 'income' ? 'charges.received' : 'charges.paidToast', { name: line.name }), {
      tone: 'success',
      // A line entered by hand leaves the fixed charges once dated: not offered there.
      ...(op.date === null && op.recurrenceId !== null
        ? {
            action: {
              label: t('charges.addToday'),
              onAction: async () => {
                await dateOccurrence(op.id, today());
              },
            },
          }
        : {}),
    });
  } catch (error) {
    reportError(error, t);
  }
}

export async function unpayLine(line: ChargeLine, t: Translate): Promise<void> {
  if (!line.operation) return;
  try {
    await unpayOccurrence(line.operation.id);
  } catch (error) {
    reportError(error, t);
  }
}
