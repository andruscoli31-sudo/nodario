import { test, expect, type Page } from '@playwright/test';
import { snapshot } from './helpers';

/** Seconda mandata, punto 4: Diario counter. */

async function start(page: Page) {
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
}
async function openCounters(page: Page) {
  await page.getByTestId('tab-tools').click();
  await page.getByRole('button', { name: /^Diario counter/ }).click();
}
async function closeTop(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
}

test('contatore: esempio, + e −, valore esatto, totali, riga in Oggi, disattiva, elimina e annulla', async ({
  page,
}) => {
  await start(page);
  await openCounters(page);

  // contatore d'esempio «cacche»
  const card = page.locator('.ct-card', { hasText: 'cacche' });
  await expect(card).toBeVisible();
  const plus = card.getByRole('button', { name: 'Aggiungi 1 a cacche' });
  await plus.click();
  await plus.click();
  await expect(card.getByTestId('counter-value')).toHaveText('2');
  await card.getByRole('button', { name: 'Togli 1 a cacche' }).click();
  await expect(card.getByTestId('counter-value')).toHaveText('1');

  // pressione lunga: valore esatto
  const box = (await card.getByTestId('counter-value').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await page.getByTestId('counter-exact').fill('4');
  await page.getByRole('button', { name: 'Salva' }).last().click();
  await expect(card.getByTestId('counter-value')).toHaveText('4');
  for (const k of ['day', 'week', 'month', 'year'])
    await expect(card.getByTestId(`total-${k}`)).toHaveText('4');

  // nuovo contatore con unità e passo decimale
  await page.getByTestId('counter-new').click();
  await page.getByTestId('counter-name').fill('Corsa');
  await page.getByTestId('counter-step').fill('2,5');
  await page.getByPlaceholder('Es. km, bicchieri').fill('km');
  await page.getByTestId('counter-save').click();
  const run = page.locator('.ct-card', { hasText: 'Corsa' });
  await run.getByRole('button', { name: 'Aggiungi 2,5 a Corsa' }).click();
  await expect(run.getByTestId('total-day')).toHaveText('2,5 km');

  // riordino: «Corsa» sale in cima
  await run.getByRole('button', { name: 'Sposta su Corsa' }).click();
  await expect(page.locator('.ct-card').first()).toContainText('Corsa');
  // il pulsante premuto ora è disattivo: il fuoco passa all'altro, non si perde
  await expect(page.getByRole('button', { name: 'Sposta giù Corsa' })).toBeFocused();

  // riga compatta in Oggi, nello stesso ordine
  await closeTop(page);
  await page.getByTestId('tab-today').click();
  const row = page.locator('.ct-row');
  await expect(row.locator('.ct-row-item')).toHaveCount(2);
  await expect(row.locator('.ct-row-item').first()).toContainText('2,5');
  await row.getByRole('button', { name: 'Aggiungi 1 a cacche' }).click();
  await expect(row.locator('.ct-row-item').nth(1).getByTestId('counter-value')).toHaveText('5');

  // persistenza: la scrittura parte col tocco, si ricarica appena è arrivata nell'archivio
  await expect
    .poll(async () => JSON.stringify((await snapshot<{ days: { counters?: object }[] }>(page)).days.map((d) => d.counters)))
    .toMatch(/:5[,}]/);
  await page.reload();
  await expect(page.locator('.ct-row .ct-row-item').nth(1).getByTestId('counter-value')).toHaveText('5');

  // disattiva: sparisce da Oggi, la storia resta
  await openCounters(page);
  await page.locator('.ct-card', { hasText: 'cacche' }).getByRole('button', { name: 'Disattiva' }).click();
  await expect(page.locator('.ct-inactive', { hasText: 'cacche' })).toBeVisible();
  await closeTop(page);
  await page.getByTestId('tab-today').click();
  await expect(page.locator('.ct-row .ct-row-item')).toHaveCount(1);

  // riattiva: il valore è ancora 5
  await openCounters(page);
  await page.locator('.ct-inactive', { hasText: 'cacche' }).getByRole('button', { name: 'Riattiva' }).click();
  const back = page.locator('.ct-card', { hasText: 'cacche' });
  await expect(back.getByTestId('counter-value')).toHaveText('5');

  // elimina con conferma, poi annulla: contatore e valore tornano
  await back.getByRole('button', { name: 'Elimina cacche' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('1 giorno');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina' }).click();
  await expect(page.locator('.ct-card', { hasText: 'cacche' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Annulla' }).click();
  await expect(page.locator('.ct-card', { hasText: 'cacche' }).getByTestId('counter-value')).toHaveText('5');

  // statistiche
  await closeTop(page);
  await page.getByRole('button', { name: /^Statistiche/ }).click();
  await expect(page.getByTestId('counter-stats')).toContainText('2,5 km');
  await expect(page.getByTestId('counter-stats')).toContainText('cacche');
});
