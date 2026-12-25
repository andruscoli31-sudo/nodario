import { test, expect } from '@playwright/test';

/**
 * Obiettivi di prestazione: avvio fino a Oggi sotto 1 s con 5 anni di dati e 500 foto;
 * ricerca su 5000 giorni sotto 200 ms (questa è coperta anche dai test unitari).
 */
test('avvio con 5 anni di note e 500 foto sotto 1 secondo', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
  await page.evaluate(async () => {
    type W = {
      __diario: {
        repo: { writeSnapshot: (s: unknown, b: Map<string, Blob>, m: string, st: boolean) => Promise<void> };
      };
    };
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const words =
      'casa lavoro mare città amici libro musica pioggia sole treno caffè cinese corsa montagna #viaggio #famiglia'.split(
        ' ',
      );
    const now = Date.now();
    const days = [],
      notes = [],
      photos = [];
    const blobs = new Map<string, Blob>();
    const png = await (
      await fetch(
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      )
    ).blob();
    for (let i = 0; i < 5 * 365; i++) {
      const d = iso(new Date(now - i * 86400000));
      days.push({ date: d, schema: 5, mood: (i % 5) + 1, createdAt: now, updatedAt: now });
      let text = '';
      for (let w = 0; w < 120; w++)
        text += words[(i * 7 + w * 3) % words.length] + (w % 15 === 14 ? '.\n\n' : ' ');
      notes.push({ id: 'n' + i, date: d, kind: 'free', text, createdAt: now, updatedAt: now });
      if (i < 500) {
        photos.push({
          id: 'p' + i,
          date: d,
          caption: '',
          width: 1,
          height: 1,
          mime: 'image/png',
          bytes: 70,
          blobKey: 'p' + i,
          thumbKey: 'p' + i + '-t',
          createdAt: now,
          updatedAt: now,
        });
        blobs.set('p' + i, png);
        blobs.set('p' + i + '-t', png);
      }
    }
    const snap = {
      format: 'diario-snapshot',
      schema: 5,
      exportedAt: now,
      app: 'perf',
      days,
      notes,
      events: [],
      photos,
      categories: [],
      places: [],
      countdowns: [],
      settings: null,
    };
    await (window as unknown as W).__diario.repo.writeSnapshot(snap, blobs, 'replace', false);
  });
  const times: number[] = [];
  for (let run = 0; run < 3; run++) {
    await page.reload();
    await expect(page.getByTestId('sheet')).toContainText('casa');
    times.push(await page.evaluate(() => performance.now()));
  }
  const best = Math.min(...times);
  console.log('Avvio fino a Oggi (ms):', times.map(Math.round).join(', '));
  expect(best).toBeLessThan(1000);
  // tutto il diario caricato e indicizzato: ricerca rapida
  await page.getByTestId('tab-calendar').click();
  await page.locator('#search-input').fill('montagna caffè');
  await expect(page.locator('.results-head')).toContainText(/\d+ risultat/);
  await expect(page.locator('.hit').nth(10)).toBeVisible({ timeout: 15000 });
  // seconda ricerca, a indice completo
  await page.locator('#search-input').fill('montagna caffè treno');
  await expect(page.locator('.hit').first()).toBeVisible();
  const ms = Number((await page.locator('.results-head').innerText()).match(/in (\d+) ms/)![1]);
  console.log('Ricerca su 1825 giorni (ms):', ms);
  expect(ms).toBeLessThan(200);
});
