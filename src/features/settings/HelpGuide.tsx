import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { T, useT, type MessageId } from '@/i18n';
import styles from './settings.module.css';

const PARAGRAPHS = {
  start: ['help.start.1', 'help.start.2', 'help.start.3'],
  charges: [
    'help.charges.1',
    'help.charges.2',
    'help.charges.3',
    'help.charges.4',
    'help.charges.5',
  ],
  entry: ['help.entry.1', 'help.entry.2', 'help.entry.3', 'help.entry.4'],
  operations: ['help.operations.1', 'help.operations.2', 'help.operations.3'],
  caps: ['help.caps.1', 'help.caps.2'],
  import: ['help.import.1', 'help.import.2', 'help.import.3'],
  backup: ['help.backup.1', 'help.backup.2', 'help.backup.3'],
} as const satisfies Record<string, readonly MessageId[]>;
type Page = keyof typeof PARAGRAPHS;

const SHORTCUTS = [
  ['keys.n', 'help.shortcuts.new'],
  ['keys.enter', 'help.shortcuts.save'],
  ['keys.ctrlEnter', 'help.shortcuts.saveNew'],
  ['keys.escape', 'help.shortcuts.close'],
  ['keys.e', 'help.shortcuts.edit'],
  ['keys.delete', 'help.shortcuts.delete'],
] as const;

/** Built-in user guide: one question per line, opened on demand. */
export default function HelpGuide(): ReactNode {
  const t = useT();
  return (
    <div className={styles.guide}>
      {(Object.keys(PARAGRAPHS) as Page[]).map((page, i) => (
        <details key={page} open={i === 0}>
          <summary>
            <T id={`help.${page}.title`} />
            <ChevronDown aria-hidden="true" />
          </summary>
          {PARAGRAPHS[page].map((id) => (
            <p key={id}>
              <T id={id} />
            </p>
          ))}
        </details>
      ))}
      <details>
        <summary>
          <T id="help.shortcuts.title" />
          <ChevronDown aria-hidden="true" />
        </summary>
        <dl className={styles.list}>
          {SHORTCUTS.map(([key, id]) => (
            <div key={id} className={styles.item}>
              <dt>
                <kbd className={styles.kbd}>{t(key)}</kbd>
              </dt>
              <dd className={styles.itemMain}>
                <T id={id} />
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
