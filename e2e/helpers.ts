import { expect, type Page } from '@playwright/test';

/** 18 months of a fictional budget, ending on 23 October 2026. */
export const DEMO = 'docs/demo/finances-demo.json';

/** Opens the app on a fixed date (the day the demo data ends). */
export async function openApp(
  page: Page,
  route = '#/',
  now = '2026-10-23T10:00:00+02:00',
): Promise<void> {
  await page.clock.setFixedTime(new Date(now));
  await page.goto(route);
  await expect(page.locator('#main')).toBeVisible();
}

export async function restoreDemo(page: Page, file: string = DEMO): Promise<void> {
  await page.goto('#/import');
  await page.setInputFiles('input[type=file]', file);
  await page.getByRole('button', { name: 'Restaurer la sauvegarde' }).click();
  await expect(page.getByText(/opérations importées\./)).toBeVisible();
}

export async function addExpense(
  page: Page,
  amount: string,
  label: string,
  category: string,
): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Montant', exact: true }).fill(amount);
  await dialog.getByRole('combobox', { name: /Libellé/ }).fill(label);
  await dialog.getByRole('radio', { name: category }).check();
  await dialog.getByRole('textbox', { name: 'Montant', exact: true }).press('Enter');
  await expect(dialog).toBeHidden();
  // The N shortcut is ignored while a <dialog> is still open: wait for the native close.
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

/**
 * Collects console errors and uncaught exceptions (CSP or Trusted Types
 * violations, failed chunk loads, render errors). Assert it stays empty.
 */
export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  // Route + source location: tells which screen and which file triggered the error.
  const where = (): string => new URL(page.url()).hash || '#/';
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const { url, lineNumber, columnNumber } = message.location();
    const source = url ? ` @ ${url.split('/').pop() ?? url}:${lineNumber}:${columnNumber}` : '';
    errors.push(`${where()} ${message.text()}${source}`);
  });
  page.on('pageerror', (error) => errors.push(`${where()} ${error.message}`));
  return errors;
}
