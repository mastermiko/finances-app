import { isFixed } from '@/domain/charges/charges';
import type { Operation } from '@/domain/model';
import {
  selectionTotals,
  sortOperations,
  type SelectionTotals,
  type SortDirection,
} from '@/domain/operations/operations';

export type ListRow =
  | {
      readonly type: 'month';
      readonly key: string;
      readonly period: string;
      readonly totals: SelectionTotals;
    }
  | {
      /** Fixed charges of the month, folded into one line. */
      readonly type: 'fixed';
      readonly key: string;
      readonly period: string;
      readonly paid: number;
      readonly count: number;
      readonly paidMinor: number;
    }
  | {
      readonly type: 'day';
      readonly key: string;
      readonly period: string;
      readonly date: string | null;
      /** Null when the day only has transfers: nothing was earned or spent. */
      readonly totalMinor: number | null;
    }
  | {
      readonly type: 'op';
      readonly key: string;
      readonly op: Operation;
      /** Other half of a transfer shown on this line. */
      readonly peer?: Operation | undefined;
      readonly position: number;
    };

/**
 * A transfer is one thing for the user, stored as two operations: when both halves are
 * listed, only the outgoing one is shown. Returns the hidden halves by transfer.
 */
export function hiddenHalves(ops: readonly Operation[]): ReadonlyMap<string, Operation> {
  const outgoing = new Set<string>();
  for (const op of ops) {
    if (op.transferGroupId !== null && op.amountMinor < 0) outgoing.add(op.transferGroupId);
  }
  const hidden = new Map<string, Operation>();
  if (outgoing.size === 0) return hidden;
  for (const op of ops) {
    if (op.transferGroupId !== null && op.amountMinor > 0 && outgoing.has(op.transferGroupId)) {
      hidden.set(op.transferGroupId, op);
    }
  }
  return hidden;
}

const isCharge = (op: Operation): boolean => op.kind === 'expense' && isFixed(op);

/**
 * Flattens operations into virtual-list rows: month header, then the undated ones,
 * then one group per day. With `fixed`, the fixed charges come first, on a single
 * line that unfolds: paid ones, then those still to pay.
 */
export function buildRows(
  ops: readonly Operation[],
  direction: SortDirection,
  showMonthHeaders: boolean,
  fixed: 'inline' | 'folded' | 'unfolded' = 'inline',
): ListRow[] {
  const peers = hiddenHalves(ops);
  const isHidden = (o: Operation): boolean =>
    o.transferGroupId !== null && peers.get(o.transferGroupId) === o;
  const sorted = sortOperations(
    ops.filter((o) => !isHidden(o) && (fixed === 'inline' || !isCharge(o))),
    direction,
  );
  const rows: ListRow[] = [];
  const charges = fixed === 'inline' ? [] : sortOperations(ops.filter(isCharge));
  const [first] = charges;
  if (first) {
    const paid = charges.filter((o) => o.status === 'cleared');
    rows.push({
      type: 'fixed',
      key: 'fixed',
      period: first.period,
      paid: paid.length,
      count: charges.length,
      paidMinor: -paid.reduce((s, o) => s + o.amountMinor, 0),
    });
    if (fixed === 'unfolded') {
      [...paid, ...charges.filter((o) => o.status === 'planned')].forEach((op, i) =>
        rows.push({ type: 'op', key: op.id, op, position: i + 1 }),
      );
    }
  }
  let position = 0;
  let i = 0;
  while (i < sorted.length) {
    const period = sorted[i]?.period ?? '';
    let j = i;
    while (j < sorted.length && sorted[j]?.period === period) j += 1;
    const monthOps = sorted.slice(i, j);
    if (showMonthHeaders)
      rows.push({ type: 'month', key: `m-${period}`, period, totals: selectionTotals(monthOps) });
    let k = 0;
    while (k < monthOps.length) {
      const date = monthOps[k]?.date ?? null;
      let l = k;
      while (l < monthOps.length && (monthOps[l]?.date ?? null) === date) l += 1;
      const dayOps = monthOps.slice(k, l);
      rows.push({
        type: 'day',
        key: `d-${period}-${date ?? 'none'}`,
        period,
        date,
        totalMinor: dayOps.every((o) => o.kind === 'transfer')
          ? null
          : dayOps.reduce((s, o) => s + (o.kind === 'transfer' ? 0 : o.amountMinor), 0),
      });
      for (const op of dayOps) {
        position += 1;
        const peer = op.transferGroupId === null ? undefined : peers.get(op.transferGroupId);
        rows.push({ type: 'op', key: op.id, op, peer, position });
      }
      k = l;
    }
    i = j;
  }
  return rows;
}
