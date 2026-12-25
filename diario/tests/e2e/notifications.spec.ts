import { test, expect, type Page } from '@playwright/test';

/** Seconda mandata, punto 5: notifiche separate per tipo, permesso chiesto una volta sola, consegna. */

const STUB = () => {
  const w = window as unknown as {
    __notif: { asked: number; shown: { title: string; body?: string; data?: unknown }[] };
  };
  w.__notif = { asked: 0, shown: [] };
  let perm: NotificationPermission = 'default';
  class FakeNotification {
    static get permission() {
      return perm;
    }
    static async requestPermission() {
      w.__notif.asked++;
      perm = 'granted';
      return perm;
    }
    onclick: (() => void) | null = null;
    constructor(title: string, opts?: NotificationOptions) {
      w.__notif.shown.push({ title, body: opts?.body, data: opts?.data });
    }
  }
  Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true });
  if ('ServiceWorkerRegistration' in window)
    ServiceWorkerRegistration.prototype.showNotification = async function (
      title: string,
      opts?: NotificationOptions,
    ) {
      w.__notif.shown.push({ title, body: opts?.body, data: opts?.data });
    };
};

function romeAt(h: number, m: number): number {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
  const guess = Date.parse(`${ymd}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
  const local = new Date(guess).toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).replace(' ', 'T') + 'Z';
  return guess - (Date.parse(local) - guess);
}

async function openSettings(page: Page) {
  await page.getByTestId('tab-tools').click();
  await page.getByRole('button', { name: /^Impostazioni/ }).click();
  await expect(page.getByTestId('notif-section')).toBeVisible();
}
const stats = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __notif: { asked: number; shown: { title: string; data?: { kind?: string } }[] };
        }
      ).__notif,
  );

test('il permesso si chiede alla prima funzione che serve, una volta; il promemoria per scrivere arriva all’ora scelta', async ({
  page,
}) => {
  await page.addInitScript(STUB);
  // le 20:00 di oggi nel fuso del browser (Europe/Rome, dalla configurazione), non in quello del test
  await page.clock.install({ time: romeAt(20, 0) });
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();

  await openSettings(page);
  expect((await stats(page)).asked).toBe(0); // aprire le impostazioni non chiede nulla
  await expect(page.getByText('Consenti notifiche')).toHaveCount(0);

  await page.getByTestId('notif-writing').check();
  await expect.poll(async () => (await stats(page)).asked).toBe(1);
  await page.getByTestId('notif-writing-time').fill('20:05');
  await page.getByTestId('notif-writing-time').dispatchEvent('change');
  // giorni: tutti accesi; si spegne e riaccende la domenica
  await page.getByTestId('notif-day-6').click();
  await expect(page.getByTestId('notif-day-6')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('notif-day-6').click();

  await page.getByTestId('notif-counters').check();
  await page.getByTestId('notif-memories').check();
  await page.getByTestId('notif-reminders').check();
  await page.waitForTimeout(300);
  expect((await stats(page)).asked).toBe(1); // mai una seconda volta

  await page.clock.runFor(7 * 60_000);
  await expect
    .poll(async () => (await stats(page)).shown.filter((n) => n.data?.kind === 'writing').map((n) => n.title))
    .toEqual(['Il diario ti aspetta']);

  // le scelte restano dopo il riavvio
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId('notif-writing')).toBeChecked();
  await expect(page.getByTestId('notif-writing-time')).toHaveValue('20:05');
  await expect(page.getByTestId('notif-counters')).toBeChecked();
});

test('preavvisi degli impegni configurabili; il primo impegno con promemoria chiede il permesso', async ({
  page,
}) => {
  await page.addInitScript(STUB);
  await page.goto('/');
  await page.getByTestId('ob-start').click();
  await page.getByTestId('ob-skip').click();
  await page.getByTestId('tab-schedule').click();
  await page.getByRole('button', { name: 'Nuovo impegno' }).first().click();
  for (const label of ['All’inizio', '5 minuti prima', '30 minuti prima', '2 ore prima', 'Il giorno prima'])
    await expect(page.getByLabel(label)).toBeVisible();
  await page.getByLabel('30 minuti prima').check();
  await page.getByTestId('event-title').fill('Dentista');
  await page.getByTestId('event-save').click();
  await expect.poll(async () => (await stats(page)).asked).toBe(1);
  await openSettings(page);
  await expect(page.getByTestId('notif-reminders')).toBeChecked();
});
