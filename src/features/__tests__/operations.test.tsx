import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allLiveOperations, listTrash } from '@/data';
import { freshDatabase, navigate, renderApp, resetEnvironment } from '@/test/render-app';
import { seed } from './seed';

beforeEach(async () => {
  await freshDatabase();
  await seed();
});
afterEach(async () => {
  (window as unknown as { __wide?: boolean }).__wide = false;
  await resetEnvironment();
});

describe('operations screen', () => {
  it('lists the month, newest first, with the fixed charges folded on one line', async () => {
    const user = userEvent.setup();
    await renderApp('/operations');
    const fold = await screen.findByRole('button', { name: /1 charge fixe payée.*550\s€/ });
    expect(screen.queryByRole('button', { name: /^Loyer/ })).not.toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent ?? '');
    expect(headings[0]).toMatch(/^Mardi 20/);
    expect(headings.at(-1)).toMatch(/^Vendredi 2/);
    // A transfer is one line, whatever the number of accounts it touches.
    expect(screen.getByText(/ vers Livret A$/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Épargne, 100,00\s€/ })).toHaveLength(1);
    await user.click(fold);
    // An expense has no sign; money coming in has a "+".
    expect(screen.getByRole('button', { name: /Loyer, 550,00\s€/ })).toBeInTheDocument();
  });

  it('filters by text, preset, filters dialog and chips', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp('/operations');
    await user.click(await screen.findByRole('button', { name: 'Rechercher' }));
    await user.type(await screen.findByRole('searchbox'), 'cafe');
    await waitFor(() => expect(screen.getByText('2 opérations')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Rechercher' }));
    const pickRange = async (value: string): Promise<HTMLElement> => {
      await user.click(screen.getByRole('button', { name: /Filtres/ }));
      const sheet = await screen.findByRole('dialog');
      await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Période' }), value);
      return sheet;
    };
    let dialog = await pickRange('all');
    await user.click(within(dialog).getByRole('button', { name: 'Afficher les résultats' }));
    await waitFor(() => expect(screen.getByText('8 opérations')).toBeInTheDocument());
    dialog = await pickRange('all');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Transport' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Dépense' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Minimum' }), '10');
    await user.click(within(dialog).getByRole('button', { name: 'Afficher les résultats' }));
    await waitFor(() => expect(screen.getByText('1 opération')).toBeInTheDocument());
    expect(router.state.location.search).toMatchObject({ min: 1000 });
    await user.click(screen.getByRole('button', { name: 'Retirer le filtre Transport' }));
    await waitFor(() => expect(screen.getByText('4 opérations')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Effacer les filtres' }));
    await waitFor(() => expect(screen.getByText('8 opérations')).toBeInTheDocument());
    await navigate(router, '/operations?preset=custom&from=%222026-08%22&to=%222026-09%22');
    await waitFor(() => expect(screen.getByText('2 opérations')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Revenir au mois' }));
    expect(await screen.findByText('Octobre 2026')).toBeInTheDocument();
  });

  it('sorts, navigates months and selects several operations for bulk actions', async () => {
    const user = userEvent.setup();
    await renderApp('/operations');
    const more = async (item: string): Promise<void> => {
      await user.click(await screen.findByRole('button', { name: 'Plus d’actions' }));
      await user.click(screen.getByRole('menuitem', { name: item }));
    };
    await more('Plus anciennes d’abord');
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent(/^Vendredi 2/),
    );
    await user.click(screen.getByRole('button', { name: 'Mois précédent' }));
    expect(await screen.findByText('Septembre 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mois suivant' }));
    await more('Sélectionner plusieurs');
    await user.click(await screen.findByRole('checkbox', { name: 'Sélectionner « Essence »' }));
    await user.click(screen.getByRole('checkbox', { name: 'Sélectionner « Cinéma »' }));
    expect(screen.getByText('2 sélectionnées')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Marquer payées' }));
    await waitFor(async () =>
      expect((await allLiveOperations()).every((o) => o.status === 'cleared')).toBe(true),
    );
    await user.click(screen.getByRole('button', { name: 'Changer de catégorie' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Loisirs' }));
    await user.click(within(dialog).getByRole('button', { name: 'Appliquer' }));
    expect(await screen.findByText(/2 opérations classées dans « Loisirs »/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ajouter un tag' }));
    expect(await screen.findByText(/Aucun tag/)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Tout sélectionner' }));
    await user.click(screen.getByRole('button', { name: 'Supprimer' }));
    await waitFor(async () => expect(await listTrash()).toHaveLength(7));
    await user.click(screen.getByRole('button', { name: 'Terminer la sélection' }));
  });

  it('edits and deletes a line from the keyboard', async () => {
    await renderApp('/operations');
    const before = (await allLiveOperations()).length;
    const row = await screen.findByRole('button', { name: /Essence, 40,00\s€/ });
    fireEvent.keyDown(row, { key: 'Delete' });
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(before - 1));
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    fireEvent.keyDown(await screen.findByRole('button', { name: /Essence, 40,00\s€/ }), {
      key: 'e',
    });
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Dupliquer' }));
    await waitFor(async () => expect(await allLiveOperations()).toHaveLength(before + 1));
  });

  it('shows the detail panel side by side on wide screens', async () => {
    (window as unknown as { __wide?: boolean }).__wide = true;
    const user = userEvent.setup();
    await renderApp('/operations');
    await user.click(await screen.findByRole('button', { name: /Essence, 40,00\s€/ }));
    const panel = await screen.findByRole('complementary', { name: 'Détail de l’opération' });
    expect(within(panel).getByText('plein moto')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Modifier' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(within(panel).getByRole('button', { name: 'Fermer' }));
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });

  it('exports the filtered selection as CSV', async () => {
    const user = userEvent.setup();
    await renderApp('/operations');
    await user.click(await screen.findByRole('button', { name: 'Plus d’actions' }));
    await user.click(screen.getByRole('menuitem', { name: /CSV/ }));
    expect(await screen.findByText('7 opérations exportées.')).toBeInTheDocument();
  });
});
