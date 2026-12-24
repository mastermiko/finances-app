import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { updateSettings, type SettingsPatch } from '@/data';
import { T, useT } from '@/i18n';
import { Switch } from '@/ui';
import { reportError } from '../shared/actions';
import { useAppData } from '../shared/app-data';
import styles from './settings.module.css';

/** Spending caps are optional: off for a new user, on for those who had envelopes. */
export default function CapsSettings(): ReactNode {
  const t = useT();
  const { settings } = useAppData();
  const save = (patch: SettingsPatch): void => {
    void updateSettings(patch).catch((e: unknown) => reportError(e, t));
  };
  return (
    <div className={styles.stack}>
      <p className={styles.text}>
        <T id="caps.intro" />
      </p>
      <Switch
        label={<T id="caps.show" />}
        checked={settings.showCaps}
        onChange={(showCaps) => save({ showCaps })}
      />
      {settings.showCaps ? (
        <>
          <Switch
            label={<T id="settings.autoRenew" />}
            description={<T id="settings.autoRenewHint" />}
            checked={settings.budgetAutoRenew}
            onChange={(budgetAutoRenew) => save({ budgetAutoRenew })}
          />
          <p>
            <Link to="/caps">
              <T id="caps.editAll" />
            </Link>
          </p>
        </>
      ) : null}
    </div>
  );
}
