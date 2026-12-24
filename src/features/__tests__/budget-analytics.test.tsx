import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDb,
  saveGoal,
  setBudget,
  createTag,
  bulkUpdateOperations,
  allLiveOperations,
  setClock,
  updateSettings,
} from '@/data';
import { freshDatabase, navigate, renderApp, resetEnvironment } from '@/test/render-app';
import { seed } from './seed';

vi.mock('@/features/analytics/echarts', () => {
  const instance = {
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
    getDataURL: vi.fn(() => 'data:image/png;base64,AAAA'),
  };
  return { echarts: { init: vi.fn(() => instance), use: vi.fn() } };
});

let categories: Record<string, string> = {};

beforeEach(async () => {
  await freshDatabase();
  categories = (await seed()).categories;
});
afterEach(async () => {
  await resetEnvironment();
});

describe('caps', () => {
  it('sets caps, shows gauges, copies the previous month and carries over', async () => {
    const user = userEvent.setup();
    await updateSettings({ showCaps: true });
    const { router } = await renderApp('/caps');
    await user.type(await screen.findByRole('textbox', { name: 'Tout le mois' }), '1000{Enter}');
    expect(
      await screen.findByRole('meter', { name: 'Plafond : Tout le mois' }),
    ).toBeInTheDocument();
    const food = screen.getByRole('textbox', { name: 'Alimentation' });
    await user.type(food, 'abc');
    await user.tab();
    expect(await screen.findAllByText(/Montant invalide/)).not.toHaveLength(0);
    await user.clear(food);
    await user.type(food, '100+50{Enter}');
    expect(
      await screen.findByRole('meter', { name: 'Plafond : Alimentation' }),
    ).toBeInTheDocument();
    await user.click(screen.getAllByRole('checkbox', { name: /Reporter le reste/ })[0]!);
    await waitFor(async () =>
      expect((await getDb().budgets.toArray()).some((b) => b.rollover)).toBe(true),
    );
    await user.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(await screen.findAllByText(/repris de Octobre 2026/)).not.toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Copier le mois précédent' }));
    expect(await screen.findByText('2 plafonds copiés')).toBeInTheDocument();
    await user.clear(screen.getByRole('textbox', { name: 'Alimentation' }));
    await user.tab();
    await navigate(router, '/');
    expect(await screen.findByRole('heading', { name: 'Plafonds' })).toBeInTheDocument();
  });
});

describe('home page with data', () => {
  it('shows what is left, the calculation, spending, caps, accounts and goals', async () => {
    const user = userEvent.setup();
    await updateSettings({ showCaps: true });
    await setBudget('2026-10', categories.Logement ?? null, 50000, false);
    await saveGoal({ name: 'Voyage', targetMinor: 200000, dueDate: '2027-06-01', accountId: null });
    await renderApp('/?m=%222026-10%22');
    // No income in October: no misleading negative figure.
    expect(await screen.findByRole('heading', { name: 'Charges fixes du mois' })).toBeVisible();
    expect(screen.getByText(/50\s€ de trop sur 500\s€/)).toBeInTheDocument();
    expect(screen.getByText('Solde des comptes')).toBeInTheDocument();
    expect(screen.getByText('Voyage')).toBeInTheDocument();
    // Entered minutes ago: too early to nag about backups.
    expect(screen.queryByText(/Aucune sauvegarde exportée/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mois précédent' }));
    expect(await screen.findByText('Septembre 2026')).toBeInTheDocument();
    // September: 1 240 − 45, nothing carried over.
    expect(await screen.findByText(/^1\s195\s€$/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Voir le calcul' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Autres dépenses')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('switch', { name: /Ajouter le reste du mois/ }));
    expect(await within(dialog).findByText('Reste du mois précédent')).toBeInTheDocument();
    await user.click(within(dialog).getAllByRole('button', { name: 'Fermer' })[0]!);
    await user.click(screen.getByRole('button', { name: 'Septembre 2026' }));
    await user.click(await screen.findByRole('button', { name: 'Revenir au mois en cours' }));
    // Carried over: October now has something to show. 1 195 − 550 − 45 − 15 − 100 saved.
    expect(await screen.findByText(/^485\s€$/)).toBeInTheDocument();
  });

  it('reminds to export after a week, and pays a planned expense in one tap', async () => {
    const user = userEvent.setup();
    setClock(() => new Date('2026-10-31T10:00:00.000Z'));
    await renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Exporter maintenant' }));
    expect(await screen.findByText(/Sauvegarde exportée/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Cinéma/, pressed: false }));
    await waitFor(async () =>
      expect((await allLiveOperations()).every((o) => o.status === 'cleared')).toBe(true),
    );
  });
});

describe('analytics screen', () => {
  it('renders every tab with a data table and exports', async () => {
    const user = userEvent.setup();
    const tag = await createTag('café', '#6250d6');
    const ids = (await allLiveOperations())
      .filter((o) => o.label.toLowerCase().startsWith('caf'))
      .map((o) => o.id);
    await bulkUpdateOperations(ids, { addTagIds: [tag.id] });
    await renderApp('/analytics');
    expect(await screen.findByText('Dépenses par catégorie sur 12 mois')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Données' }));
    const table = screen.getByRole('region', { name: /Données de/ });
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(5);
    await user.click(
      screen.getByRole('button', {
        name: /Exporter « Dépenses par catégorie sur 12 mois » en PNG/,
      }),
    );
    await user.click(screen.getByRole('button', { name: /en CSV/ }));
    const view = screen.getByRole('combobox', { name: 'Ce que montre l’écran' });
    for (const [value, text] of [
      ['compare', /Octobre 2026/],
      ['flows', /Revenus et dépenses/],
      ['year', /Année 2026/],
      ['labels', /libellés/i],
      ['tags', /#café sur 12 mois/],
    ] as const) {
      await user.selectOptions(view, value);
      expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
    }
    await user.click(screen.getByRole('button', { name: 'Mois précédent' }));
    expect(await screen.findByText('Septembre 2026')).toBeInTheDocument();
  });
});
