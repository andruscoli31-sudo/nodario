import { test, expect, type Page } from '@playwright/test';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Seconda mandata, punto 3: calendari esterni (file e sottoscrizioni), in sola lettura. */

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const today = new Date();
const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);

function ics(name: string, extra = '') {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `X-WR-CALNAME:${name}`,
    'BEGIN:VEVENT',
    'UID:lezione@test',
    `DTSTART;TZID=Europe/Rome:${ymd(today)}T100000`,
    `DTEND;TZID=Europe/Rome:${ymd(today)}T110000`,
    'RRULE:FREQ=WEEKLY;COUNT=4',
    'SUMMARY:Lezione di cinese',
    'LOCATION:Aula 3',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:gita@test',
    `DTSTART;VALUE=DATE:${ymd(today)}`,
    `DTEND;VALUE=DATE:${ymd(tomorrow)}`,
    'SUMMARY:Gita',
    'END:VEVENT',
    extra,
    'END:VCALENDAR',
    '',
  ]
    .filter(Boolean)
    .join('\r\n');
}

async function start(page: Page) {
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
}
async function closeTop(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
}

test('file .ics dal Calendario: eventi separati, marcati, in sola lettura; nascondi, spegni, rimuovi', async ({
  page,
}) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(u.hostname) && /^https?:/.test(u.protocol))
      external.push(r.url());
  });
  await start(page);

  // un impegno proprio, che non deve mai essere toccato
  await page.getByTestId('tab-schedule').click();
  await page.locator('#quick-add').fill('Dentista 15-16');
  await page.locator('#quick-add').press('Enter');

  const dir = mkdtempSync(join(tmpdir(), 'ics-'));
  const file = join(dir, 'scuola.ics');
  writeFileSync(file, ics('Scuola'));
  await page.getByTestId('tab-calendar').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('calendar-import-ics').click();
  await (await chooser).setFiles(file);
  await expect(page.getByText('«Scuola»: 5 eventi')).toBeVisible();

  // Programma: blocco a orario marcato e striscia «tutto il giorno»
  await page.getByTestId('tab-schedule').click();
  const block = page.locator('.ev-block.external', { hasText: 'Lezione di cinese' });
  await expect(block).toBeVisible();
  await expect(block).toHaveAttribute('aria-label', /10:00–11:00.*importato, Scuola/);
  await expect(page.locator('.allday-ev', { hasText: 'Gita' })).toBeVisible();
  await expect(page.locator('.ev-block', { hasText: 'Dentista' })).not.toHaveClass(/external/);

  // sola lettura: si apre la scheda, non il modulo
  await block.click();
  await expect(page.getByTestId('ext-event')).toContainText('Dal calendario «Scuola»');
  await expect(page.getByTestId('ext-event')).toContainText('Aula 3');
  await expect(page.getByTestId('event-save')).toHaveCount(0);
  await page.getByTestId('ext-hide').click();
  await expect(page.locator('.ev-block', { hasText: 'Lezione di cinese' })).toHaveCount(0);
  await page.getByRole('status').filter({ hasText: 'Evento nascosto' }).getByRole('button', { name: 'Annulla' }).click();
  await expect(page.locator('.ev-block', { hasText: 'Lezione di cinese' })).toBeVisible();

  // Oggi: in agenda con il nome del calendario
  await page.getByTestId('tab-today').click();
  await expect(page.locator('.event-card', { hasText: 'Lezione di cinese' })).toContainText('Scuola');
  await expect(page.locator('.event-card', { hasText: 'Gita' })).toContainText('Tutto il giorno');

  // dopo il riavvio c'è ancora; poi lo si spegne e lo si rimuove dalle Impostazioni
  await page.reload();
  await page.getByTestId('tab-tools').click();
  await page.getByRole('button', { name: /^Impostazioni/ }).click();
  await page.getByTestId('open-extcal').click();
  const card = page.locator('.extcal-card');
  await expect(card).toContainText('Dal file scuola.ics');
  await card.getByRole('checkbox', { name: 'Mostra nel Programma e in Oggi' }).uncheck();
  await closeTop(page);
  await closeTop(page);
  await page.getByTestId('tab-schedule').click();
  await expect(page.locator('.ev-block', { hasText: 'Lezione di cinese' })).toHaveCount(0);
  await expect(page.locator('.ev-block', { hasText: 'Dentista' })).toBeVisible();

  await page.getByTestId('tab-calendar').click();
  await page.getByRole('button', { name: 'Calendari esterni' }).click();
  await page.locator('.extcal-card').getByRole('button', { name: 'Rimuovi' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Rimuovi' }).click();
  await expect(page.locator('.extcal-card')).toHaveCount(0);
  await closeTop(page);
  await page.getByTestId('tab-schedule').click();
  await expect(page.locator('.ev-block', { hasText: 'Dentista' })).toBeVisible();

  // nessuna chiamata di rete senza sottoscrizione
  expect(external).toEqual([]);
});

test('sottoscrizione a un indirizzo: prima lettura, «aggiorna ora», nessuna novità se il calendario è uguale', async ({
  page,
}) => {
  let body = ics('Palestra');
  let hits = 0;
  let notModified = 0;
  await page.route('https://calendari.example/palestra.ics', async (route) => {
    hits++;
    const inm = route.request().headers()['if-none-match'];
    const etag = `"v${body.length}"`;
    const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag' };
    if (inm === etag) {
      notModified++;
      return route.fulfill({ status: 304, headers: cors });
    }
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'text/calendar', etag },
      body,
    });
  });
  await start(page);
  expect(hits).toBe(0);

  await page.getByTestId('tab-calendar').click();
  await page.getByRole('button', { name: 'Calendari esterni' }).click();
  const form = page.getByTestId('extcal-subscribe');
  await form.getByLabel('Indirizzo del calendario').fill('webcal://calendari.example/palestra.ics');
  await form.getByRole('button', { name: 'Iscriviti' }).click();
  await expect(page.locator('.extcal-card')).toContainText('https://calendari.example/palestra.ics');
  await expect(page.locator('.extcal-card')).toContainText('5 eventi');
  expect(hits).toBe(1);

  // il calendario cambia: «aggiorna ora» porta il nuovo evento
  body = ics(
    'Palestra',
    [
      'BEGIN:VEVENT',
      'UID:nuovo@test',
      `DTSTART:${ymd(tomorrow)}T080000Z`,
      'SUMMARY:Spinning',
      'END:VEVENT',
    ].join('\r\n'),
  );
  await page.getByRole('button', { name: 'Aggiorna ora' }).click();
  await expect(page.locator('.extcal-card')).toContainText('6 eventi');

  // nessun cambiamento (sul web il browser rivalida da sé con l'ETag; qui conta l'impronta del contenuto)
  await page.getByRole('button', { name: 'Aggiorna ora' }).click();
  await expect(page.getByText('«Palestra»: nessuna novità')).toBeVisible();
  expect(hits).toBe(3);
  expect(notModified).toBe(0); // nessuna intestazione condizionale dal browser: niente richiesta preliminare CORS

  // indirizzo non valido
  await form.getByLabel('Indirizzo del calendario').fill('ftp://x');
  await form.getByRole('button', { name: 'Iscriviti' }).click();
  await expect(form.getByRole('alert')).toContainText('Indirizzo non valido');
});
