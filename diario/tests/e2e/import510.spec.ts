import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { closeTop, openTool, snapshot } from './helpers';

/** Passaggio dal vecchio Diario: backup creati dalla 5.1.0 vera (vedi fixtures/crea-510.mjs), voce per voce. */
const dir = 'tests/fixtures/v510/';
const zip = unzipSync(new Uint8Array(readFileSync(dir + 'backup.zip')));
type Snap = Record<string, { id?: string; date?: string }[]> & { settings: Record<string, unknown> };
const old = JSON.parse(strFromU8(zip['diario.json']!)) as Snap;
const counts = JSON.parse(readFileSync(dir + 'conteggi.json', 'utf8')) as Record<string, number>;
const KINDS = ['days', 'notes', 'events', 'photos', 'categories', 'places', 'countdowns', 'counters', 'calendars'] as const;

async function guided(page: Page, file: string, pass?: string) {
  await page.clock.setFixedTime(new Date('2027-03-11T09:20:00+01:00'));
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-file').click();
  await (await chooser).setFiles(dir + file);
  if (pass) {
    await page.locator('input[type=password]').first().fill(pass);
    await page.getByRole('alertdialog').locator('.btn-primary').click();
  }
  await expect(page.getByTestId('import-preview')).toContainText('3 foto');
  await page.getByTestId('import-apply').click();
  await expect(page.getByText('Le voci del backup ci sono tutte.')).toBeVisible();
  await expect(page.getByText('Non disinstallare il vecchio Diario')).toBeVisible();
}

/** Ogni voce del backup è nell'archivio con gli stessi campi e gli stessi valori. */
async function same(page: Page) {
  const now = await snapshot<Snap>(page);
  for (const k of KINDS) {
    expect(now[k]!.length, k).toBe(counts[k]);
    expect(old[k]!.length, k).toBe(counts[k]);
    const key = (x: { id?: string; date?: string }) => (k === 'days' ? x.date! : x.id!);
    const by = new Map(now[k]!.map((x) => [key(x), x]));
    for (const x of old[k]!) {
      const { schema: _s, updatedAt: _u, createdAt: _c, ...want } = x as Record<string, unknown>;
      expect(by.get(key(x)), `${k} ${key(x)}`).toMatchObject(want);
    }
  }
  for (const f of ['prompts', 'customColors', 'sections', 'writeReminder', 'writeReminderTime', 'theme', 'defaultReminders'])
    expect(now.settings[f], f).toEqual(old.settings[f]);
}
/** Le foto sono identiche, byte per byte. */
async function photos(page: Page) {
  for (const p of old.photos as unknown as { id: string; blobKey: string; bytes: number }[]) {
    const got = await page.evaluate(async (k) => {
      const b = await (window as unknown as { __diario: { repo: { getBlob(k: string): Promise<Blob> } } }).__diario.repo.getBlob(k);
      const h = await crypto.subtle.digest('SHA-256', await b.arrayBuffer());
      return [b.size, [...new Uint8Array(h)].join()];
    }, p.blobKey);
    const file = Object.entries(zip).find(([n]) => n.includes(p.id) || n.includes(p.blobKey))![1];
    const h = await crypto.subtle.digest('SHA-256', new Uint8Array(file));
    expect(got).toEqual([file.length, [...new Uint8Array(h)].join()]);
  }
}

test('primo avvio: il backup ZIP della 5.1.0 arriva tutto, con i conteggi prima e dopo', async ({ page }) => {
  await guided(page, 'backup.zip');
  for (const row of await page.getByTestId('counts-table').locator('tbody tr').all()) {
    const [a, b] = await row.locator('td').allInnerTexts();
    expect(b).toBe(a);
  }
  await page.getByTestId('ob-open').click();
  await expect(page.getByTestId('sheet')).toContainText('Le magnolie');
  await same(page);
  await photos(page);
  // e resta dopo il riavvio
  await page.reload();
  await expect(page.getByTestId('sheet')).toContainText('Le magnolie');
  await same(page);
  // motivi, calendario esterno e contatori si vedono
  await page.evaluate(() => ((window as unknown as { __diario: { selected: { value: string } } }).__diario.selected.value = '2027-04-01'));
  await page.getByTestId('tab-schedule').click();
  await expect(page.locator('.ev-block', { hasText: 'Motivo stripes' })).toHaveAttribute('data-style', '#FF22CC;stripes');
  await page.evaluate(() => ((window as unknown as { __diario: { selected: { value: string } } }).__diario.selected.value = '2027-03-11'));
  await expect(page.locator('.ev-block.external', { hasText: 'Lezione di cinese' })).toBeVisible();
  await page.getByTestId('tab-today').click();
  await expect(page.locator('.ct-row-item')).toHaveCount(2);
});

test('il backup cifrato della 5.1.0 si apre solo con la sua frase', async ({ page }) => {
  await guided(page, 'backup-cifrato.diario', 'frase di prova');
  await same(page);
  await photos(page);
});

test('reimportare lo stesso backup non raddoppia nulla', async ({ page }) => {
  await guided(page, 'backup.zip');
  await page.getByTestId('ob-open').click();
  await openTool(page, 'data');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-file').click();
  await (await chooser).setFiles(dir + 'backup.zip');
  await page.getByTestId('import-apply').click();
  await expect(page.getByTestId('counts-table')).toBeVisible();
  await closeTop(page);
  await same(page);
});
