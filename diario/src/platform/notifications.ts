import { t } from '../i18n';
import { isNative, DiarioNative } from './native';
import { NOTIFICATION_KINDS, type NotificationKind, type PlannedNotification } from './reminders';

/**
 * Notifiche: implementazione nativa (programmate dal sistema, funzionano ad app chiusa)
 * e web (timer finché la pagina è aperta, limite dichiarato all'utente).
 */

export type Permission = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface Notifier {
  permission(): Promise<Permission>;
  request(): Promise<Permission>;
  /** Sostituisce tutte le notifiche programmate con queste. */
  replaceAll(list: PlannedNotification[]): Promise<void>;
  exactAlarms(): Promise<'granted' | 'denied' | 'na'>;
  openExactAlarmSettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  readonly native: boolean;
}

/* ---------------- Web ---------------- */

class WebNotifier implements Notifier {
  readonly native = false;
  private list: PlannedNotification[] = [];
  private fired = new Set<number>();
  private timer: ReturnType<typeof setInterval> | null = null;

  async permission(): Promise<Permission> {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission === 'default' ? 'prompt' : (Notification.permission as Permission);
  }
  async request(): Promise<Permission> {
    if (!('Notification' in window)) return 'unsupported';
    const p = await Notification.requestPermission();
    return p === 'default' ? 'prompt' : (p as Permission);
  }
  async replaceAll(list: PlannedNotification[]) {
    this.list = list;
    if (!this.timer) this.timer = setInterval(() => this.tick(), 20_000);
    this.tick();
  }
  private tick() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = Date.now();
    for (const n of this.list) {
      // finestra di 2 minuti: se la pagina era sospesa più a lungo, il promemoria è considerato perso
      if (n.at <= now && now - n.at < 120_000 && !this.fired.has(n.id)) {
        this.fired.add(n.id);
        void show(n.title, n.body, n.id, { date: n.date, kind: n.kind });
      }
    }
  }
  async exactAlarms() {
    return 'na' as const;
  }
  async openExactAlarmSettings() {}
  async openNotificationSettings() {}
}

async function show(
  title: string,
  body: string,
  tag: number,
  data: { date: string; kind: NotificationKind },
) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg)
      await reg.showNotification(title, {
        body,
        tag: String(tag),
        icon: './icons/icon-192.png',
        badge: './icons/badge-96.png',
        data,
      });
    else {
      const n = new Notification(title, { body, tag: String(tag), data });
      n.onclick = () => {
        window.focus();
        tapHandler?.(data.date, data.kind);
      };
    }
  } catch {
    /* notifiche non disponibili */
  }
}

/* ---------------- Android ---------------- */

/** Un canale per tipo: ognuno si regola (o si spegne) da solo nelle impostazioni di Android. */
export const CHANNELS: Record<NotificationKind, string> = {
  reminder: 'promemoria', // id della prima mandata: chi l'aveva già regolato non perde le scelte
  writing: 'scrivere',
  memories: 'ricordi',
  counters: 'contatori',
};

class NativeNotifier implements Notifier {
  readonly native = true;
  private ln = import('@capacitor/local-notifications').then((m) => m.LocalNotifications);
  private channelLocale = '';

  async permission(): Promise<Permission> {
    const s = await (await this.ln).checkPermissions();
    return s.display === 'granted' ? 'granted' : s.display === 'denied' ? 'denied' : 'prompt';
  }
  async request(): Promise<Permission> {
    const s = await (await this.ln).requestPermissions();
    return s.display === 'granted' ? 'granted' : s.display === 'denied' ? 'denied' : 'prompt';
  }
  async replaceAll(list: PlannedNotification[]) {
    const ln = await this.ln;
    if (this.channelLocale !== t().notif.channels.reminder.name) {
      // ricreare un canale esistente aggiorna solo nome e descrizione (lingua), non le scelte dell'utente
      for (const k of NOTIFICATION_KINDS)
        await ln.createChannel({
          id: CHANNELS[k],
          name: t().notif.channels[k].name,
          description: t().notif.channels[k].description,
          importance: k === 'reminder' ? 4 : 3,
          visibility: 0,
        });
      this.channelLocale = t().notif.channels.reminder.name;
    }
    const pending = await ln.getPending();
    const keep = new Set(list.map((n) => n.id));
    const cancel = pending.notifications.filter((n) => !keep.has(n.id)).map((n) => ({ id: n.id }));
    if (cancel.length) await ln.cancel({ notifications: cancel });
    if (!list.length) return;
    // Se il permesso per gli allarmi precisi manca, Android consegna comunque in modo inesatto (alternativa dichiarata).
    await ln.schedule({
      notifications: list.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        channelId: CHANNELS[n.kind],
        smallIcon: 'ic_stat_diario',
        schedule: { at: new Date(n.at), allowWhileIdle: true },
        extra: { date: n.date, eventId: n.eventId ?? null, kind: n.kind, local: n.local },
      })),
    });
  }
  async exactAlarms() {
    try {
      const s = await (await this.ln).checkExactNotificationSetting();
      return s.exact_alarm === 'granted' ? ('granted' as const) : ('denied' as const);
    } catch {
      return 'na' as const;
    }
  }
  async openExactAlarmSettings() {
    try {
      await (await this.ln).changeExactNotificationSetting();
    } catch {
      await DiarioNative.openSettings({ target: 'exactAlarm' });
    }
  }
  async openNotificationSettings() {
    await DiarioNative.openSettings({ target: 'notifications' });
  }
}

let instance: Notifier | null = null;
export function notifier(): Notifier {
  return (instance ??= isNative() ? new NativeNotifier() : new WebNotifier());
}

type TapHandler = (date: string, kind: NotificationKind) => void;
let tapHandler: TapHandler | null = null;

/** Al tocco di una notifica: apre il giorno, nel posto giusto per il tipo. */
export async function onNotificationTap(fn: TapHandler) {
  tapHandler = fn;
  if (!isNative()) {
    // web: il service worker passa il tocco alla pagina
    navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
      const d = e.data as { type?: string; date?: string; kind?: NotificationKind } | null;
      if (d?.type === 'notification-tap' && d.date) fn(d.date, d.kind ?? 'reminder');
    });
    return;
  }
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  await LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
    const x = a.notification.extra as { date?: string; kind?: NotificationKind } | undefined;
    if (x?.date) fn(x.date, x.kind ?? 'reminder');
  });
}
