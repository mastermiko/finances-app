import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addOperation,
  allLiveOperations,
  createAccount,
  getDb,
  queries,
  requireSettings,
  runRecurrences,
  setClock,
} from '@/data';
import { freshDatabase, renderApp, resetEnvironment } from '@/test/render-app';

beforeEach(async () => freshDatabase());
afterEach(resetEnvironment);

type User = ReturnType<typeof userEvent.setup>;

const charges = () => screen.getByRole('list', { name: 'Charges fixes' });
const line = (name: RegExp) => within(charges()).getByRole('button', { name });
const october = async () => (await allLiveOperations()).filter((o) => o.period === '2026-10');

async function addCharge(user: User, name: string, amount: string, category: string) {
  await user.type(screen.getByRole('textbox', { name: 'Nom' }), name);
  await user.type(screen.getByRole('textbox', { name: 'Montant' }), amount);
  await user.click(screen.getByRole('button', { name: 'Ajouter' }));
  // First time this name is seen: the form asks for the category, and nothing else.
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('textbox', { name: 'Nom' })).toHaveValue(name);
  await user.click(within(dialog).getByRole('radio', { name: category }));
  await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

describe('fixed charges screen', () => {
  it('creates a charge with a name, an amount and a category, then ticks and unticks it', async () => {
    const user = userEvent.setup();
    await renderApp('/charges');
    expect(await screen.findByText(/Notez ici ce qui revient chaque mois/)).toBeInTheDocument();
    await addCharge(user, 'Loyer', '520', 'Logement');
    await screen.findByText(/à payer sur 520\s€/);
    await user.click(line(/Loyer/));
    expect(await screen.findByText('« Loyer » payée')).toBeInTheDocument();
    await waitFor(() => expect(line(/Loyer/)).toHaveAttribute('aria-pressed', 'true'));
    expect(await october()).toMatchObject([{ status: 'cleared', date: null }]);
    // The date is offered, never asked for.
    await user.click(screen.getByRole('button', { name: 'Dater d’aujourd’hui' }));
    await waitFor(async () => expect(await october()).toMatchObject([{ date: '2026-10-23' }]));
    await user.click(line(/Loyer/));
    await waitFor(async () => expect(await october()).toMatchObject([{ status: 'planned' }]));
  });

  it('asks for the actual amount of a variable charge', async () => {
    const user = userEvent.setup();
    await renderApp('/charges');
    await user.click(await screen.findByRole('button', { name: 'Ajouter' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(within(dialog).getByText('Donnez un nom à cette ligne.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Montant invalide/)).toBeInTheDocument();
    expect(within(dialog).getByText('Choisissez une catégorie.')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'Nom' }), 'Électricité');
    await user.type(within(dialog).getByRole('textbox', { name: /Montant/ }), '70');
    await user.click(within(dialog).getByRole('radio', { name: 'Logement' }));
    await user.click(within(dialog).getByRole('switch', { name: /Montant variable/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await user.click(await screen.findByRole('button', { name: /Électricité.*≈ 70/ }));
    const ask = await screen.findByRole('dialog', { name: /montant réel/ });
    const amount = within(ask).getByRole('textbox', { name: 'Montant de ce mois-ci' });
    await user.clear(amount);
    await user.type(amount, '83,12{Enter}');
    await waitFor(async () =>
      expect(await october()).toMatchObject([{ status: 'cleared', amountMinor: -8312 }]),
    );
  });

  it('edits, skips a month, stops, resumes and deletes', async () => {
    const user = userEvent.setup();
    await renderApp('/charges');
    await addCharge(user, 'Internet', '30', 'Abonnements');
    const openCharge = async (): Promise<HTMLElement> => {
      const edit = screen.queryByRole('button', { name: 'Modifier' });
      if (edit) await user.click(edit);
      await user.click(line(/Internet/));
      return screen.findByRole('dialog');
    };
    await screen.findByRole('button', { name: 'Modifier' });
    let dialog = await openCharge();
    const amount = within(dialog).getByRole('textbox', { name: 'Montant' });
    await user.clear(amount);
    await user.type(amount, '35');
    await user.click(within(dialog).getByRole('switch', { name: /Prévoir une date/ }));
    await user.clear(within(dialog).getByLabelText('À partir du'));
    await user.type(within(dialog).getByLabelText('À partir du'), '2026-10-05');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () =>
      expect(await october()).toMatchObject([{ amountMinor: -3500, date: '2026-10-05' }]),
    );
    expect(await screen.findByText('le 5')).toBeInTheDocument();

    dialog = await openCharge();
    await user.click(within(dialog).getByRole('button', { name: 'Ignorer ce mois-ci' }));
    expect(await screen.findByText('ignorée ce mois-ci')).toBeInTheDocument();
    expect(await october()).toEqual([]);
    dialog = await openCharge();
    await user.click(within(dialog).getByRole('button', { name: 'Remettre ce mois-ci' }));
    await waitFor(async () => expect(await october()).toHaveLength(1));

    dialog = await openCharge();
    await user.click(within(dialog).getByRole('button', { name: 'Arrêter' }));
    await screen.findByRole('heading', { name: 'Arrêtées' });
    await user.click(await screen.findByRole('button', { name: /Internet/ }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Reprendre' }));
    await waitFor(async () => expect(await october()).toHaveLength(1));

    await waitFor(() => expect(charges()).toBeInTheDocument());
    dialog = await openCharge();
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Supprimer' }));
    await waitFor(async () => expect(await getDb().recurrences.count()).toBe(0));
    expect(await allLiveOperations()).toEqual([]);
  });

  it('proposes habits as charges, and stops proposing on request', async () => {
    const user = userEvent.setup();
    const { defaultAccountId } = await requireSettings();
    const category = (await getDb().categories.toArray()).find((c) => c.name === 'Abonnements');
    for (const [label, amountMinor] of [
      ['Musique', -999],
      ['Journal', -500],
    ] as const) {
      for (const month of ['07', '08', '09']) {
        await addOperation({
          accountId: defaultAccountId ?? '',
          date: `2026-${month}-03`,
          amountMinor,
          currency: 'EUR',
          kind: 'expense',
          categoryId: category?.id ?? null,
          label,
        });
      }
    }
    await renderApp('/charges');
    await user.click(await screen.findByRole('button', { name: 'Non, ne plus proposer Journal' }));
    await waitFor(() => expect(screen.queryByText('Journal')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Ajouter Musique aux charges fixes' }));
    expect(await screen.findByText('« Musique » ajoutée aux charges fixes')).toBeInTheDocument();
    await waitFor(() => expect(line(/Musique/)).toBeInTheDocument());
    expect(screen.queryByText('Ces dépenses reviennent chaque mois')).not.toBeInTheDocument();
    // Known name from now on: added without opening the form.
    await user.type(screen.getByRole('textbox', { name: 'Nom' }), 'journal');
    await user.type(screen.getByRole('textbox', { name: 'Montant' }), '5{Enter}');
    expect(
      await screen.findByText('« journal » ajoutée, catégorie Abonnements'),
    ).toBeInTheDocument();
  });

  it('handles fixed income and savings, and reports what past months left open', async () => {
    const user = userEvent.setup();
    await createAccount({
      name: 'Livret',
      type: 'savings',
      currency: 'EUR',
      openingBalanceMinor: 0,
      openingDate: null,
    });
    const { router } = await renderApp('/charges');
    await user.click(await screen.findByRole('button', { name: 'Ajouter un revenu fixe' }));
    let dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Nom' }), 'Salaire');
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '1800');
    await user.click(within(dialog).getAllByRole('radio', { name: 'Revenu' }).at(-1)!);
    await user.click(within(dialog).getByRole('switch', { name: /Compté comme reçu/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await screen.findByRole('list', { name: 'Revenus fixes' });

    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    dialog = await screen.findByRole('dialog');
    // The kind of line comes first; a category may well be called the same.
    await user.click(within(dialog).getAllByRole('radio', { name: 'Épargne' })[0]!);
    await user.type(within(dialog).getByRole('textbox', { name: 'Nom' }), 'Livret');
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '100');
    expect(within(dialog).getByRole('combobox', { name: 'Vers le compte' })).toHaveDisplayValue(
      'Livret',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    // One line for the transfer, not one per account.
    await waitFor(() => expect(within(charges()).getAllByRole('button')).toHaveLength(1));
    expect((await queries.recurrences()).map((r) => r.template.kind).sort()).toEqual([
      'income',
      'transfer',
    ]);

    setClock(() => new Date('2026-11-04T10:00:00.000Z'));
    await runRecurrences();
    await router.navigate({ to: '/' });
    await router.navigate({ to: '/charges' });
    expect(
      await screen.findByText(/Une charge d’un mois passé n’est pas confirmée/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Voir' }));
    expect(await screen.findByText('Octobre 2026')).toBeInTheDocument();
  });

  /** A line of the month without a date, the way people noted their charges before. */
  async function byHand(label: string, amountMinor: number, category: string) {
    const { defaultAccountId } = await requireSettings();
    const found = (await getDb().categories.toArray()).find((c) => c.name === category);
    return addOperation({
      accountId: defaultAccountId ?? '',
      date: null,
      period: '2026-10',
      amountMinor,
      currency: 'EUR',
      kind: amountMinor > 0 ? 'income' : 'expense',
      categoryId: found?.id ?? null,
      label,
    });
  }

  it('opens the same menu for a line entered by hand, which can come back every month', async () => {
    const user = userEvent.setup();
    await byHand('Internet', -2500, 'Abonnements');
    await renderApp('/charges');
    // Told apart, but ticked and unticked like any other.
    await screen.findByText('ce mois-ci seulement');
    await user.click(line(/Internet/));
    await waitFor(async () => expect(await october()).toMatchObject([{ status: 'planned' }]));
    await user.click(line(/Internet/));
    await waitFor(async () => expect(await october()).toMatchObject([{ status: 'cleared' }]));

    await user.click(screen.getByRole('button', { name: 'Modifier' }));
    await user.click(line(/Internet/));
    let dialog = await screen.findByRole('dialog', { name: 'Modifier la charge' });
    expect(within(dialog).getByRole('textbox', { name: 'Nom' })).toHaveValue('Internet');
    const repeats = within(dialog).getByRole('switch', { name: /Revient chaque mois/ });
    expect(repeats).not.toBeChecked();
    expect(within(dialog).getByText('Octobre 2026 seulement.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('switch', { name: /Montant variable/ })).toBeNull();
    await user.click(repeats);
    expect(within(dialog).getByRole('switch', { name: /Montant variable/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () => expect(await getDb().recurrences.count()).toBe(1));
    await waitFor(() => expect(screen.queryByText('ce mois-ci seulement')).toBeNull());
    expect(within(charges()).getAllByRole('button')).toHaveLength(1);
    expect(await october()).toMatchObject([{ status: 'cleared', amountMinor: -2500 }]);

    // And back: it stays this month, and only this month.
    await user.click(line(/Internet/));
    dialog = await screen.findByRole('dialog', { name: 'Modifier la charge' });
    await user.click(within(dialog).getByRole('switch', { name: /Revient chaque mois/ }));
    expect(within(dialog).getByText(/Elle ne reviendra plus/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () => expect(await getDb().recurrences.count()).toBe(0));
    expect((await allLiveOperations()).map((o) => o.period)).toEqual(['2026-10']);
    expect(await screen.findByText('ce mois-ci seulement')).toBeInTheDocument();
  });

  it('changes and deletes a line entered by hand', async () => {
    const user = userEvent.setup();
    await byHand('Salaire', 168800, 'Revenu');
    await renderApp('/charges');
    await user.click(await screen.findByRole('button', { name: 'Modifier' }));
    const income = () => within(screen.getByRole('list', { name: 'Revenus fixes' }));
    await user.click(income().getByRole('button', { name: /Salaire/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Modifier le revenu' });
    const amount = within(dialog).getByRole('textbox', { name: 'Montant' });
    await user.clear(amount);
    await user.type(amount, '1700');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () => expect(await october()).toMatchObject([{ amountMinor: 170000 }]));
    expect(await getDb().recurrences.count()).toBe(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(income().getByRole('button', { name: /Salaire/ }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    await waitFor(async () => expect(await october()).toEqual([]));
    await user.click(await screen.findByRole('button', { name: 'Annuler' }));
    await waitFor(async () => expect(await october()).toHaveLength(1));
  });

  it('takes over the line already there when a charge of the same name is added', async () => {
    const user = userEvent.setup();
    await byHand('Cantine', -1500, 'Alimentation');
    await renderApp('/charges');
    await user.type(await screen.findByRole('textbox', { name: 'Nom' }), 'cantine');
    await user.type(screen.getByRole('textbox', { name: 'Montant' }), '15{Enter}');
    expect(await screen.findByText('« cantine » ajoutée, catégorie Alimentation')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('ce mois-ci seulement')).toBeNull());
    expect(within(charges()).getAllByRole('button')).toHaveLength(1);
    expect(await october()).toHaveLength(1);
  });

  it('starts a charge in the coming month on screen, not before', async () => {
    const user = userEvent.setup();
    await byHand('Cantine', -1500, 'Alimentation');
    await renderApp('/charges?m=%222026-11%22');
    await user.type(await screen.findByRole('textbox', { name: 'Nom' }), 'Cantine');
    await user.type(screen.getByRole('textbox', { name: 'Montant' }), '15{Enter}');
    await waitFor(async () => expect(await getDb().recurrences.count()).toBe(1));
    await waitFor(async () =>
      expect((await allLiveOperations()).map((o) => o.period).sort()).toEqual([
        '2026-10',
        '2026-11',
      ]),
    );
  });
});
