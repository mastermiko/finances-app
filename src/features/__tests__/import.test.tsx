import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  allLiveOperations,
  getDb,
  payOccurrence,
  readSnapshot,
  requireSettings,
  runRecurrences,
  saveRecurrence,
} from '@/data';
import { serializeExport } from '@/io/json/export-json';
import { encryptText } from '@/io/crypto/encryption';
import { freshDatabase, renderApp, resetEnvironment } from '@/test/render-app';

const V1_BACKUP = resolve(process.cwd(), 'src/test/fixtures/migrations/v1-historique.json');

function file(content: BlobPart, name: string, type = 'application/octet-stream'): File {
  return new File([content], name, { type });
}

async function choose(f: File): Promise<void> {
  // The native input is hidden; the visible "Choose a file" button opens it.
  await screen.findByRole('button', { name: 'Choisir un fichier' });
  const input = document.querySelector<HTMLInputElement>('input[type=file]');
  if (!input) throw new Error('file input not found');
  fireEvent.change(input, { target: { files: [f] } });
}

async function seedCharges(): Promise<{ rent: string; internet: string }> {
  const { defaultAccountId } = await requireSettings();
  const category = (await getDb().categories.toArray()).find((c) => c.name === 'Logement');
  const charge = async (name: string, amountMinor: number): Promise<string> => {
    const rec = await saveRecurrence({
      name,
      template: {
        accountId: defaultAccountId ?? '',
        toAccountId: null,
        amountMinor,
        currency: 'EUR',
        kind: 'expense',
        categoryId: category?.id ?? null,
        label: name,
        note: '',
        tagIds: [],
      },
      rule: 'FREQ=MONTHLY;INTERVAL=1',
      dtstart: '2026-10-01',
      undated: true,
      variableAmount: false,
      settleAtPeriodEnd: true,
      autoConfirm: false,
      active: true,
    });
    return rec.id;
  };
  const rent = await charge('Loyer', -52000);
  const internet = await charge('Internet', -2999);
  await runRecurrences();
  const due = (await allLiveOperations()).find(
    (o) => o.recurrenceId === internet && o.period === '2026-10',
  );
  await payOccurrence(due?.id ?? '');
  return { rent, internet };
}

beforeEach(async () => {
  await freshDatabase();
});
afterEach(async () => {
  await resetEnvironment();
});

