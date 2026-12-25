import { test, expect, type Page } from '@playwright/test';

/** Seconda mandata, punto 4: ricordi dinamici in Oggi. */

async function seed(page: Page) {
  await page.evaluate(async () => {
    type W = {
      __diario: {
        repo: { writeSnapshot: (s: unknown, b: Map<string, Blob>, m: string, st: boolean) => Promise<void> };
      };
    };
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const t = new Date();
    const at = (y: number, m: number, d: number) =>
      iso(new Date(t.getFullYear() + y, t.getMonth() + m, t.getDate() + d));
    const now = Date.now();
    const days = [
      { date: at(-1, 0, 0), mood: 5 },
      { date: at(-2, 0, 0), mood: 1, weather: { code: 'snow' } },
      { date: at(0, -1, 0), mood: 4 },
      { date: at(-3, 2, 5), mood: 3 },
    ].map((d) => ({ ...d, schema: 5, createdAt: now, updatedAt: now }));
    const notes = [
      {
        id: 'n1',
        date: at(-1, 0, 0),
        text: 'Abbiamo fatto il pupazzo di neve in cortile con tutti i vicini.',
      },
      {
        id: 'n2',
        date: at(-3, 2, 5),
        text: 'Una giornata qualunque, ma con un tramonto bellissimo sul fiume.',
      },
    ].map((n) => ({ ...n, kind: 'free', createdAt: now, updatedAt: now }));
    await (window as unknown as W).__diario.repo.writeSnapshot(
      {
        format: 'diario-snapshot',
        schema: 5,
        exportedAt: now,
        app: 'test',
        days,
        notes,
        events: [],
        photos: [],
        categories: [],
        places: [],
        countdowns: [],
        counters: [],
        calendars: [],
        settings: null,
      },
      new Map(),
      'replace',
      false,
    );
  });
}

test('ricordi: anni passati, un mese fa, filtri, fissati, apertura del giorno', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
  await seed(page);
  await page.reload();

  const section = page.getByTestId('memories');
  const cards = section.getByTestId('memory-card');
  await expect(cards.first()).toBeVisible();
  const reasons = await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-reason')));
  expect(reasons).toEqual(expect.arrayContaining(['yearAgo', 'onThisDay', 'monthAgo', 'random']));
  await expect(section.locator('[data-reason="yearAgo"]')).toContainText('Un anno fa');
  await expect(section.locator('[data-reason="onThisDay"]')).toContainText('2 anni fa');

  // filtro per tipo: solo umore
  await section.getByTestId('memories-kind-mood').click();
  await expect(cards.first()).toBeVisible();
  expect(new Set(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind'))))).toEqual(
    new Set(['mood']),
  );
  await section.getByRole('button', { name: 'Tutti' }).click();
  await expect(section.locator('[data-kind="sentence"]').first()).toBeVisible();

  // fissa il ricordo del mese scorso: dopo il riavvio è il primo, marcato «Fissato»
  const month = section.locator('[data-reason="monthAgo"]');
  await month.getByTestId('memory-pin').click();
  await page.reload();
  await expect(cards.first()).toHaveAttribute('data-reason', 'pinned');
  await expect(cards.first()).toContainText('Fissato');
  await expect(cards.first().getByTestId('memory-pin')).toHaveAttribute('aria-pressed', 'true');
  // «altri ricordi» rimescola senza perdere il fissato
  await section.getByTestId('memories-shuffle').click();
  await expect(cards.first()).toHaveAttribute('data-reason', 'pinned');

  // un tocco apre il giorno
  await section.locator('[data-reason="yearAgo"] .memory-open').click();
  await expect(page.locator('.editor-body')).toBeVisible();
  await expect(page.getByTestId('note-free')).toHaveValue(/pupazzo di neve/);
});
