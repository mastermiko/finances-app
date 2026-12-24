import type { ReactNode } from 'react';
import { useT, type MessageId } from '@/i18n';
import { useFormat } from '@/i18n/format';
import { MonthTitle } from '@/ui';
import { useAppData } from './app-data';
import styles from './MonthHeader.module.css';

/** Header of the monthly screens: the month is the title, actions sit on the right. */
export function MonthHeader({
  page,
  period,
  onChange,
  actions,
}: {
  readonly page: MessageId;
  readonly period: string;
  readonly onChange: (period: string) => void;
  readonly actions?: ReactNode;
}): ReactNode {
  const t = useT();
  const fmt = useFormat();
  const { currentPeriod } = useAppData();
  return (
    <header className={styles.header}>
      <MonthTitle
        page={t(page)}
        period={period}
        current={currentPeriod}
        onChange={onChange}
        format={fmt.period}
        monthName={fmt.monthName}
        labels={{
          choose: t('month.choose'),
          previous: t('common.previousMonth'),
          next: t('common.nextMonth'),
          previousYear: t('month.previousYear'),
          nextYear: t('month.nextYear'),
          today: t('month.today'),
          close: t('common.close'),
        }}
      />
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </header>
  );
}
