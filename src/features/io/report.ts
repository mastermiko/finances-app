/**
 * Downloadable import report (Markdown): what was imported, skipped and rejected.
 */
import type { ParsedImport, RejectedRow } from '@/io/import-types';
import type { Formatters } from '@/i18n/format';
import type { MessageId, Translate } from '@/i18n';
import type { ResolvedImport } from './resolve';

const esc = (text: string): string => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export const REJECT_MESSAGES: Record<RejectedRow['reason'], MessageId> = {
  noAmount: 'reject.noAmount',
  invalidAmount: 'reject.invalidAmount',
  zeroAmount: 'reject.zeroAmount',
  invalidDate: 'reject.invalidDate',
  unparsableRow: 'reject.unparsableRow',
};

export function buildImportReport(
  parsed: ParsedImport,
  resolved: ResolvedImport,
  outcome: {
    imported: number;
    skippedDuplicates: number;
    mode: 'merge' | 'replace';
    importedAt: string;
  },
  t: Translate,
  fmt: Formatters,
): string {
  const lines: string[] = [];
  lines.push(`# ${t('report.title')}`, '');
  lines.push(`- ${t('report.file')} : ${parsed.fileName}`);
  lines.push(`- ${t('report.fileHash')} : \`${parsed.fileHash}\``);
  lines.push(`- ${t('report.date')} : ${fmt.dateTime(outcome.importedAt)}`);
  lines.push(
    `- ${t('report.mode')} : ${t(outcome.mode === 'merge' ? 'import.mode.merge' : 'import.mode.replace')}`,
  );
  lines.push(`- ${t('report.imported')} : ${outcome.imported}`);
  lines.push(`- ${t('report.duplicatesSkipped')} : ${outcome.skippedDuplicates}`);
  lines.push(`- ${t('report.rejected')} : ${parsed.rejected.length}`);
  if (resolved.periodFrom && resolved.periodTo) {
    lines.push(
      `- ${t('report.periods')} : ${fmt.period(resolved.periodFrom)} → ${fmt.period(resolved.periodTo)}`,
    );
  }
  lines.push(`- ${t('report.income')} : ${fmt.money(resolved.incomeMinor)}`);
  lines.push(`- ${t('report.expense')} : ${fmt.money(-resolved.expenseMinor)}`);
  lines.push('');

  if (resolved.newCategories.length > 0) {
    lines.push(`## ${t('report.categoriesCreated')}`, '');
    for (const c of resolved.newCategories) lines.push(`- ${esc(c.name)}`);
    lines.push('');
  }

  lines.push(`## ${t('report.categories')}`, '');
  for (const c of resolved.categoryCounts) lines.push(`- ${esc(c.name)} : ${c.count}`);
  lines.push('');

  if (parsed.rejected.length > 0) {
    lines.push(`## ${t('report.rejectedLines')}`, '');
    lines.push(
      `| ${t('report.col.where')} | ${t('report.col.reason')} | ${t('report.col.content')} |`,
    );
    lines.push('|---|---|---|');
    for (const r of parsed.rejected) {
      lines.push(
        `| ${esc(t('report.sourceLine', { row: r.source.row }))} | ${esc(t(REJECT_MESSAGES[r.reason]))} | ${esc(r.raw.map((x) => JSON.stringify(x)).join(', '))} |`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}
