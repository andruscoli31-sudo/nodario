import { test, expect, type Browser, type Page } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
// @ts-expect-error file JavaScript senza tipi
import { startServer } from '../../../server/test/local.mjs';
import { closeTop, day, openTool, snapshot, start } from './helpers';

/**
 * Il percorso intero: due telefoni, il server vero in locale, un'AI con un client MCP vero.
 * Il Diario parla solo con indirizzi https: qui «https://server.prova» arriva al server locale.
 */
const KEY = 'chiave-di-prova-per-i-test-1234567890';
const URL_ = 'https://server.prova';
let mf: { dispose(): Promise<void>; ready: Promise<URL>; getD1Database(n: string): Promise<{ prepare(q: string): { all(): Promise<{ results: unknown[] }> } }> };
let base = '';
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  mf = await startServer({ key: KEY });
  base = (await mf.ready).href.replace(/\/$/, '');
});
const phones: Page[] = [];
// prima si chiudono i telefoni, poi il server: una richiesta ancora in viaggio non deve finire nella prova dopo
test.afterAll(async () => {
  for (const p of phones) {
    await p.context().unrouteAll({ behavior: 'wait' });
    await p.context().close();
  }
  await mf.dispose();
});

async function phone(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  phones.push(page);
  await ctx.route(URL_ + '/**', async (r) => {
    const q = r.request();
    const res = await fetch(q.url().replace(URL_, base), { method: q.method(), headers: q.headers(), body: q.postDataBuffer() as BodyInit | null });
    await r.fulfill({ status: res.status, headers: { ...Object.fromEntries(res.headers), 'access-control-allow-origin': '*' }, body: Buffer.from(await res.arrayBuffer()) });
  });
  await start(page);
  return page;
}
const sync = (p: Page) => p.evaluate(() => (window as unknown as { __diario: { syncNow(): Promise<boolean> } }).__diario.syncNow());
type Ev = { id: string; title: string; start: string; origin?: { agent: string } };
const events = async (p: Page) => (await snapshot<{ events: Ev[] }>(p)).events;

