import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// @ts-expect-error file JavaScript senza tipi
import { NOW, answer, demo } from '../fixtures/demo.mjs';
import { closeTop, paste } from './helpers';

/** Accessibilità di tutte le schermate con axe (WCAG 2.2 AA), in chiaro e in scuro, e grandezza dei pulsanti. */
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function check(page: Page, where: string) {
  await page.waitForTimeout(350);
  const bad = await page.evaluate(async () => {
    const r = await (window as unknown as { axe: { run(c: unknown, o: unknown): Promise<{ violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] }> } }).axe.run(document, {
      // Regola ancora sperimentale di axe: confronta l'etichetta con tutto il testo visibile e boccia anche
      // «Dentista, 10:30–11:15» sopra «Dentista 10:30–11:15».
      rules: { 'label-content-name-mismatch': { enabled: false } },
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    });
    return r.violations.flatMap((v) => v.nodes.slice(0, 3).map((n) => `${v.id}: ${n.html.slice(0, 140)} ${n.failureSummary.split('\n')[1] ?? ''}`));
  });
  // Tocco: 44 px (gli impegni nella griglia sono alti quanto durano: gli stessi sono in Oggi e nella Settimana), per ciò che si preme da solo (i collegamenti nel testo no).
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, [role="radio"], select, input:not([type="checkbox"], [type="hidden"], [type="file"])')]
      .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('.visually-hidden, .leaflet-container, .ev-block, .allday-ev, [aria-hidden="true"], [inert]'))
      .map((e) => [e, e.getBoundingClientRect()] as const)
      .filter(([, r]) => r.width > 0 && r.right > 0 && r.left < innerWidth && (r.height < 43.5 || r.width < 35.5))
      .map(([e, r]) => `${Math.round(r.width)}×${Math.round(r.height)} ${e.className} ${(e.getAttribute('aria-label') ?? e.innerText).slice(0, 40)}`),
  );
  expect.soft(bad, where).toEqual([]);
  expect.soft([...new Set(small)].slice(0, 12), where + ' (tocco)').toEqual([]);
}

const TOOLS = ['proposals', 'paste', 'sync', 'agents', 'conflicts', 'stats', 'insights', 'summary', 'countdowns', 'counters', 'places', 'year', 'calendars', 'categories', 'sections', 'hashtags', 'data', 'settings'];
for (const colorScheme of ['light', 'dark'] as const)
  test('accessibilità, ' + (colorScheme === 'light' ? 'chiaro' : 'scuro'), async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.addInitScript(axe);
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto('/');
    await check(page, 'primo avvio');
    await page.getByTestId('ob-start').click();
    await check(page, 'importazione');
    await page.getByTestId('ob-skip').click();
    await check(page, 'oggi vuoto');
    await page.evaluate(async (s) => {
      const d = (window as unknown as { __diario: { repo: { writeSnapshot(s: unknown, b: Map<string, Blob>, m: string): Promise<void> }; reloadAll(f: boolean): Promise<void> } }).__diario;
      await d.repo.writeSnapshot(s, new Map(), 'replace');
      await d.reloadAll(true);
    }, demo);
    await paste(page, answer);
    await closeTop(page);
    for (const t of ['today', 'calendar', 'schedule', 'tools']) {
      await page.getByTestId('tab-' + t).click();
      await check(page, t);
    }
    await page.getByTestId('tab-schedule').click();
    for (const m of ['Settimana', 'Griglia']) {
      await page.getByRole('radio', { name: m }).or(page.getByRole('button', { name: m, exact: true })).first().click();
      await check(page, m);
    }
    const open = (l: unknown) => page.evaluate((x) => (window as unknown as { __diario: { openLayer(l: unknown): void } }).__diario.openLayer(x), l);
    for (const l of [{ type: 'editor', date: '2027-03-11' }, { type: 'event', eventId: 'e1', originalDate: '2027-03-11' }, { type: 'notes', eventId: 'e1' }]) {
      await open(l);
      await check(page, l.type);
      await closeTop(page);
    }
    for (const name of TOOLS) {
      await open({ type: 'tool', name });
      await check(page, name);
      await closeTop(page);
    }
  });
