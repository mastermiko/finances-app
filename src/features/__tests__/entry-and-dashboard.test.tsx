import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addOperation,
  allLiveOperations,
  getDb,
  kvSet,
  requireSettings,
  runRecurrences,
  saveRecurrence,
  setBudget,
  updateSettings,
} from '@/data';
import { freshDatabase, renderApp, resetEnvironment } from '@/test/render-app';

beforeEach(async () => {
  await freshDatabase();
});
afterEach(async () => {
  await resetEnvironment();
});

async function openEntry(): Promise<HTMLElement> {
  fireEvent.keyDown(document, { key: 'n' });
  return screen.findByRole('dialog');
}

describe('first launch', () => {
  const choose = async (user: ReturnType<typeof userEvent.setup>, name: string) =>
    user.click(await screen.findByRole('button', { name }));

  it('asks three questions, then shows what is left to spend', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'Voyez ce qu’il vous reste à dépenser' }),
    ).toBeInTheDocument();
    await choose(user, 'Continuer');
    await user.type(screen.getByRole('textbox', { name: 'Revenu mensuel' }), 'x');
    await choose(user, 'Continuer');
    expect(await screen.findByText(/Montant invalide/)).toBeInTheDocument();
    await user.clear(screen.getByRole('textbox', { name: 'Revenu mensuel' }));
    await user.type(screen.getByRole('textbox', { name: 'Revenu mensuel' }), '1800');
    await choose(user, 'Continuer');
    await user.click(await screen.findByRole('checkbox', { name: 'Loyer' }));
    await user.type(screen.getByRole('textbox', { name: 'Montant : Loyer' }), '520');
    await user.click(screen.getByRole('checkbox', { name: 'Électricité, gaz' }));
    await user.type(screen.getByRole('textbox', { name: 'Montant : Électricité, gaz' }), '70');
    await choose(user, 'Terminer');
    // 1 800 − 520 − 70, nothing ticked yet; 23 October: 9 days left.
    expect(await screen.findByText(/^1\s210\s€$/)).toBeInTheDocument();
    expect(screen.getByText(/9 jours restants, soit 134\s€ par jour/)).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Encore à payer' });
    expect(
      within(list)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([
      expect.stringContaining('Loyer'),
      expect.stringContaining('Électricité, gazmontant variable'),
    ]);
  });

  it('can be skipped entirely', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp('/');
    await choose(user, 'Continuer');
    await choose(user, 'Passer');
    await choose(user, 'Passer');
    await waitFor(() => expect(router.state.location.pathname).toBe('/charges'));
    expect(await getDb().recurrences.count()).toBe(0);
  });

  it('shows examples and takes only them away', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    await choose(user, 'Essayer avec des exemples');
    expect(await screen.findByText('Ce sont des exemples.')).toBeInTheDocument();
    expect((await allLiveOperations()).length).toBeGreaterThan(40);
    const { defaultAccountId } = await requireSettings();
    const category = (await getDb().categories.toArray())[0];
    await addOperation({
      accountId: defaultAccountId ?? '',
      date: '2026-10-22',
      amountMinor: -1234,
      currency: 'EUR',
      kind: 'expense',
      categoryId: category?.id ?? null,
      label: 'À moi',
    });
    await choose(user, 'Effacer les exemples');
    await waitFor(async () =>
      expect((await allLiveOperations()).map((o) => o.label)).toEqual(['À moi']),
    );
    expect(await getDb().recurrences.count()).toBe(0);
  });
});

