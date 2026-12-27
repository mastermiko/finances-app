import { expect, test } from '@playwright/test';
import { addExpense, openApp, trackPageErrors } from './helpers';

test.describe('Charges fixes', () => {
  test('premier lancement, reste à dépenser, charge cochée en un geste @mobile', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByRole('textbox', { name: 'Revenu mensuel' }).fill('1800');
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByRole('checkbox', { name: 'Loyer' }).check();
    await page.getByRole('textbox', { name: 'Montant : Loyer' }).fill('520');
    await page.getByRole('checkbox', { name: 'Internet' }).check();
    await page.getByRole('textbox', { name: 'Montant : Internet' }).fill('30');
    await page.getByRole('button', { name: 'Terminer' }).click();
    const left = (amount: RegExp) => expect(page.getByText(amount).first()).toBeVisible();
    await left(/^1\s250\s€$/);
    await expect(page.getByRole('heading', { name: 'Encore à payer' })).toBeVisible();
    // Ticking a charge does not change what is left: it was already counted.
    await page.getByRole('button', { name: /^Loyer/ }).click();
    await expect(page.getByText('« Loyer » payée')).toBeVisible();
    await left(/^1\s250\s€$/);
    // An expense that is one of the charges is not counted twice.
    await page.keyboard.press('n');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Montant', exact: true }).fill('30');
    await dialog.getByRole('combobox', { name: /Libellé/ }).fill('Internet');
    await dialog.getByRole('radio', { name: 'Abonnements' }).check();
    await expect(
      dialog.getByRole('checkbox', { name: /Payer la charge « Internet »/ }),
    ).toBeChecked();
    await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await left(/^1\s250\s€$/);
    await addExpense(page, '50', 'Courses', 'Alimentation');
    await left(/^1\s200\s€$/);
    await page.goto('#/charges');
    await expect(page.getByText(/^0\s€ à payer sur 550\s€$/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('une ligne saisie à la main devient une charge fixe, sans doublon', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('n');
    const entry = page.getByRole('dialog');
    await entry.getByRole('textbox', { name: 'Montant', exact: true }).fill('25');
    await entry.getByRole('combobox', { name: /Libellé/ }).fill('Internet');
    await entry.getByRole('radio', { name: 'Abonnements' }).check();
    await entry.getByText('Note, tags et options').click();
    await entry.getByRole('checkbox', { name: /Sans date/ }).check();
    await entry.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);

    await page.goto('#/charges');
    const list = page.getByRole('list', { name: 'Charges fixes' });
    await expect(list.getByText('ce mois-ci seulement')).toBeVisible();
    await page.getByRole('button', { name: 'Modifier' }).click();
    await list.getByRole('button', { name: /^Internet/ }).click();
    const sheet = page.getByRole('dialog');
    const repeats = sheet.getByRole('switch', { name: /Revient chaque mois/ });
    await repeats.click();
    await expect(repeats).toBeChecked();
    await sheet.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(list.getByText('ce mois-ci seulement')).toHaveCount(0);
    await expect(list.getByRole('button')).toHaveCount(1);
    await page.getByRole('button', { name: 'Mois suivant' }).click();
    await expect(page.getByText('Novembre 2026')).toBeVisible();
    await expect(list.getByRole('button', { name: /^Internet/ })).toHaveCount(1);
  });

  test('exemples ajoutés puis effacés', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Essayer avec des exemples' }).click();
    await expect(page.getByText('Ce sont des exemples.')).toBeVisible();
    await page.getByRole('button', { name: 'Effacer les exemples' }).click();
    await expect(page.getByRole('button', { name: 'Essayer avec des exemples' })).toBeVisible();
  });

  test('l’ancienne adresse des budgets et des récurrences mène aux charges', async ({ page }) => {
    await openApp(page, '#/budget');
    await expect(page).toHaveURL(/#\/charges/);
    await page.goto('#/settings/recurrences');
    await expect(page).toHaveURL(/#\/charges/);
  });
});
