import { test, expect } from '@playwright/test';

/** Seconda mandata, punto 7: canzone del giorno, nulla verso i servizi finché non si tocca. */

const ID = '4uLU6hMCjMI75M1A2tKUQC';

test('canzone del giorno: link riconosciuto, nessuna richiesta prima del tocco, lettore e titolo dopo', async ({
  page,
  context,
}) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(u.hostname) && /^https?:/.test(u.protocol))
      external.push(r.url());
  });
  await context.route('https://open.spotify.com/**', (route) => {
    const url = route.request().url();
    if (url.includes('/oembed'))
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
        body: JSON.stringify({ title: 'Albachiara', author_name: 'Vasco Rossi' }),
      });
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>lettore</title><p>lettore</p>',
    });
  });

  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
  await page.getByTestId('tab-today').click();
  await page.getByTestId('sheet').click();
  const input = page.getByTestId('song-input');
  await input.scrollIntoViewIfNeeded();
  await input.fill(`https://open.spotify.com/intl-it/track/${ID}?si=abc`);
  await input.press('Enter');
  const card = page.getByTestId('editor-song').getByTestId('song-card');
  await expect(card).toHaveAttribute('data-kind', 'spotify');
  await expect(card).toContainText(`https://open.spotify.com/track/${ID}`);
  await expect(card).toContainText('a Spotify non arriva nulla');
  await expect(card.getByTestId('song-frame')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(external).toEqual([]); // niente oEmbed, niente lettore prima del tocco

  // tocco: lettore incorporato e titolo letto con oEmbed
  await card.getByTestId('song-play').click();
  await expect(card.getByTestId('song-frame')).toHaveAttribute(
    'src',
    `https://open.spotify.com/embed/track/${ID}`,
  );
  await expect(card).toContainText('Albachiara · Vasco Rossi');
  expect(external.some((u) => u.includes('/oembed'))).toBe(true);

  // «apri nel browser» apre una nuova scheda con il link canonico
  const popup = context.waitForEvent('page');
  await card.getByTestId('song-open').click();
  expect((await popup).url()).toBe(`https://open.spotify.com/track/${ID}`);

  // dopo il riavvio: titolo salvato, nessuna richiesta finché non si tocca; anche in Oggi
  external.length = 0;
  await page.reload();
  const today = page.locator('.today-section', { has: page.getByTestId('song-card') });
  await expect(today).toContainText('Albachiara · Vasco Rossi');
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
});

test('un link sconosciuto resta testo; si può togliere', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
  await page.getByTestId('sheet').click();
  const input = page.getByTestId('song-input');
  await input.fill('https://soundcloud.com/qualcuno/canzone');
  await input.press('Enter');
  const card = page.getByTestId('editor-song').getByTestId('song-card');
  await expect(card).toHaveAttribute('data-kind', 'text');
  await expect(card).toContainText('https://soundcloud.com/qualcuno/canzone');
  await expect(page.getByText('Link non riconosciuto')).toBeVisible();
  await expect(card.getByTestId('song-play')).toHaveCount(0);
  await page.getByTestId('song-remove').click();
  await expect(card).toHaveCount(0);
  await expect(input).toHaveValue('');
});