test('collega, invia, recupera su un telefono nuovo; l’AI propone, accetto, si vede ovunque', async ({ browser }) => {
  test.setTimeout(90_000);
  const a = await phone(browser);
  await a.getByTestId('write').click();
  await a.getByRole('radio', { name: 'Bene' }).click();
  await a.getByTestId('note-free').fill('Nota segretissima sul mare');
  await a.getByRole('button', { name: 'Fatto' }).click();
  await a.getByTestId('tab-schedule').click();
  await a.locator('#quick-add').fill('Dentista domani 15-16');
  await a.locator('#quick-add').press('Enter');

  await openTool(a, 'sync');
  await expect(a.getByText('Gli impegni invece il server li legge')).toBeVisible();
  await a.getByTestId('sync-url').fill(URL_);
  await a.getByTestId('sync-key').fill('sbagliata');
  await a.getByTestId('sync-connect').click();
  await expect(a.getByRole('alert')).toContainText('La chiave non è giusta');
  await a.getByTestId('sync-key').fill(KEY);
  await a.getByTestId('sync-connect').click();
  await expect(a.getByText('Tutto inviato')).toBeVisible();

  // sul server l'impegno si legge, la nota no
  const db = await mf.getD1Database('DB');
  const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all()).results as { name: string }[];
  const dump = (await Promise.all(tables.map(async (t) => JSON.stringify((await db.prepare(`SELECT * FROM "${t.name}"`).all()).results)))).join('\n');
  expect(dump).toContain('Dentista');
  expect(dump).not.toContain('segretissima');
  expect(dump).not.toContain('"mood"');

  await a.getByTestId('show-code').click();
  const code = await a.getByTestId('recovery-code').innerText();

  // telefono nuovo: la sola chiave non basta, il codice sì
  const b = await phone(browser);
  await openTool(b, 'sync');
  await b.getByTestId('sync-url').fill(URL_);
  await b.getByTestId('sync-key').fill(KEY);
  await b.getByTestId('sync-connect').click();
  await expect(b.getByRole('alert')).toContainText('serve il codice di recupero');
  await b.getByTestId('sync-code').fill(code);
  await b.getByRole('button', { name: 'Collega con il codice' }).click();
  await expect(b.getByText('Tutto inviato')).toBeVisible();
  await closeTop(b);
  await b.getByTestId('tab-today').click();
  await expect(b.getByTestId('sheet')).toContainText('Nota segretissima');

  // l'AI: chiave creata dall'app, client MCP vero
  await closeTop(a);
  await openTool(a, 'agents');
  await a.getByTestId('agent-create').click();
  const made = a.getByTestId('agent-made');
  const key = await made.locator('output').nth(1).innerText();
  await expect(made.locator('output').nth(0)).toHaveText(URL_ + '/mcp');
  const mcp = new Client({ name: 'prova', version: '1.0.0' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + key } } }));
  const tools = (await mcp.listTools()).tools.map((t) => t.name);
  const propose = tools.find((t) => /propo/.test(t) && !/esito|status|list/.test(t))!;
  const agenda = tools.find((t) => /agenda/.test(t))!;
  const read = JSON.stringify(await mcp.callTool({ name: agenda, arguments: { from: day(0), to: day(7) } }));
  expect(read).toContain('Dentista');
  expect(read).not.toContain('segretissima');
  const tool = (await mcp.listTools()).tools.find((t) => t.name === propose)!;
  expect(tool.description).toMatch(/invent/i);
  const args = { proposals: [{ title: 'Cena da Teresa', start: `${day(2)}T20:00`, end: `${day(2)}T22:00`, source: 'Email di Teresa', reason: 'Invito', ref: 'mail-77' }] };
  const key0 = Object.keys((tool.inputSchema as { properties: object }).properties).find((k) => /prop|event|items/.test(k))!;
  const call = () => mcp.callTool({ name: propose, arguments: { [key0]: args.proposals } });
  const r1 = JSON.stringify(await call());
  expect(r1).not.toContain('"isError":true');
  await call(); // la seconda volta è già vista

  await sync(a);
  await closeTop(a);
  await openTool(a, 'proposals');
  await expect(a.getByTestId('ticket')).toHaveCount(1);
  await expect(a.getByTestId('ticket')).toContainText('Email di Teresa');
  expect((await events(a)).map((e) => e.title)).toEqual(['Dentista']);
  await a.getByTestId('accept').click();
  await expect(a.getByTestId('ticket')).toHaveCount(0);
  await sync(a);
  await sync(b);
  expect((await events(b)).map((e) => e.title).sort()).toEqual(['Cena da Teresa', 'Dentista']);
  await b.getByTestId('tab-schedule').click();
  await b.getByRole('button', { name: 'Settimana', exact: true }).or(b.getByRole('radio', { name: 'Settimana' })).first().click();

  // stesso impegno cambiato senza rete su due telefoni: titolo da uno, luogo dall'altro; sul titolo doppio si avvisa
  const edit = (p: Page, title: string) =>
    p.evaluate(async (x) => {
      const { repo, eventIndex, reloadAll } = (window as unknown as { __diario: { repo: { put(s: string, e: unknown): Promise<void> }; eventIndex: { all(): Ev[] }; reloadAll(f: boolean): Promise<void> } }).__diario;
      type Ev = { title: string };
      const e = [...eventIndex.all()].find((v) => v.title.startsWith('Dentista'))!;
      await repo.put('events', { ...e, title: x, updatedAt: Date.now() });
      await reloadAll(true);
    }, title);
  await edit(a, 'Dentista: controllo');
  await edit(b, 'Dentista e pulizia');
  await sync(a);
  await sync(b);
  await sync(a);
  const [ta, tb] = [await events(a), await events(b)].map((l) => l.find((e) => e.title.startsWith('Dentista'))!.title);
  expect(ta).toBe(tb);
  await openTool(b, 'sync');
  await b.getByRole('button', { name: 'Una modifica da rivedere' }).click();
  await expect(b.getByTestId('conflict')).toContainText('Dentista: controllo');
  await expect(b.getByTestId('conflict')).toContainText('Dentista e pulizia');

  // revoca: la chiave smette subito, il registro racconta cosa è successo
  await closeTop(a);
  await openTool(a, 'agents');
  await expect(a.locator('.log')).toContainText('ha proposto 1 impegno');
  await a.getByTestId('agent-revoke').click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Togli l’accesso' }).click();
  await expect(a.getByTestId('agent')).toHaveCount(0);
  await expect(call()).rejects.toThrow();
});
