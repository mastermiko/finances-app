/**
 * Tabular projection of the operations, for the CSV export.
 */
import { indexById } from '@/domain/categories/categories';
import { minorToDecimalString } from '@/domain/money/money';
import type { Account, Category, Operation, Tag } from '@/domain/model';

export interface TabularContext {
  readonly categories: readonly Category[];
  readonly accounts: readonly Account[];
  readonly tags: readonly Tag[];
  readonly currency: string;
}

/** Stable, documented column names of the CSV format (see docs/formats.md). */
export const CSV_COLUMNS = [
  'Date',
  'Période',
  'Montant',
  'Devise',
  'Type',
  'Catégorie',
  'Catégorie parente',
  'Libellé',
  'Compte',
  'Tags',
  'Note',
  'Statut',
  'Expression',
  'Identifiant',
  'Groupe virement',
  'Créé le',
  'Modifié le',
] as const;

export const KIND_LABELS = { expense: 'Dépense', income: 'Revenu', transfer: 'Virement' } as const;
export const STATUS_LABELS = { cleared: 'Validée', planned: 'Prévue' } as const;

interface OperationRecord {
  readonly date: string;
  readonly period: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly kind: string;
  readonly category: string;
  readonly parentCategory: string;
  readonly label: string;
  readonly account: string;
  readonly tags: string;
  readonly note: string;
  readonly status: string;
  readonly expression: string;
  readonly id: string;
  readonly transferGroup: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function operationRecords(
  ops: readonly Operation[],
  ctx: TabularContext,
): OperationRecord[] {
  const cats = indexById(ctx.categories);
  const accounts = indexById(ctx.accounts);
  const tags = indexById(ctx.tags);
  return ops.map((op) => {
    const cat = op.categoryId ? cats.get(op.categoryId) : undefined;
    const parent = cat?.parentId ? cats.get(cat.parentId) : undefined;
    return {
      date: op.date ?? '',
      period: op.period,
      amountMinor: op.amountMinor,
      currency: op.currency,
      kind: KIND_LABELS[op.kind],
      category: cat?.name ?? '',
      parentCategory: parent?.name ?? '',
      label: op.label,
      account: accounts.get(op.accountId)?.name ?? '',
      tags: op.tagIds
        .map((id) => tags.get(id)?.name)
        .filter((n): n is string => Boolean(n))
        .join(', '),
      note: op.note,
      status: STATUS_LABELS[op.status],
      expression: op.amountExpression ?? '',
      id: op.id,
      transferGroup: op.transferGroupId ?? '',
      createdAt: op.createdAt,
      updatedAt: op.updatedAt,
    };
  });
}

/** Decimal with comma for French spreadsheets: -12,50 */
export function frenchDecimal(minor: number, currency: string): string {
  return minorToDecimalString(minor, currency).replace('.', ',');
}
