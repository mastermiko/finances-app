import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openApp, restoreDemo } from './helpers';

const STATEMENT = [
  'Date;Libellé;Débit;Crédit',
  '03/10/2026;CB COURSES;42,10;',
  '05/10/2026;PRLV INTERNET;29,99;',
  '01/10/2026;VIR SALAIRE;;1 850,00',
  '10/10/2026;CB COURSES;;',
].join('\r\n');

test.describe('IO-01 import d’un relevé bancaire CSV', () => {
  test('reconnaît les colonnes, importe, puis annule en un clic', async ({ page }) => {
    await openApp(page);
    await page.goto('#/import');
    await page.setInputFiles('input[type=file]', {
      name: 'releve.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(STATEMENT, 'utf8'),
    });
    // Columns recognised from their names: nothing to choose.
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByRole('button', { name: /^Importer 3 opérations$/ }).click();
    await expect(page.getByText('3 opérations importées.')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Télécharger le rapport d’import' }).click();
    expect(readFileSync(await (await download).path(), 'utf8')).toContain(
      'Opérations importées : 3',
    );
    await page.getByRole('button', { name: 'Annuler cet import' }).click();
    await expect(page.getByRole('status').getByText('Import annulé.')).toBeVisible();
    await page.goto('#/operations?preset=all');
    await expect(page.getByText('Aucune opération pour l’instant')).toBeVisible();
  });

  test('un classeur Excel est refusé avec la marche à suivre', async ({ page }) => {
    await openApp(page);
    await page.goto('#/import');
    await page.setInputFiles('input[type=file]', {
      name: 'budget.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from('PK'),
    });
    await expect(page.getByRole('alert').getByText(/Un tableur s’importe en CSV/)).toBeVisible();
  });
});

test.describe('IO-02 export et réimport', () => {
  test('export JSON puis réimport dans un navigateur vierge : données identiques octet pour octet', async ({
    browser,
  }) => {
    const first = await browser.newContext({ locale: 'fr-FR' });
    const page = await first.newPage();
    await openApp(page);
    await restoreDemo(page);
    await page.goto('#/settings/data');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exporter la sauvegarde (JSON)' }).click();
    const file = test.info().outputPath('export.json');
    await (await download).saveAs(file);
    const original = readFileSync(file, 'utf8');
    expect((await download).suggestedFilename()).toMatch(
      /^finances_\d{4}-\d{2}-\d{2}_\d{4}\.json$/,
    );
    await first.close();

    const second = await browser.newContext({ locale: 'fr-FR' });
    const page2 = await second.newPage();
    await openApp(page2);
    await page2.goto('#/import');
    await page2.setInputFiles('input[type=file]', file);
    await expect(page2.getByText('Somme de contrôle vérifiée')).toBeVisible();
    await page2.getByRole('button', { name: 'Restaurer la sauvegarde' }).click();
    await expect(page2.getByText(/opérations importées\./)).toBeVisible();
    await page2.goto('#/settings/data');
    const download2 = page2.waitForEvent('download');
    await page2.getByRole('button', { name: 'Exporter la sauvegarde (JSON)' }).click();
    const again = readFileSync(await (await download2).path(), 'utf8');
    const dataOf = (text: string): string => text.slice(text.indexOf('"data":'));
    expect(dataOf(again)).toBe(dataOf(original));
    expect(JSON.parse(again).checksum).toBe(JSON.parse(original).checksum);
    await second.close();
  });

  test('export CSV avec BOM, point-virgule et protection contre les formules', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('n');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Montant', exact: true }).fill('5');
    await dialog.getByRole('combobox', { name: /Libellé/ }).fill('=HYPERLINK("x")');
    await dialog.getByRole('radio', { name: 'Loisirs' }).check();
    await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.goto('#/settings/data');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exporter en CSV' }).click();
    const csv = readFileSync(await (await download).path(), 'utf8');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('Date;Période;Montant;Devise;Type;Catégorie');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(';-5,00;EUR;Dépense;Loisirs;');
  });
});
