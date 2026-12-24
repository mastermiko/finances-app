import { useRef, useState, type ReactNode } from 'react';
import type { Operation } from '@/domain/model';
import { T, useT } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { Amount, Badge, ColorSwatch } from '@/ui';
import { useAppData } from '../shared/app-data';
import styles from './OperationRow.module.css';

const SWIPE_THRESHOLD = 96;

export interface OperationRowProps {
  readonly op: Operation;
  /** Other half of the transfer, when this line stands for both. */
  readonly peer?: Operation | undefined;
  readonly selected?: boolean;
  readonly selectable?: boolean;
  readonly checked?: boolean;
  readonly onToggle?: (id: string) => void;
  readonly onOpen: (op: Operation) => void;
  readonly onEdit: (op: Operation) => void;
  readonly onDuplicate: (op: Operation) => void;
  readonly onDelete: (op: Operation) => void;
  readonly showDate?: boolean;
  readonly swipe?: boolean;
}

export function OperationRow({
  op,
  peer,
  selected = false,
  selectable = false,
  checked = false,
  onToggle,
  onOpen,
  onEdit,
  onDuplicate,
  onDelete,
  showDate = false,
  swipe = false,
}: OperationRowProps): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const { categoriesById, accountsById, tagsById, accounts, operations } = useAppData();
  const accountName = (id: string | undefined): string => accountsById.get(id ?? '')?.name ?? '';
  const category = op.categoryId ? categoriesById.get(op.categoryId) : undefined;
  const counterpart =
    peer ??
    (op.transferGroupId !== null && !op.label
      ? operations.find((o) => o.transferGroupId === op.transferGroupId && o.id !== op.id)
      : undefined);
  const title =
    op.label ||
    (op.kind === 'transfer'
      ? t('operation.transferTo', {
          account: accountName(counterpart?.accountId),
        })
      : (category?.name ?? ''));
  // Both halves on one line: money that moved, neither earned nor spent.
  const amountText = peer
    ? fmt.money(op.amountMinor, { sign: 'never' })
    : fmt.amount(op.amountMinor, op.kind);
  const meta = [
    showDate ? (
      <span key="date">{op.date ? fmt.date(op.date) : t('operation.undated')}</span>
    ) : null,
    peer ? (
      <span key="acc">
        {t('operation.fromTo', {
          from: accountName(op.accountId),
          to: accountName(peer.accountId),
        })}
      </span>
    ) : accounts.length > 1 ? (
      <span key="acc">{accountName(op.accountId)}</span>
    ) : null,
    op.status === 'planned' ? (
      <Badge key="planned" tone="accent">
        <T id={op.recurrenceId ? 'status.due' : 'operation.planned'} />
      </Badge>
    ) : null,
    op.kind === 'expense' && op.amountMinor > 0 ? (
      <Badge key="refund" tone="ok">
        <T id="operation.refund" />
      </Badge>
    ) : null,
    ...op.tagIds.map((id) => {
      const tag = tagsById.get(id);
      return tag ? <Badge key={id}>{`#${tag.name}`}</Badge> : null;
    }),
  ].filter((x) => x !== null);
  const [offset, setOffset] = useState(0);
  const start = useRef<{ x: number; y: number; active: boolean } | null>(null);

  const content = (
    <div
      className={[styles.row, selected || checked ? styles.selected : ''].join(' ')}
      style={offset !== 0 ? { transform: `translateX(${offset}px)` } : undefined}
      onPointerDown={(e) => {
        if (!swipe || e.pointerType !== 'touch') return;
        start.current = { x: e.clientX, y: e.clientY, active: false };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (!s.active && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5) s.active = true;
        if (s.active) setOffset(Math.max(-140, Math.min(140, dx)));
      }}
      onPointerUp={() => {
        const s = start.current;
        start.current = null;
        if (s?.active) {
          if (offset <= -SWIPE_THRESHOLD) onDelete(op);
          else if (offset >= SWIPE_THRESHOLD) onDuplicate(op);
        }
        setOffset(0);
      }}
      onPointerCancel={() => {
        start.current = null;
        setOffset(0);
      }}
    >
      {selectable ? (
        <input
          type="checkbox"
          className={styles.check}
          checked={checked}
          onChange={() => onToggle?.(op.id)}
          aria-label={t('operations.selectOne', { label: title })}
        />
      ) : null}
      <button
        type="button"
        className={styles.openButton}
        aria-label={t('operations.open', { label: title, amount: amountText })}
        aria-current={selected || undefined}
        onClick={() => (selectable ? onToggle?.(op.id) : onOpen(op))}
        onDoubleClick={() => onEdit(op)}
        onKeyDown={(e) => {
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            onDelete(op);
          } else if (e.key.toLowerCase() === 'e') {
            e.preventDefault();
            onEdit(op);
          }
        }}
      />
      <ColorSwatch color={category?.color ?? '#7c86a6'} />
      <span className={styles.main}>
        <span className={styles.label}>{title}</span>
        {op.label && category ? <span className={styles.category}>{category.name}</span> : null}
        {meta.length > 0 ? <span className={styles.meta}>{meta}</span> : null}
      </span>
      <Amount
        minor={op.amountMinor}
        formatted={amountText}
        kind={op.kind}
        planned={op.status === 'planned'}
        className={styles.amount}
      />
    </div>
  );

  if (!swipe) return content;
  // Stable structure while swiping (no remount during the gesture).
  return (
    <div className={styles.swipeWrap}>
      {offset !== 0 ? (
        <div
          className={[styles.swipeHint, offset > 0 ? styles.swipeHintDuplicate : ''].join(' ')}
          aria-hidden="true"
        >
          {offset > 0 ? <T id="common.duplicate" /> : <T id="common.delete" />}
        </div>
      ) : null}
      {content}
    </div>
  );
}
