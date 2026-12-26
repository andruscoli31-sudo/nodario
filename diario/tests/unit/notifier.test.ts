import { expect, test, vi } from 'vitest';

/** Un componente Capacitor risponde a qualunque nome, `then` compreso: come fa sul telefono. */
const calls: [string, unknown][] = [];
let exact = 'denied';
const answers: Record<string, () => unknown> = {
  checkPermissions: () => ({ display: 'granted' }),
  getPending: () => ({ notifications: [{ id: 7 }] }),
  checkExactNotificationSetting: () => ({ exact_alarm: exact }),
};
const plugin = new Proxy({}, {
  get: (_, name: string) => async (arg: unknown) => {
    if (name === 'then') throw new Error('"LocalNotifications.then()" is not implemented on android');
    calls.push([name, arg]);
    return answers[name]?.();
  },
});
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: plugin }));
vi.mock('../../src/platform/native', () => ({ isNative: () => true, DiarioNative: {} }));

test('su Android i promemoria si programmano davvero, senza aprire le impostazioni', async () => {
  const { notifier } = await import('../../src/platform/notifications');
  const n = notifier();
  expect(await n.permission()).toBe('granted');
  const one = { id: 1, at: Date.now() + 60_000, local: '', title: 'Dentista', body: '', date: '2027-03-11', kind: 'reminder' as const };
  await n.replaceAll([one]);
  const sent = () => (calls.findLast(([c]) => c === 'schedule')![1] as { notifications: { title: string; isExactNotification: boolean }[] }).notifications;
  expect(sent()).toMatchObject([{ title: 'Dentista', isExactNotification: false }]);
  expect(calls.find(([c]) => c === 'cancel')![1]).toEqual({ notifications: [{ id: 7 }] });
  exact = 'granted';
  await n.replaceAll([one]);
  expect(sent()[0]!.isExactNotification).toBe(true);
});