describe('entry form', () => {
  it('saves an expense typed with a calculation, keyboard only', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    const dialog = await openEntry();
    const amount = within(dialog).getByRole('textbox', { name: 'Montant' });
    await waitFor(() => expect(amount).toHaveFocus());
    await user.type(amount, '6x15');
    expect(within(dialog).getByText(/Résultat : 90\s€/)).toBeInTheDocument();
    await user.type(within(dialog).getByRole('combobox', { name: /Libellé/ }), 'Restaurant');
    await user.click(within(dialog).getByRole('radio', { name: 'Alimentation' }));
    await user.type(amount, '{Enter}');
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(1));
    const [op] = await allLiveOperations();
    expect(op).toMatchObject({
      amountMinor: -9000,
      amountExpression: '6x15',
      label: 'Restaurant',
      date: '2026-10-23',
      period: '2026-10',
    });
    expect(await screen.findByText(/Opération enregistrée : 90,00\s€/)).toBeInTheDocument();
    // No income yet: the home page says what was spent and offers to add one.
    expect(await screen.findByRole('button', { name: 'Ajouter un revenu' })).toBeInTheDocument();
  });

  it('shows corrective messages and keeps the dialog open', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    const dialog = await openEntry();
    const amount = within(dialog).getByRole('textbox', { name: 'Montant' });
    await user.click(
      within(dialog).getByRole('button', { name: 'Enregistrer', exact: true } as never),
    );
    expect(
      await within(dialog).findByText('Saisissez un montant. Exemples acceptés : 12,50 ou 6x15.'),
    ).toBeInTheDocument();
    await user.type(amount, '5/0');
    await user.type(amount, '{Enter}');
    expect(
      await within(dialog).findByText('Division par zéro. Corrigez le calcul.'),
    ).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, '(1+2');
    await user.type(amount, '{Enter}');
    expect(await within(dialog).findByText(/Parenthèses non fermées/)).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, '0');
    await user.type(amount, '{Enter}');
    expect(
      await within(dialog).findByText('Le montant doit être différent de zéro.'),
    ).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, '12');
    await user.type(amount, '{Enter}');
    expect(await within(dialog).findByText('Choisissez une catégorie.')).toBeInTheDocument();
    expect(await allLiveOperations()).toHaveLength(0);
  });

  it('has a keypad on touch screens, saves income and chains entries', async () => {
    const user = userEvent.setup();
    const matchMedia = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = matchMedia(query);
      return query === '(pointer: coarse)' ? Object.assign(list, { matches: true }) : list;
    });
    await renderApp('/');
    const dialog = await openEntry();
    await user.click(within(dialog).getByRole('radio', { name: 'Revenu' }));
    const amount = within(dialog).getByRole('textbox', { name: 'Montant' });
    expect(amount).toHaveAttribute('inputmode', 'none');
    const keypad = within(dialog).getByRole('group', { name: 'Pavé de calcul' });
    const press = async (...names: string[]) => {
      for (const name of names) {
        await user.click(within(keypad).getByRole('button', { name }));
        await act(async () => new Promise((r) => window.requestAnimationFrame(() => r(undefined))));
      }
    };
    await press('1', '0', '0', 'plus', '2', '5', 'Effacer le dernier caractère', '0');
    expect(amount).toHaveValue('100+20');
    // The device keyboard takes the place of the keypad for the label.
    await user.click(within(dialog).getByRole('combobox', { name: 'Libellé' }));
    expect(within(dialog).queryByRole('group', { name: 'Pavé de calcul' })).not.toBeInTheDocument();
    await user.click(amount);
    vi.restoreAllMocks();
    const incomeTile = within(dialog).getAllByRole('radio', { name: 'Revenu' }).at(-1)!;
    await user.click(incomeTile);
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer, et une autre' }));
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(1));
    expect(amount).toHaveValue('');
    expect((await allLiveOperations())[0]?.amountMinor).toBe(12000);
  });

  it('records an undated charge for a chosen month, a planned item, a note and a new tag', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    const dialog = await openEntry();
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '550');
    await user.type(within(dialog).getByRole('combobox', { name: /Libellé/ }), 'Loyer');
    await user.click(within(dialog).getByRole('radio', { name: 'Logement' }));
    await user.click(within(dialog).getByText('Note, tags et options'));
    await user.click(within(dialog).getByRole('checkbox', { name: /Sans date/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Mois' }), '2026-11');
    await user.type(within(dialog).getByRole('textbox', { name: /Note/ }), 'novembre');
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Nouveau tag + Entrée' }),
      'logement{Enter}',
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'logement', pressed: true }),
      ).toBeInTheDocument(),
    );
    await user.click(within(dialog).getByRole('checkbox', { name: /Prévue, pas encore payée/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Remboursement/ }));
    await user.click(
      within(dialog).getByRole('button', { name: 'Enregistrer', exact: true } as never),
    );
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(1));
    expect((await allLiveOperations())[0]).toMatchObject({
      date: null,
      period: '2026-11',
      status: 'planned',
      note: 'novembre',
      amountMinor: 55000,
    });
  });

  it('suggests labels with their habitual category, then edits and deletes', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    let dialog = await openEntry();
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '2,5');
    await user.type(within(dialog).getByRole('combobox', { name: /Libellé/ }), 'Café');
    await user.click(within(dialog).getByRole('radio', { name: 'Loisirs' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The label index is built from the operations the screen has received:
    // wait for the write, then for the home page to show it.
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(1));
    expect(
      await screen.findByRole('link', { name: /Loisirs/ }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    dialog = await openEntry();
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '3');
    const label = within(dialog).getByRole('combobox', { name: /Libellé/ });
    await user.type(label, 'ca');
    expect(
      await within(dialog).findByRole('option', { name: /Café/ }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(label).toHaveValue('Café');
    expect(within(dialog).getByRole('radio', { name: 'Loisirs' })).toBeChecked();
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '{Enter}');
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(2));

    // Edit the first one directly
    const [first] = await allLiveOperations();
    const { useUi } = await import('@/features/shared/ui-store');
    act(() => useUi.getState().openEntry({ editId: first?.id ?? '' }));
    dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Modifier l’opération')).toBeInTheDocument();
    const amount = within(dialog).getByRole('textbox', { name: 'Montant' });
    await waitFor(() => expect(amount).toHaveValue('2,5'));
    await user.clear(amount);
    await user.type(amount, '4{Enter}');
    await waitFor(async () =>
      expect((await allLiveOperations()).find((o) => o.id === first?.id)?.amountMinor).toBe(-400),
    );
    act(() => useUi.getState().openEntry({ editId: first?.id ?? '' }));
    dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Supprimer' }));
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(1));
    const undo = await screen.findAllByRole('button', { name: 'Annuler' });
    await user.click(undo.at(-1)!);
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(2));
  });

  it('restores a draft and warns when a cap is nearly reached', async () => {
    const user = userEvent.setup();
    await kvSet('entryDraft', {
      form: {
        kind: 'expense',
        amountText: '85',
        label: 'Courses',
        categoryId: null,
        categoryTouched: false,
        date: '2026-10-23',
        undated: false,
        period: '2026-10',
        accountId: (await requireSettings()).defaultAccountId,
        toAccountId: '',
        note: '',
        tagIds: [],
        refund: false,
        planned: false,
      },
      savedAt: '2026-10-23T09:00:00.000Z',
    });
    const food = (await getDb().categories.toArray()).find((c) => c.name === 'Alimentation');
    await setBudget('2026-10', food?.id ?? null, 10000, false);
    await updateSettings({ showCaps: true });
    await renderApp('/');
    const dialog = await openEntry();
    expect(await within(dialog).findByText('Brouillon restauré.')).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Montant' })).toHaveValue('85');
    await user.click(within(dialog).getByRole('radio', { name: 'Alimentation' }));
    await user.click(
      within(dialog).getByRole('button', { name: 'Enregistrer', exact: true } as never),
    );
    expect(
      await screen.findByText('Alimentation : 80 % du plafond est atteint'),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('meter', { name: 'Plafond : Alimentation' }),
    ).toBeInTheDocument();
  });

  it('ticks a charge to pay instead of counting the expense twice', async () => {
    const user = userEvent.setup();
    const { defaultAccountId } = await requireSettings();
    const category = (await getDb().categories.toArray()).find((c) => c.name === 'Abonnements');
    await saveRecurrence({
      name: 'Internet',
      template: {
        accountId: defaultAccountId ?? '',
        toAccountId: null,
        amountMinor: -3000,
        currency: 'EUR',
        kind: 'expense',
        categoryId: category?.id ?? null,
        label: 'Internet',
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
    await runRecurrences();
    await renderApp('/');
    const dialog = await openEntry();
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '31');
    await user.type(within(dialog).getByRole('combobox', { name: 'Libellé' }), 'Internet');
    await user.click(within(dialog).getByRole('radio', { name: 'Abonnements' }));
    expect(
      within(dialog).getByRole('checkbox', { name: /Payer la charge « Internet »/ }),
    ).toBeChecked();
    await user.type(within(dialog).getByRole('textbox', { name: 'Montant' }), '{Enter}');
    expect(await screen.findByText('« Internet » payée')).toBeInTheDocument();
    const october = async () => (await allLiveOperations()).filter((o) => o.period === '2026-10');
    expect(await october()).toMatchObject([
      { status: 'cleared', amountMinor: -3100, date: '2026-10-23' },
    ]);
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    await waitFor(async () =>
      expect(await october()).toMatchObject([
        { status: 'planned', amountMinor: -3000, date: null },
      ]),
    );
  });
});
