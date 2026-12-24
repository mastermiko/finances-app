/**
 * Format-independent result of parsing an import file (worker side). Rows still
 * reference categories by name; they are resolved against the database on the
 * main thread (see features/import).
 */
import type { CivilDate, Period } from '@/domain/common/civil-date';
import type { ImportSource } from '@/domain/model';

export interface RowSource {
  /** 1-based line number. */
  readonly row: number;
}

export interface IncomingRow {
  readonly source: RowSource;
  readonly date: CivilDate | null;
  /** Explicit budget month; derived from the date when null. */
  readonly period: Period | null;
  readonly amountMinor: number;
  readonly amountExpression: string | null;
  /** Category name as written in the file; null → rules, history or fallback. */
  readonly categoryName: string | null;
  /** Parent category name (own CSV format). */
  readonly parentCategoryName?: string | null;
  readonly kind: 'expense' | 'income' | 'transfer';
  readonly label: string;
  readonly note: string;
  readonly accountName?: string | null;
  readonly tagNames?: readonly string[];
  readonly status?: 'cleared' | 'planned';
  /** Transfer group of the app's own CSV format. */
  readonly externalId?: string | null;
}

export type RejectReason =
  'noAmount' | 'invalidAmount' | 'zeroAmount' | 'invalidDate' | 'unparsableRow';

export interface RejectedRow {
  readonly source: RowSource;
  readonly reason: RejectReason;
  readonly raw: readonly string[];
}

export interface ParsedImport {
  readonly source: ImportSource;
  readonly fileName: string;
  readonly fileHash: string;
  readonly rows: readonly IncomingRow[];
  readonly rejected: readonly RejectedRow[];
  /** Header row of tabular files, for the column-mapping assistant. */
  readonly headers?: readonly string[];
}
