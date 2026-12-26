import { test, expect, type CDPSession, type Page } from '@playwright/test';

/**
 * Regressione BUGS.md B-01 (Gboard: correzione automatica e dettatura).
 * La tastiera viene simulata con il protocollo DevTools (`Input.imeSetComposition`),
 * che produce gli stessi eventi di composizione di una tastiera Android: la parola
 * cresce lettera per lettera, poi viene confermata o sostituita (correzione automatica).
 * Durante la composizione l'app non deve mai riscrivere il campo né bloccare i tasti.
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __ime: { composing: boolean; sets: string[]; starts: number };
    };
    w.__ime = { composing: false, sets: [], starts: 0 };
    for (const P of [HTMLTextAreaElement.prototype, HTMLInputElement.prototype]) {
      const d = Object.getOwnPropertyDescriptor(P, 'value')!;
      Object.defineProperty(P, 'value', {
        ...d,
        set(v: string) {
          if (w.__ime.composing) w.__ime.sets.push(String(v));
          d.set!.call(this, v);
        },
      });
    }
    document.addEventListener('compositionstart', () => ((w.__ime.composing = true), w.__ime.starts++), true);
    document.addEventListener('compositionend', () => (w.__ime.composing = false), true);
  });
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
});

async function compose(page: Page, cdp: CDPSession, word: string, commit = true) {
  for (let i = 1; i <= word.length; i++) {
    await cdp.send('Input.imeSetComposition', {
      text: word.slice(0, i),
      selectionStart: i,
      selectionEnd: i,
    });
    await page.waitForTimeout(25);
  }
  if (commit) await cdp.send('Input.insertText', { text: word });
}

const writesDuringComposition = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ime: { sets: string[] } }).__ime.sets);

test('nota: la composizione non viene mai riscritta, anche se l’archivio si ricarica', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await page.getByTestId('write').click();
  const note = page.getByTestId('note-free');
  await expect(note).toHaveAttribute('spellcheck', 'true');
  await expect(note).toHaveAttribute('autocorrect', 'on');
  await expect(note).toHaveAttribute('autocomplete', 'on');
  await note.click();
  await compose(page, cdp, 'Buongiorno');
  await page.keyboard.type(' ');
  await page.waitForTimeout(600); // salvataggio della prima parola
  // composizione lunga, come la digitazione vocale, con un ricaricamento dell'archivio in mezzo
  await compose(page, cdp, 'oggi piove', false);
  // l'archivio su disco ha una copia più vecchia del giorno (salvataggio non ancora avvenuto,
  // caricamento in background lento): il ricaricamento non deve sostituire ciò che si scrive
  await page.evaluate(async () => {
    type Bundle = { notes: { text: string }[] };
    const d = (
      window as unknown as {
        __diario: {
          selected: { value: string };
          repo: { loadDay(d: string): Promise<Bundle>; putDay(b: Bundle): Promise<void> };
          reloadAll(): Promise<void>;
        };
      }
    ).__diario;
    const day = await d.repo.loadDay(d.selected.value);
    await d.repo.putDay({ ...day, notes: day.notes.map((n) => ({ ...n, text: 'VECCHIO' })) });
    await d.reloadAll();
  });
  // subito dopo il ricaricamento il campo ha ancora la parola in composizione…
  await page.waitForTimeout(150);
  await expect(note).toHaveValue('Buongiorno oggi piove');
  // …e ciò che finisce su disco è il testo scritto, non la copia vecchia
  await page.waitForTimeout(600);
  const saved = await page.evaluate(async () => {
    const d = (
      window as unknown as {
        __diario: {
          selected: { value: string };
          repo: { loadDay(d: string): Promise<{ notes: { text: string }[] }> };
        };
      }
    ).__diario;
    return (await d.repo.loadDay(d.selected.value)).notes.map((n) => n.text);
  });
  expect(saved).toEqual(['Buongiorno oggi piove']);
  await compose(page, cdp, 'oggi piove forte');
  await expect(note).toHaveValue('Buongiorno oggi piove forte');
  expect(
    await page.evaluate(() => (window as unknown as { __ime: { starts: number } }).__ime.starts),
  ).toBeGreaterThan(0);
  expect(await writesDuringComposition(page)).toEqual([]);
  // il testo resta anche dopo la chiusura e il riavvio
  await page.getByRole('button', { name: 'Fatto' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('sheet')).toContainText('Buongiorno oggi piove forte');
});

test('nota: Invio durante la composizione non interviene', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await page.getByTestId('write').click();
  const note = page.getByTestId('note-free');
  await note.click();
  await page.keyboard.type('- uno');
  await compose(page, cdp, 'due', false);
  // Invio con la composizione aperta: lo gestisce la tastiera, l'elenco non continua
  await page.evaluate(() => {
    const el = document.querySelector<HTMLTextAreaElement>('[data-testid="note-free"]')!;
    const ev = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    (window as unknown as { __prevented: boolean }).__prevented = ev.defaultPrevented;
  });
  expect(await page.evaluate(() => (window as unknown as { __prevented: boolean }).__prevented)).toBe(false);
  await cdp.send('Input.insertText', { text: 'due' });
  await expect(note).toHaveValue('- unodue');
});

test('inserimento rapido: la parola in composizione entra nel titolo anche con Invio immediato', async ({
  page,
}) => {
  const cdp = await page.context().newCDPSession(page);
  await page.getByTestId('tab-schedule').click();
  const input = page.locator('#quick-add');
  await expect(input).toHaveAttribute('autocomplete', 'on');
  await expect(input).toHaveAttribute('autocorrect', 'on');
  await input.click();
  await page.keyboard.type('domani alle 15 ');
  await compose(page, cdp, 'dentista', false);
  // conferma e Invio nello stesso istante, come fa Gboard
  await cdp.send('Input.insertText', { text: 'dentista' });
  await page.keyboard.press('Enter');
  await expect(page.getByText(/dentista/i).first()).toBeVisible();
  await expect(input).toHaveValue('');
});

test('ricerca e titolo dell’impegno: suggerimenti della tastiera attivi', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await page.getByTestId('tab-calendar').click();
  const search = page.locator('#search-input');
  await expect(search).toHaveAttribute('autocomplete', 'on');
  await search.click();
  await compose(page, cdp, 'mare');
  await expect(search).toHaveValue('mare');
  await page.getByTestId('tab-schedule').click();
  await page.getByRole('button', { name: 'Nuovo impegno' }).first().click();
  const title = page.getByTestId('event-title');
  await expect(title).toHaveAttribute('autocorrect', 'on');
  await title.click();
  await compose(page, cdp, 'Cena');
  await expect(title).toHaveValue('Cena');
  expect(await writesDuringComposition(page)).toEqual([]);
});