describe('import screen', () => {
  it('ticks the charges found in a bank statement, and puts them back when undone', async () => {
    const user = userEvent.setup();
    const { rent, internet } = await seedCharges();
    await renderApp('/import');
    const csv = [
      'Date;Montant;Libellé',
      '02/10/2026;-520,00;VIR LOYER OCTOBRE', // to pay: ticked
      '05/10/2026;-31,20;PRLV INTERNET', // already ticked by hand: skipped
      '06/10/2026;-12,40;Courses',
    ].join('\n');
    await choose(file(csv, 'releve.csv', 'text/csv'));
    await user.click(await screen.findByRole('button', { name: 'Continuer' }));
    expect(await screen.findByRole('checkbox', { name: /Marquer « Loyer » payée/ })).toBeChecked();
    expect(screen.getByText(/« Internet » déjà cochée/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Importer 2 opérations' }));
    expect(await screen.findByText('2 opérations importées.')).toBeInTheDocument();

    const october = async (id: string) =>
      (await allLiveOperations()).filter((o) => o.recurrenceId === id && o.period === '2026-10');
    expect(await october(rent)).toMatchObject([
      { label: 'Loyer', status: 'cleared', date: '2026-10-02', note: 'VIR LOYER OCTOBRE' },
    ]);
    // Counted once, although it was both ticked and in the statement.
    expect(await october(internet)).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Annuler cet import' }));
    await waitFor(async () =>
      expect(await october(rent)).toMatchObject([{ status: 'planned', date: null }]),
    );
    expect(await october(internet)).toMatchObject([{ status: 'cleared' }]);
  });

  it('flags duplicates on a second import and lets the user decide', async () => {
    const user = userEvent.setup();
    await renderApp('/import');
    const csv = 'Date;Montant;Libellé\n02/10/2026;-5,00;Café\n03/10/2026;-6,00;CAFE\n';
    await choose(file(csv, 'releve.csv', 'text/csv'));
    await user.click(await screen.findByRole('button', { name: 'Continuer' }));
    await user.click(await screen.findByRole('button', { name: 'Importer 2 opérations' }));
    expect(await screen.findByText(/libellé écrit de plusieurs façons/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Importer un autre fichier' }));
    await choose(file(csv, 'releve.csv', 'text/csv'));
    await user.click(await screen.findByRole('button', { name: 'Continuer' }));
    expect(await screen.findByRole('heading', { name: /doublons possibles/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Importer tous' }));
    expect(screen.getByRole('button', { name: 'Importer 2 opérations' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ignorer tous' }));
    expect(screen.getByRole('button', { name: /^Importer 0 opération/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
  });

  it('restores a backup of version 1, even with a damaged record', async () => {
    const user = userEvent.setup();
    const v1 = JSON.parse(readFileSync(V1_BACKUP, 'utf8')) as {
      data: { operations: { amountMinor: unknown }[] };
    };
    const count = v1.data.operations.length;
    const [first] = v1.data.operations;
    if (first) first.amountMinor = 'abc';
    await renderApp('/import');
    await choose(file(JSON.stringify(v1), 'v1.json'));
    expect(await screen.findByText(/1 élément illisible sera ignoré/)).toBeInTheDocument();
    expect(screen.getByText(/convertie automatiquement/)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Importer quand même/ }));
    await user.click(screen.getByRole('button', { name: 'Restaurer la sauvegarde' }));
    await waitFor(async () => expect(await getDb().operations.count()).toBe(count - 1));
    expect(await getDb().importBatches.count()).toBe(4);
  });

  it('restores a JSON backup and an encrypted backup', async () => {
    const user = userEvent.setup();
    const snapshot = await readSnapshot();
    const { text } = await serializeExport(snapshot, '1.0.0', '2026-10-23T10:00:00.000Z');
    await renderApp('/import');
    await choose(file(text, 'finances.json', 'application/json'));
    expect(await screen.findByText('Somme de contrôle vérifiée')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Fusionner' }));
    await user.click(screen.getByRole('radio', { name: 'Remplacer' }));
    await user.click(screen.getByRole('button', { name: 'Restaurer la sauvegarde' }));
    expect(await screen.findByText(/opération importée\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Annuler cet import' }));
    await user.click(screen.getByRole('button', { name: 'Importer un autre fichier' }));

    const tampered = text.replace('"Logement"', '"Maison"');
    await choose(file(tampered, 'modifie.json'));
    expect(await screen.findByText(/La somme de contrôle ne correspond pas/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restaurer la sauvegarde' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /Importer quand même/ }));
    expect(screen.getByRole('button', { name: 'Restaurer la sauvegarde' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Annuler' }));

    const encrypted = await encryptText(text, 'motdepasse', 100_000);
    await choose(file(encrypted, 'sauvegarde.finances.enc'));
    const password = await screen.findByLabelText('Mot de passe de la sauvegarde');
    await user.type(password, 'faux{Enter}');
    expect(
      await screen.findByText('Mot de passe incorrect, ou fichier endommagé.'),
    ).toBeInTheDocument();
    await user.clear(password);
    await user.type(password, 'motdepasse{Enter}');
    expect(
      await screen.findByText('Somme de contrôle vérifiée', {}, { timeout: 10000 }),
    ).toBeInTheDocument();
  });

  it('maps bank CSV columns, remembers them, and explains other formats', async () => {
    const user = userEvent.setup();
    await renderApp('/import');
    const csv =
      'Date opération;Libellé;Montant\n01/10/2026;CB CAFE;-2,50\n02/10/2026;VIR SALAIRE;1240,00\n';
    await choose(file(csv, 'releve.csv', 'text/csv'));
    expect(await screen.findByText('Colonnes du relevé')).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Aperçu du fichier' });
    expect(within(region).getByText('CB CAFE')).toBeInTheDocument();
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Format de date' }),
      'dd/MM/yyyy',
    );
    await user.click(screen.getByRole('button', { name: 'Continuer' }));
    expect(await screen.findByText(/Aperçu de releve.csv/)).toBeInTheDocument();
    expect(screen.getByText('À classer')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Importer 2 opérations' }));
    expect(await screen.findByText('2 opérations importées.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Importer un autre fichier' }));

    await choose(file('<OFX></OFX>', 'releve.ofx'));
    expect(await screen.findByText(/choisissez l’export CSV du relevé/)).toBeInTheDocument();
    await choose(file('x', 'comptes.xlsx'));
    expect(await screen.findByText(/Un tableur s’importe en CSV/)).toBeInTheDocument();
    await choose(file('x', 'image.png'));
    expect(await screen.findByText(/Format non pris en charge/)).toBeInTheDocument();
    await choose(file('{"a":1}', 'autre.json'));
    expect(await screen.findByText(/n’est pas une sauvegarde/)).toBeInTheDocument();
    const big = new File([new Uint8Array(21 * 1024 * 1024)], 'big.csv');
    await choose(big);
    expect(await screen.findByText(/Fichier trop volumineux/)).toBeInTheDocument();
  });
});
