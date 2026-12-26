import { test, expect, type Page } from '@playwright/test';

/** Seconda mandata, punto 8: ordine delle sezioni per Oggi e per l'editor. */

async function start(page: Page) {
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
}
async function closeTop(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
}
async function openSections(page: Page) {
  await page.getByTestId('tab-tools').click();
  await page.getByRole('button', { name: /^Impostazioni/ }).click();
  await page.getByTestId('open-sections').click();
}
const editorOrder = (page: Page) =>
  page
    .locator('.editor-body h3[id]')
    .evaluateAll((hs) => hs.map((h) => h.id).filter((id) => /^(ed-|na-)/.test(id)));
const rowOrder = (page: Page) =>
  page.locator('[data-sec]').evaluateAll((rs) => rs.map((r) => (r as HTMLElement).dataset.sec));

test('frecce, trascinamento e sezioni nascoste; vale per editor e Oggi e resta dopo il riavvio', async ({
  page,
}) => {
  await start(page);
  // un sogno scritto prima di nascondere la sezione
  await page.getByTestId('write').click();
  await page.getByTestId('note-dream').fill('Volavo sopra Torino');
  await closeTop(page);

  await openSections(page);
  expect((await rowOrder(page)).slice(0, 3)).toEqual(['mood', 'note', 'weather']);

  // frecce: Meteo in cima
  await page.getByRole('button', { name: 'Sposta su Meteo' }).click();
  await page.getByRole('button', { name: 'Sposta su Meteo' }).click();
  expect((await rowOrder(page)).slice(0, 3)).toEqual(['weather', 'mood', 'note']);
  await expect(page.getByRole('button', { name: 'Sposta giù Meteo' })).toBeFocused();

  // trascinamento: la maniglia di Foto portata sopra Note
  const handle = page.getByRole('img', { name: 'Trascina Foto' });
  const target = page.locator('[data-sec="note"]');
  const h = (await handle.boundingBox())!;
  const tb = (await target.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  for (let y = h.y + h.height / 2; y > tb.y + 4; y -= 12) await page.mouse.move(h.x + h.width / 2, y);
  await page.mouse.up();
  const after = await rowOrder(page);
  expect(after.indexOf('photos')).toBeLessThan(after.indexOf('note'));

  // nascondi Sogni e Umorometro
  await page.getByRole('checkbox', { name: 'Mostra Sogni' }).uncheck();
  await page.getByRole('checkbox', { name: 'Mostra Umorometro' }).uncheck();
  await closeTop(page);
  await closeTop(page);

  // editor: stesso ordine, Sogni e Umorometro assenti, ma il sogno scritto non è perso
  await page.getByTestId('tab-today').click();
  await page.getByTestId('write').click();
  const ids = await editorOrder(page);
  expect(ids[0]).toBe('ed-weather');
  expect(ids.indexOf('ed-gallery')).toBeLessThan(ids.indexOf('na-free--l'));
  expect(ids).not.toContain('ed-mood');
  expect(ids).not.toContain('na-dream--l');
  await page.getByTestId('hidden-sections').getByRole('button', { name: 'Sogni' }).click();
  await expect(page.getByTestId('note-dream')).toHaveValue('Volavo sopra Torino');
  await closeTop(page);

  // Oggi: le foto vengono prima dell'agenda; il sogno non è più l'anteprima del foglio
  const order = await page
    .locator('.today .today-section h2, .today .ct-row')
    .evaluateAll((els) => els.map((e) => e.id || e.className));
  expect(order.indexOf('photos-h')).toBeGreaterThanOrEqual(0);
  await expect(page.getByTestId('sheet')).not.toContainText('Volavo');

  // dopo il riavvio
  await page.reload();
  await openSections(page);
  expect((await rowOrder(page))[0]).toBe('weather');
  await expect(page.getByRole('checkbox', { name: 'Mostra Sogni' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Mostra Meteo' })).toBeChecked();
});
