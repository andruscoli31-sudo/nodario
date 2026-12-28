import { reminders } from '@nodario/core';
import { app } from './app';
import { lang, t } from './i18n';
import { minutes } from './study';

export interface RemindSetting { on: boolean; time: string }
export const remindSetting = (): Promise<RemindSetting> => app.a.setting<RemindSetting>('remind', { on: false, time: '19:00' });
let last = '';
/** Consegna al telefono i prossimi avvisi già scritti. L'app non gira di nascosto: ogni volta che si apre o si studia si rifà il conto. */
export async function planReminders(): Promise<void> {
  const s = await remindSetting(), list = s.on ? (await reminders(app.a, s.time)).map((r) => ({ at: r.at, title: t('remind.title', { n: r.n }), text: t('remind.body', { n: minutes(r.n, r.ms / r.n) }) })) : [];
  const key = JSON.stringify([lang(), list]);
  if (key === last) return;
  await app.p.remind(list, t('remind.channel'));
  last = key;
}
