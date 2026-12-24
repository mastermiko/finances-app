import type { ReactNode } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { T, useT, type Translate } from '@/i18n';
import { Button } from '@/ui';
import { useUpdate } from './sw';
import { useUpgradeNotice } from './upgrade-notice';
import styles from './Layout.module.css';

async function exportNow(t: Translate): Promise<void> {
  const { exportJson } = await import('@/features/io/export-actions');
  await exportJson(t);
}

/** A new version is waiting; nothing changes until the user reloads. */
export function UpdateBanner(): ReactNode {
  const t = useT();
  const { needRefresh, update, dismiss } = useUpdate();
  const summary = useUpgradeNotice((s) => s.summary);
  if (needRefresh) {
    return (
      <div className={styles.banner} role="status">
        <p>
          <T id="update.available" />
        </p>
        <Button size="sm" variant="ghost" onClick={dismiss}>
          <T id="update.later" />
        </Button>
        <Button size="sm" icon={<Download />} onClick={() => void exportNow(t)}>
          <T id="update.export" />
        </Button>
        <Button size="sm" variant="primary" icon={<RefreshCw />} onClick={() => void update?.()}>
          <T id="update.reload" />
        </Button>
      </div>
    );
  }
  return summary ? <UpgradeNotice /> : null;
}

/** After an upgrade: what was kept, once. */
function UpgradeNotice(): ReactNode {
  const t = useT();
  const { summary, dismiss } = useUpgradeNotice();
  if (!summary) return null;
  return (
    <div className={styles.banner} role="status">
      <p>
        <T id="upgrade.done" values={{ count: summary.operationCount }} />
        {summary.skipped > 0 ? (
          <>
            {' '}
            <T id="upgrade.skipped" values={{ count: summary.skipped }} />
          </>
        ) : null}
      </p>
      <Button size="sm" icon={<Download />} onClick={() => void exportNow(t).then(dismiss)}>
        <T id="upgrade.export" />
      </Button>
      <Button size="sm" variant="primary" onClick={dismiss}>
        <T id="common.close" />
      </Button>
    </div>
  );
}
