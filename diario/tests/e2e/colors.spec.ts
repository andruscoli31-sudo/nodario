import { test, expect, type Page } from '@playwright/test';

/** Seconda mandata, punto 3: colori e motivi degli impegni, palette personale nel backup. */

async function start(page: Page) {
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
}

async function closeTop(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
}

const luminance = (rgb: string) => {
  const [r, g, b] = rgb
    .match(/\d+/g)!
    .slice(0, 3)
    .map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};

test('colore dalla tavolozza, motivo e colore personalizzato; restano dopo il backup', async ({
  page,
  browser,
}) => {
  await start(page);
  await page.getByTestId('tab-schedule').click();
  await page.getByRole('button', { name: 'Nuovo impegno' }).first().click();
  await page.getByTestId('event-title').fill('Piscina');
  await expect(page.locator('.sp-swatch[data-token]')).toHaveCount(48);
  await page.getByRole('radio', { name: 'Blu scuro' }).click();
  await page.getByRole('radio', { name: 'Zebrato' }).click();
  await page.getByTestId('event-save').click();
  await page.waitForTimeout(400);

  const block = page.locator('.ev-block', { hasText: 'Piscina' });
  await expect(block).toHaveAttribute('data-style', 'blu-4;stripes');
  await expect(block).toHaveClass(/styled/);
  const css = await block.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { img: cs.backgroundImage, bg: cs.backgroundColor, color: cs.color };
  });
  expect(css.img).toContain('data:image/svg+xml');
  // testo a contrasto automatico sul colore base
  expect(ratio(css.color, css.bg)).toBeGreaterThanOrEqual(4.5);

  // colore personalizzato in esadecimale, tinta unita
  await block.click();
  await page.getByLabel('Codice esadecimale').fill('#f2c');
  await page.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  await page.getByRole('radio', { name: 'Tinta unita' }).click();
  await page.getByTestId('event-save').click();
  await page.waitForTimeout(400);
  await expect(block).toHaveAttribute('data-style', '#FF22CC');
  const solid = await block.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(solid).toBe('none');

  // persistenza: dopo un ricaricamento il colore c'è ancora
  await page.reload();
  await page.getByTestId('tab-schedule').click();
  await expect(page.locator('.ev-block', { hasText: 'Piscina' })).toHaveAttribute('data-style', '#FF22CC');

  // backup ZIP → profilo nuovo: impegno con colore e tavolozza personale
  await page.getByTestId('tab-tools').click();
  await page.getByRole('button', { name: /^Dati e backup/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByTestId('export-zip').click();
  const file = await (await dl).path();

  const ctx = await browser.newContext({
    locale: 'it-IT',
    timezoneId: 'Europe/Rome',
    viewport: { width: 412, height: 915 },
  });
  const p2 = await ctx.newPage();
  await start(p2);
  await p2.getByTestId('tab-tools').click();
  await p2.getByRole('button', { name: /^Dati e backup/ }).click();
  const chooser = p2.waitForEvent('filechooser');
  await p2.getByTestId('import-file').click();
  await (await chooser).setFiles(file);
  await p2.getByTestId('import-apply').click();
  await closeTop(p2);
  await p2.getByTestId('tab-schedule').click();
  const b2 = p2.locator('.ev-block', { hasText: 'Piscina' });
  await expect(b2).toHaveAttribute('data-style', '#FF22CC');
  await b2.click();
  await expect(p2.locator('.sp-custom .sp-swatch[aria-label="#FF22CC"]')).toBeVisible();
  await ctx.close();
});
