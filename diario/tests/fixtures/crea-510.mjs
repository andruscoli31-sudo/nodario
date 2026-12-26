// Crea i backup di prova con il VERO Diario 5.1.0 (commit 02465a5 del repo «diario», compilato).
// npx vite preview --outDir <dist della 5.1.0> --port 4180   poi   node diario/tests/fixtures/crea-510.mjs
// I dati sono inventati e toccano ogni tipo di voce: note di tutti i tipi, foto, eccezioni, serie divise,
// motivi e colori personali, contatori, canzoni, calendario esterno, ordine delle sezioni.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { demo } from './demo.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const at = Date.parse('2027-03-01T08:00:00Z');
const stamp = { createdAt: at, updatedAt: at };
const patterns = ['stripes', 'cow', 'dots', 'checks', 'waves', 'diagonal'];
const full = structuredClone(demo);
full.events = full.events.filter((e) => !e.allDay).map(({ place, ...e }) => (place ? { ...e, note: place } : e));
full.notes.push(
  { id: 'r1', date: '2027-03-10', kind: 'reflection', text: '**Oggi** ho capito che\n- la lentezza aiuta\n- la fretta no', ...stamp },
  { id: 'l1', date: '2027-03-10', kind: 'learned', text: 'I semi di basilico vogliono 20 gradi.', ...stamp },
  { id: 'a1', date: '2027-03-09', kind: 'answer', promptId: 'mia', text: 'La telefonata con mia sorella.', ...stamp },
);
patterns.forEach((pattern, i) =>
  full.events.push({ id: 'motivo-' + pattern, title: 'Motivo ' + pattern, note: '', start: `2027-04-0${i + 1}T10:00`, end: `2027-04-0${i + 1}T11:00`, categoryId: null, reminders: [], style: { color: i % 2 ? 'verde-3' : '#FF22CC', pattern, ...(i > 2 ? { color2: 'giallo-1' } : {}) }, ...stamp }),
);
const yoga = full.events.find((e) => e.id === 'e3');
yoga.rule.until = '2027-06-30';
yoga.exceptions = { '2027-03-15': { skip: true }, '2027-03-22': { override: { title: 'Ceramica (forno)', start: '2027-03-22T18:00', end: '2027-03-22T20:00' } } };
full.events.push({ ...yoga, id: 'e3b', start: '2027-07-05T19:00', end: '2027-07-05T21:00', rule: { freq: 'weekly', interval: 2 }, exceptions: {}, seriesOf: 'e3' });
full.days[1].song = { url: 'https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl', provider: 'spotify', title: 'Canzone inventata', author: 'Gruppo inventato' };
full.days[2].song = { text: 'La sigla di quel cartone' };
const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Scuola', 'BEGIN:VEVENT', 'UID:lezione@prova', 'DTSTART;TZID=Europe/Rome:20270311T100000', 'DTEND;TZID=Europe/Rome:20270311T110000', 'RRULE:FREQ=WEEKLY;COUNT=4', 'SUMMARY:Lezione di cinese', 'LOCATION:Aula 3', 'END:VEVENT', 'BEGIN:VEVENT', 'UID:gita@prova', 'DTSTART;VALUE=DATE:20270320', 'DTEND;VALUE=DATE:20270321', 'SUMMARY:Gita', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'it-IT', timezoneId: 'Europe/Rome', viewport: { width: 412, height: 915 } });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
await page.clock.setFixedTime(new Date('2027-03-11T09:20:00+01:00'));
await page.goto(process.env.BASE ?? 'http://localhost:4180/');
await page.getByTestId('ob-start').click();
await page.getByTestId('ob-skip').click();
await page.evaluate(async (s) => {
  const { repo, settings, reloadAll } = window.__diario;
  const cur = settings.peek();
  s.settings = { ...cur, customColors: ['#FF22CC'], theme: 'light', prompts: [...cur.prompts, { id: 'mia', text: 'Chi hai sentito oggi?', enabled: true, order: 99 }], writeReminder: true, writeReminderTime: '21:15', sections: { ...cur.sections, hidden: ['dream'] } };
  await repo.writeSnapshot(s, new Map(), 'replace');
  for (let i = 0; i < 3; i++) {
    const make = async (w, h) => {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
      g.fillStyle = ['#2B5C9E', '#A8470F', '#4A7318'][i]; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(w * 0.7, h * 0.3, h * 0.15, 0, 7); g.fill();
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    };
    const big = await make(640, 480), small = await make(160, 120), t = Date.now() + i;
    await repo.putPhoto({ id: 'f' + i, date: `2027-03-0${9 - i}`, caption: ['Il fiume', 'Tazza storta', ''][i], width: 640, height: 480, mime: 'image/jpeg', bytes: big.size, blobKey: 'b' + i, thumbKey: 't' + i, createdAt: t, updatedAt: t }, big, small);
  }
  await reloadAll();
}, full);
await page.reload();
await page.getByTestId('tab-calendar').click();
let chooser = page.waitForEvent('filechooser');
await page.getByTestId('calendar-import-ics').click();
await (await chooser).setFiles({ name: 'scuola.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) });
await page.getByText('«Scuola»').first().waitFor();
await page.getByTestId('tab-tools').click();
await page.getByRole('button', { name: /^Dati e backup/ }).click();
const dir = new URL('./v510/', import.meta.url).pathname;
let dl = page.waitForEvent('download');
await page.getByTestId('export-zip').click();
await (await dl).saveAs(dir + 'backup.zip');
await page.getByRole('button', { name: /cifrato/i }).click();
const pass = page.locator('input[type=password]');
await pass.nth(0).fill('frase di prova');
await pass.nth(1).fill('frase di prova');
dl = page.waitForEvent('download');
await page.getByRole('alertdialog').locator('.btn-primary').click();
await (await dl).saveAs(dir + 'backup-cifrato.diario');
const counts = await page.evaluate(async () => {
  const s = await window.__diario.repo.snapshot('');
  return Object.fromEntries(Object.entries(s).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length]));
});
writeFileSync(dir + 'conteggi.json', JSON.stringify(counts, null, 2) + '\n');
console.log(counts);
await browser.close();
