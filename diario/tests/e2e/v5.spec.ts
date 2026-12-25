import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Flussi principali della v5 su un telefono emulato (Pixel 7, it-IT, Europe/Rome).
 * Ogni test parte da un profilo vuoto.
 */

const external: string[] = [];

async function start(page: Page, opts: { skipOnboarding?: boolean } = {}) {
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (
      !['localhost', '127.0.0.1'].includes(u.hostname) &&
      !u.protocol.startsWith('blob') &&
      !u.protocol.startsWith('data')
    )
      external.push(r.url());
  });
  page.on('dialog', () => {
    throw new Error('Dialogo nativo aperto');
  });
  await page.goto('/');
  if (opts.skipOnboarding !== false) {
    await page.getByTestId('ob-start').click();
    await page.getByTestId('ob-skip').click();
  }
}

async function closeTop(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
}

test.afterAll(() => {
  // G: nessuna chiamata di rete nell'uso normale
  expect(external).toEqual([]);
});

test('scrivere una nota con hashtag, ritrovarla dopo il riavvio e cercarla', async ({ page }) => {
  await start(page);
  await page.getByTestId('write').click();
  await page.getByRole('radio', { name: 'Bene' }).click();
  await page
    .getByTestId('note-free')
    .fill('Oggi lezione di cinese con Li.\n\nUn paragrafo sul #viaggio a Roma.');
  await page.getByRole('button', { name: 'Fatto' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('sheet')).toContainText('lezione di cinese');
  await page.getByTestId('tab-calendar').click();
  await page.locator('#search-input').fill('#viaggio');
  const hit = page.locator('.hit').first();
  await expect(hit).toContainText('viaggio a Roma');
  await expect(hit.locator('mark')).toHaveText('#viaggio');
  // senza distinzione di maiuscole e accenti
  await page.locator('#search-input').fill('ROMA');
  await expect(page.locator('.hit').first().locator('mark')).toHaveText('Roma');
  await page.locator('#search-input').fill('xyzzy');
  await expect(page.getByText('Nessun risultato.')).toBeVisible();
  // pannello hashtag: un solo «#» (prima compariva «##viaggio») e il tocco avvia la ricerca
  await page.getByTestId('tab-tools').click();
  const card = page.getByRole('button', { name: /^Hashtag/ });
  await expect(card).toContainText('#viaggio');
  await expect(card).not.toContainText('##');
  await card.click();
  const chip = page.getByRole('button', { name: /^#viaggio, / });
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(page.locator('#search-input')).toHaveValue('#viaggio');
});

test('l’umore si sceglie da tastiera e ha sempre un’etichetta', async ({ page }) => {
  await start(page);
  await page.getByTestId('write').click();
  const meter = page.getByRole('radiogroup', { name: 'Come ti senti?' });
  await meter.getByRole('radio', { name: 'Così così' }).focus();
  // la prima freccia seleziona il cerchio che ha il focus, le successive si spostano
  await page.keyboard.press('ArrowRight');
  await expect(meter.getByRole('radio', { name: 'Così così' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(meter.getByRole('radio', { name: 'Bene' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('5');
  await expect(meter.getByRole('radio', { name: 'Ottimo' })).toHaveAttribute('aria-checked', 'true');
});

test('impegno oltre la mezzanotte (A4) compare in entrambi i giorni', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-schedule').click();
  await page.getByRole('button', { name: 'Nuovo impegno' }).first().click();
  await page.getByTestId('event-title').fill('Turno di notte');
  await page.getByTestId('event-start').fill('23:00');
  await page.getByTestId('event-end').fill('01:30');
  await expect(page.getByTestId('event-nextday')).toBeChecked();
  await page.getByTestId('event-save').click();
  await page.waitForTimeout(400);
  await expect(page.locator('.ev-block', { hasText: 'Turno di notte' })).toBeVisible();
  await page.getByRole('button', { name: 'Giorno successivo' }).click();
  const next = page.locator('.ev-block', { hasText: 'Turno di notte' });
  await expect(next).toHaveClass(/cont/);
  await expect(next).toHaveAttribute('aria-label', /23:00–01:30/);
});

test('ricorrenza: «solo questa» elimina un’occorrenza e lascia le altre (A5)', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-schedule').click();
  await page.locator('#quick-add').fill('Yoga ogni lunedì 18-19');
  await expect(page.locator('#quick-add-hint')).toContainText('Yoga');
  await page.locator('#quick-add').press('Enter');
  await page.waitForTimeout(400);
  const count = () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __diario: { eventIndex: { between: (a: string, b: string) => unknown[] } };
      };
      const d = new Date();
      const iso = (x: Date) =>
        `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      const to = new Date(d.getTime() + 27 * 86400000);
      return w.__diario.eventIndex.between(iso(d), iso(to)).length;
    });
  expect(await count()).toBe(4);
  await page.locator('.ev-block', { hasText: 'Yoga' }).first().click();
  await page.getByRole('button', { name: 'Elimina' }).click();
  await page.getByRole('button', { name: 'Solo questa' }).click();
  await page.waitForTimeout(400);
  expect(await count()).toBe(3);
  // annullamento
  await page.getByRole('button', { name: 'Annulla' }).click();
  await page.waitForTimeout(300);
  expect(await count()).toBe(4);
});

test('migrazione dalla v4 sulla stessa origine: conteggi prima/dopo e originale intatto (B1)', async ({
  page,
}) => {
  const raw = readFileSync('tests/fixtures/v4-full.json', 'utf8');
  await page.addInitScript((r) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('diario.v1', r);
      sessionStorage.setItem('seeded', '1');
    }
  }, raw);
  await start(page, { skipOnboarding: false });
  await page.getByTestId('ob-start').click();
  await page.getByTestId('migrate-run').click();
  const table = page.getByTestId('counts-table');
  await expect(table).toBeVisible();
  const rows = await table.locator('tbody tr').allInnerTexts();
  const days = rows.find((r) => r.startsWith('Giorni'))!.split(/\s+/);
  expect(days[1]).toBe(days[2]);
  const notes = rows.find((r) => r.startsWith('Note'))!.split(/\s+/);
  expect(notes[1]).toBe(notes[2]);
  expect(await page.evaluate(() => localStorage.getItem('diario.v1'))).toBe(raw);
  await page.getByTestId('ob-skip').click();
  await page.getByTestId('tab-calendar').click();
  await page.locator('#search-input').fill('#neve');
  await expect(page.locator('.hit').first()).toContainText('neve');
});

test('PIN: il diario cifrato si apre solo con il PIN giusto (B4)', async ({ page }) => {
  test.setTimeout(120_000);
  await start(page);
  await page.getByTestId('write').click();
  await page.getByTestId('note-free').fill('Segreto di oggi');
  await page.getByRole('button', { name: 'Fatto' }).click();
  await page.getByTestId('tab-tools').click();
  await page.getByRole('button', { name: /^Impostazioni/ }).click();
  await page.getByTestId('pin-set').click();
  await page.getByTestId('pin-new').fill('correct horse battery');
  await page.getByTestId('pin-repeat').fill('correct horse battery');
  await page.getByTestId('pin-understand').check();
  await page.getByTestId('pin-ok').click();
  await expect(page.getByText('PIN attivo, diario cifrato').first()).toBeVisible({ timeout: 60_000 });
  // nel database non resta testo in chiaro
  const plain = await page.evaluate(
    () =>
      new Promise<string>((res) => {
        const r = indexedDB.open('diario5');
        r.onsuccess = () => {
          const q = r.result
            .transaction('notes' in {} ? 'days' : 'days')
            .objectStore('days')
            .getAll();
          q.onsuccess = () => res(JSON.stringify(q.result));
        };
      }),
  );
  expect(plain).not.toContain('Segreto');
  await page.reload();
  await page.getByTestId('lock-pin').fill('sbagliato');
  await page.getByTestId('lock-unlock').click();
  await expect(page.getByRole('alert')).toContainText('PIN errato');
  await page.getByTestId('lock-pin').fill('correct horse battery');
  await page.getByTestId('lock-unlock').click();
  await expect(page.getByTestId('sheet')).toContainText('Segreto di oggi');
});

test('esportazione ZIP e reimportazione in un profilo vuoto, senza duplicati (B2)', async ({
  page,
  browser,
}) => {
  await start(page);
  await page.getByTestId('write').click();
  await page.getByTestId('note-free').fill('Nota da salvare nel backup');
  await page.getByRole('button', { name: 'Fatto' }).click();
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
  await expect(p2.getByTestId('import-preview')).toContainText('1 nota');
  await p2.getByTestId('import-apply').click();
  await closeTop(p2);
  await p2.getByTestId('tab-today').click();
  await expect(p2.getByTestId('sheet')).toContainText('Nota da salvare nel backup');
  // seconda importazione: tutto duplicato, nessuna nota nuova
  await p2.getByTestId('tab-tools').click();
  await p2.getByRole('button', { name: /^Dati e backup/ }).click();
  const chooser2 = p2.waitForEvent('filechooser');
  await p2.getByTestId('import-file').click();
  await (await chooser2).setFiles(file);
  await expect(p2.getByTestId('import-preview')).toContainText('Nuovi0 note');
  await ctx.close();
});
