/**
 * Start-up failure screen. It must work before i18n and without the database
 * layer, so its texts are bilingual and inline. Whatever the cause, the data found
 * in the browser can be downloaded from here: the file is read directly, without
 * migration.
 */
import { useState, type ReactNode } from 'react';
import type { BootstrapErrorCode } from '@/data';
import { useUpdate } from './sw';

export type BootErrorCode = BootstrapErrorCode | 'unavailable';

/* eslint-disable local/no-jsx-text */
const TEXTS: Record<BootErrorCode, readonly [string, string]> = {
  dataTooNew: [
    'Vos données ont été enregistrées par une version plus récente de l’application. Rechargez la page pour obtenir la mise à jour.',
    'Your data was saved by a newer version of the app. Reload to get the update.',
  ],
  migrationFailed: [
    'La mise à jour de vos données n’a pas abouti. Elles sont restées dans leur état précédent. Téléchargez-les par sécurité, puis rechargez la page.',
    'Upgrading your data did not complete. It was left unchanged. Download it to be safe, then reload.',
  ],
  backupFailed: [
    'La mise à jour attend : la sauvegarde de sécurité ne peut pas être créée, le plus souvent par manque de place sur l’appareil. Vos données sont intactes. Téléchargez-les, puis continuez.',
    'The update is on hold: the safety backup cannot be created, usually because the device is full. Your data is unchanged. Download it, then continue.',
  ],
  unavailable: [
    'Le stockage du navigateur est indisponible (navigation privée ou stockage bloqué). Autorisez le stockage pour ce site, puis rechargez.',
    'Browser storage is unavailable (private mode or blocked storage). Allow storage for this site, then reload.',
  ],
};

type Download = 'idle' | 'busy' | 'done' | 'empty' | 'failed';

const DOWNLOAD_LABELS: Record<Download, string> = {
  idle: 'Télécharger mes données · Download my data',
  busy: 'Lecture des données… · Reading data…',
  done: 'Télécharger à nouveau · Download again',
  empty: 'Télécharger mes données · Download my data',
  failed: 'Réessayer le téléchargement · Try the download again',
};

export async function downloadRescueFile(): Promise<boolean> {
  const [{ rescueExport }, { downloadBlob }] = await Promise.all([
    import('@/data/rescue'),
    import('@/features/shared/download'),
  ]);
  const file = await rescueExport(__APP_VERSION__, new Date());
  if (!file) return false;
  downloadBlob(file.text, file.fileName, 'application/json');
  return true;
}

export function BootError({
  code,
  onContinue,
}: {
  code: BootErrorCode;
  /** Upgrades without the local backup, once the file is downloaded. */
  onContinue?: () => void;
}): ReactNode {
  const [download, setDownload] = useState<Download>('idle');
  const update = useUpdate((s) => s.update);
  const [fr, en] = TEXTS[code];

  const start = (): void => {
    setDownload('busy');
    downloadRescueFile()
      .then((found) => setDownload(found ? 'done' : 'empty'))
      .catch(() => setDownload('failed'));
  };
  const reload = (): void => {
    // A new version may already be waiting: activate it instead of reloading the old one.
    if (update) void update();
    window.setTimeout(() => window.location.reload(), update ? 1500 : 0);
  };

  return (
    <main className="fatal">
      <h1>Finances</h1>
      <p lang="fr">{fr}</p>
      <p lang="en">{en}</p>
      <p className="fatal-actions">
        <button type="button" onClick={start} disabled={download === 'busy'}>
          {DOWNLOAD_LABELS[download]}
        </button>
        {code === 'backupFailed' && onContinue ? (
          <button type="button" onClick={onContinue} disabled={download !== 'done'}>
            Continuer la mise à jour · Continue
          </button>
        ) : null}
        <button type="button" onClick={reload}>
          Recharger · Reload
        </button>
      </p>
      <p role="status">
        {download === 'done'
          ? 'Fichier enregistré dans vos téléchargements. · File saved to your downloads.'
          : null}
        {download === 'empty'
          ? 'Aucune donnée trouvée dans ce navigateur. · No data found in this browser.'
          : null}
        {download === 'failed'
          ? 'La lecture a échoué. Fermez les autres onglets de l’application et réessayez. · Reading failed. Close the other tabs of the app and try again.'
          : null}
      </p>
    </main>
  );
}
/* eslint-enable local/no-jsx-text */
