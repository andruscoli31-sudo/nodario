import { useEffect, useState } from 'preact/hooks';
import { setLocale, useT } from '../../i18n';
import { newId } from '../../model/ids';
import type { GuidePrompt, Settings } from '../../model/types';
import { openLayer } from '../../app/nav';
import { counters, repo, settings, updateSettings } from '../../app/store';
import { APP_VERSION, ensureNotifications, rescheduleNow } from '../../app/services';
import { REMINDER_CHOICES } from '../../platform/reminders';
import { activeCounters } from '../../model/counters';
import { DiarioNative, isNative } from '../../platform/native';
import { notifier, type Permission } from '../../platform/notifications';
import { b64, pinStrength, WrongPinError } from '../../storage/crypto';
import { Progress, Segmented } from '../../ui/components';
import { openDialog, toast } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import './settings.css';
import { PROSE } from '../../ui/textinput';
import { importIcsFromPicker } from '../calendars/ExtCalendars';

type T = ReturnType<typeof useT>;

export function SettingsTool() {
  const t = useT();
  const s = settings.value;
  const set = (p: Partial<Settings>) => void updateSettings(p);
  return (
    <div class="stack settings">
      <section class="card stack" aria-labelledby="s-app">
        <h3 id="s-app" class="section-title">
          {t.settings.appearance}
        </h3>
        <Segmented
          label={t.settings.theme}
          value={s.theme}
          onChange={(v) => set({ theme: v })}
          options={(['system', 'light', 'dark'] as const).map((v) => ({
            value: v,
            label: t.settings.themes[v]!,
          }))}
        />
        {isNative() && (
          <label class="check">
            <input
              type="checkbox"
              checked={s.dynamicColor}
              onChange={(e) => set({ dynamicColor: (e.target as HTMLInputElement).checked })}
            />
            <span>{t.settings.dynamicColor}</span>
          </label>
        )}
        <label class="field">
          <span>{t.settings.language}</span>
          <select
            class="input"
            value={s.locale}
            onChange={(e) => {
              const l = (e.target as HTMLSelectElement).value as Settings['locale'];
              setLocale(l);
              set({ locale: l });
            }}
          >
            {(['it', 'en'] as const).map((l) => (
              <option key={l} value={l}>
                {t.settings.languages[l]}
              </option>
            ))}
          </select>
        </label>
        <label class="check">
          <input
            type="checkbox"
            checked={s.ruledPaper}
            onChange={(e) => set({ ruledPaper: (e.target as HTMLInputElement).checked })}
          />
          <span>{t.settings.ruled}</span>
        </label>
        <label class="field">
          <span>{t.settings.photoQuality}</span>
          <select
            class="input"
            value={s.photoQuality}
            onChange={(e) =>
              set({ photoQuality: (e.target as HTMLSelectElement).value as Settings['photoQuality'] })
            }
          >
            {(['small', 'medium', 'high'] as const).map((q) => (
              <option key={q} value={q}>
                {t.settings.photoQualities[q]}
              </option>
            ))}
          </select>
        </label>
      </section>
      <section class="card stack" aria-labelledby="s-sections">
        <h3 id="s-sections" class="section-title">
          {t.sections.title}
        </h3>
        <p class="hint">{t.sections.preview}</p>
        <button
          type="button"
          class="btn"
          data-testid="open-sections"
          onClick={() => openLayer({ type: 'tool', name: 'sections' })}
        >
          <Icon name="grip" size={18} />
          {t.sections.open}
        </button>
      </section>
      <section class="card stack" aria-labelledby="s-extcal">
        <h3 id="s-extcal" class="section-title">
          {t.extcal.title}
        </h3>
        <p class="hint">{t.extcal.hint}</p>
        <div class="row wrap">
          <button
            type="button"
            class="btn"
            data-testid="open-extcal"
            onClick={() => openLayer({ type: 'tool', name: 'calendars' })}
          >
            <Icon name="calendar" size={18} />
            {t.extcal.open}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => void importIcsFromPicker()}>
            <Icon name="upload" size={18} />
            {t.extcal.importFile}
          </button>
        </div>
      </section>
      <PromptsSection />
      <NotificationsSection />
      <SecuritySection />
      <section class="card stack" aria-labelledby="s-about">
        <h3 id="s-about" class="section-title">
          {t.settings.about}
        </h3>
        <p>{t.settings.version(APP_VERSION)}</p>
        <p class="hint">{t.settings.privacy}</p>
        <button type="button" class="btn" onClick={() => openLayer({ type: 'tool', name: 'changelog' })}>
          {t.settings.changelog}
        </button>
      </section>
    </div>
  );
}

/* ---------------- Domande guida (C5) ---------------- */

function PromptsSection() {
  const t = useT();
  const list = settings.value.prompts;
  const save = (prompts: GuidePrompt[]) => void updateSettings({ prompts });
  return (
    <section class="card stack" aria-labelledby="s-prompts">
      <h3 id="s-prompts" class="section-title">
        {t.settings.prompts}
      </h3>
      <p class="hint">{t.settings.promptsHint}</p>
      {list.map((p, i) => (
        <div key={p.id} class="prompt-row">
          <label class="check">
            <input
              type="checkbox"
              checked={p.enabled}
              aria-label={t.settings.promptEnabled}
              onChange={(e) =>
                save(
                  list.map((x) =>
                    x.id === p.id ? { ...x, enabled: (e.target as HTMLInputElement).checked } : x,
                  ),
                )
              }
            />
          </label>
          <label class="grow">
            <span class="visually-hidden">
              {t.settings.promptText} {i + 1}
            </span>
            <input
              {...PROSE}
              class="input"
              value={p.text || (p.builtin ? t.promptDefaults[p.builtin] : '')}
              onChange={(e) =>
                save(
                  list.map((x) => (x.id === p.id ? { ...x, text: (e.target as HTMLInputElement).value } : x)),
                )
              }
            />
          </label>
          {!p.builtin && (
            <button
              type="button"
              class="btn btn-ghost btn-icon"
              aria-label={t.common.delete}
              onClick={() => save(list.filter((x) => x.id !== p.id))}
            >
              <Icon name="trash" />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        class="btn"
        onClick={() => save([...list, { id: newId('p'), text: t.settings.promptNew, enabled: true }])}
      >
        <Icon name="plus" size={18} />
        {t.settings.promptAdd}
      </button>
    </section>
  );
}

/* ---------------- Promemoria e notifiche (F) ---------------- */

function NotificationsSection() {
  const t = useT();
  const s = settings.value;
  const n = notifier();
  const [perm, setPerm] = useState<Permission | null>(null);
  const [exact, setExact] = useState<'granted' | 'denied' | 'na'>('na');
  const [xiaomi, setXiaomi] = useState(false);
  const refresh = async () => {
    setPerm(await n.permission());
    setExact(await n.exactAlarms());
  };
  useEffect(() => {
    void refresh();
    if (isNative())
      void DiarioNative.deviceInfo()
        .then((d) => setXiaomi(d.xiaomi))
        .catch(() => {});
    const onVis = () => document.visibilityState === 'visible' && void refresh();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const ask = async () => {
    const p = await n.request();
    setPerm(p);
    if (p === 'granted') void rescheduleNow();
  };
  const toggle = async (patch: Partial<Settings>) => {
    const on = Object.values(patch).some((v) => v === true);
    // il permesso si chiede alla prima funzione che ne ha bisogno, una volta sola
    if (on) await ensureNotifications(patch);
    else await updateSettings(patch);
    await refresh();
  };
  const anyOn = s.remindersEnabled || s.memoriesNotification || s.writeReminder || s.counterReminder;
  const time = (
    key: 'memoriesNotificationTime' | 'writeReminderTime' | 'counterReminderTime',
    label: string,
    testid: string,
  ) => (
    <label class="field indent">
      <span>{label}</span>
      <input
        class="input"
        type="time"
        data-testid={testid}
        value={s[key]}
        onChange={(e) => {
          const v = (e.target as HTMLInputElement).value;
          if (v) void updateSettings({ [key]: v } as Partial<Settings>);
        }}
      />
    </label>
  );
  const hasCounters = activeCounters(counters.value).length > 0;
  return (
    <section class="card stack" aria-labelledby="s-notif" data-testid="notif-section">
      <h3 id="s-notif" class="section-title">
        {t.settings.notifications}
      </h3>
      {!n.native && <p class="hint">{t.settings.notifWebLimit}</p>}
      {perm === 'denied' && anyOn && (
        <div class="banner warn" role="alert">
          <Icon name="alert" size={20} />
          <span class="grow">{t.settings.notifBlocked}</span>
          <button type="button" class="btn" onClick={() => void n.openNotificationSettings()}>
            {t.settings.notifFix}
          </button>
        </div>
      )}
      {perm === 'prompt' && anyOn && (
        <div class="banner">
          <span class="grow">{t.settings.notifAskBody}</span>
          <button type="button" class="btn btn-primary" onClick={() => void ask()}>
            {t.settings.notifAllow}
          </button>
        </div>
      )}
      {perm === 'granted' && anyOn && <p class="hint">{t.settings.notifOk}</p>}
      {exact === 'denied' && anyOn && (
        <div class="banner warn">
          <span class="grow">{t.settings.exactDenied}</span>
          <button type="button" class="btn" onClick={() => void n.openExactAlarmSettings()}>
            {t.settings.exactFix}
          </button>
        </div>
      )}

      <label class="check">
        <input
          type="checkbox"
          data-testid="notif-reminders"
          checked={s.remindersEnabled}
          onChange={(e) => void toggle({ remindersEnabled: (e.target as HTMLInputElement).checked })}
        />
        <span>{t.settings.reminders}</span>
      </label>
      <fieldset class="plain indent reminder-choices">
        <legend class="label">{t.settings.defaultReminders}</legend>
        {REMINDER_CHOICES.map((m) => (
          <label key={m} class="check">
            <input
              type="checkbox"
              checked={s.defaultReminders.includes(m)}
              onChange={(e) =>
                void updateSettings({
                  defaultReminders: (e.target as HTMLInputElement).checked
                    ? [...s.defaultReminders, m].sort((a, b) => a - b)
                    : s.defaultReminders.filter((x) => x !== m),
                })
              }
            />
            <span>{t.event.reminderOptions[m]}</span>
          </label>
        ))}
      </fieldset>

      <label class="check">
        <input
          type="checkbox"
          data-testid="notif-writing"
          checked={s.writeReminder}
          onChange={(e) => void toggle({ writeReminder: (e.target as HTMLInputElement).checked })}
        />
        <span>{t.settings.writeReminder}</span>
      </label>
      {s.writeReminder && (
        <>
          {time('writeReminderTime', t.settings.writeReminderTime, 'notif-writing-time')}
          <fieldset class="plain indent">
            <legend class="label">{t.settings.writeReminderDays}</legend>
            <div class="notif-days" role="group">
              {t.calendar.weekdaysShort.map((label, i) => (
                <button
                  key={i}
                  type="button"
                  class="chip"
                  aria-pressed={s.writeReminderDays.includes(i)}
                  data-testid={`notif-day-${i}`}
                  onClick={() =>
                    void updateSettings({
                      writeReminderDays: s.writeReminderDays.includes(i)
                        ? s.writeReminderDays.filter((x) => x !== i)
                        : [...s.writeReminderDays, i].sort(),
                    })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <p class="hint indent">{t.settings.writeReminderHint}</p>
        </>
      )}

      <label class="check">
        <input
          type="checkbox"
          data-testid="notif-memories"
          checked={s.memoriesNotification}
          onChange={(e) => void toggle({ memoriesNotification: (e.target as HTMLInputElement).checked })}
        />
        <span>{t.settings.memories}</span>
      </label>
      {s.memoriesNotification && (
        <>
          {time('memoriesNotificationTime', t.settings.memoriesTime, 'notif-memories-time')}
          <p class="hint indent">{t.settings.memoriesHint}</p>
        </>
      )}

      <label class="check">
        <input
          type="checkbox"
          data-testid="notif-counters"
          checked={s.counterReminder}
          onChange={(e) => void toggle({ counterReminder: (e.target as HTMLInputElement).checked })}
        />
        <span>{t.settings.counterReminder}</span>
      </label>
      {s.counterReminder && (
        <>
          {time('counterReminderTime', t.settings.counterReminderTime, 'notif-counters-time')}
          <p class="hint indent">
            {hasCounters ? t.settings.counterReminderHint : t.settings.counterReminderNone}
          </p>
        </>
      )}
      {(xiaomi || isNative()) && (
        <button
          type="button"
          class={'btn' + (xiaomi ? ' btn-primary' : '')}
          onClick={() => openLayer({ type: 'tool', name: 'xiaomi' })}
        >
          {t.settings.xiaomi}
        </button>
      )}
    </section>
  );
}

/* ---------------- Sicurezza (B4, B5, B8) ---------------- */

function SecuritySection() {
  const t = useT();
  const s = settings.value;
  const [enc, setEnc] = useState(repo.encrypted);
  const [prog, setProg] = useState<{ d: number; t: number; label: (d: number, t: number) => string } | null>(
    null,
  );
  const [bio, setBio] = useState<{ available: boolean; stored: boolean }>({
    available: false,
    stored: false,
  });
  useEffect(() => {
    if (isNative())
      void DiarioNative.vaultStatus()
        .then(setBio)
        .catch(() => {});
  }, []);

  const enable = async () => {
    const pin = await pinDialog(t, 'new');
    if (!pin) return;
    setProg({ d: 0, t: 1, label: t.settings.encrypting });
    try {
      await repo.enableEncryption(pin.next, (d, tt) => setProg({ d, t: tt, label: t.settings.encrypting }));
      await updateSettings({ lock: { ...s.lock, enabled: true } });
      setEnc(true);
      toast(t.settings.pinEnabled, 'ok');
    } catch (e) {
      console.error(e);
      toast(t.common.error, 'error');
    } finally {
      setProg(null);
    }
  };
  const change = async () => {
    const pin = await pinDialog(t, 'change');
    if (!pin) return;
    try {
      await repo.changePin(pin.current!, pin.next);
      if (bio.stored) await DiarioNative.vaultClear().catch(() => {});
      toast(t.settings.pinChanged, 'ok');
    } catch (e) {
      toast(e instanceof WrongPinError ? t.lock.wrong : t.common.error, 'error');
    }
  };
  const disable = async () => {
    const pin = await pinDialog(t, 'current');
    if (!pin) return;
    setProg({ d: 0, t: 1, label: t.settings.decrypting });
    try {
      await repo.disableEncryption(pin.current!, (d, tt) =>
        setProg({ d, t: tt, label: t.settings.decrypting }),
      );
      await updateSettings({ lock: { ...s.lock, enabled: false, biometric: false } });
      if (isNative()) await DiarioNative.vaultClear().catch(() => {});
      setEnc(false);
      toast(t.settings.pinDisabled, 'ok');
    } catch (e) {
      toast(e instanceof WrongPinError ? t.lock.wrong : t.common.error, 'error');
    } finally {
      setProg(null);
    }
  };
  const toggleBio = async (on: boolean) => {
    if (!on) {
      await DiarioNative.vaultClear().catch(() => {});
      await updateSettings({ lock: { ...s.lock, biometric: false } });
      setBio({ ...bio, stored: false });
      return;
    }
    const pin = await pinDialog(t, 'current');
    if (!pin) return;
    try {
      const raw = await repo.rawKeyForBiometric(pin.current!);
      await DiarioNative.vaultStore({
        key: b64.enc(raw),
        title: t.lock.biometricReason,
        cancel: t.common.cancel,
      });
      raw.fill(0);
      await updateSettings({ lock: { ...s.lock, biometric: true } });
      setBio({ ...bio, stored: true });
    } catch (e) {
      toast(e instanceof WrongPinError ? t.lock.wrong : t.settings.biometricUnavailable, 'error');
    }
  };

  return (
    <section class="card stack" aria-labelledby="s-sec" data-testid="security-section">
      <h3 id="s-sec" class="section-title">
        {t.settings.security}
      </h3>
      <p class="hint">{t.settings.lockHint}</p>
      {!enc ? (
        <button
          type="button"
          class="btn btn-primary"
          disabled={!!prog}
          onClick={() => void enable()}
          data-testid="pin-set"
        >
          <Icon name="lock" size={18} />
          {t.settings.pinSet}
        </button>
      ) : (
        <>
          <p>{t.settings.pinEnabled}</p>
          <div class="row wrap">
            <button type="button" class="btn" disabled={!!prog} onClick={() => void change()}>
              {t.settings.pinChange}
            </button>
            <button type="button" class="btn btn-danger" disabled={!!prog} onClick={() => void disable()}>
              {t.settings.pinRemove}
            </button>
          </div>
          <label class="field">
            <span>{t.settings.autoLock}</span>
            <select
              class="input"
              value={s.lock.autoLockMinutes}
              onChange={(e) =>
                void updateSettings({
                  lock: { ...s.lock, autoLockMinutes: Number((e.target as HTMLSelectElement).value) },
                })
              }
            >
              {[0, 1, 5, 15, 60].map((m) => (
                <option key={m} value={m}>
                  {t.settings.minutes(m)}
                </option>
              ))}
            </select>
          </label>
          {isNative() && (
            <label class="check">
              <input
                type="checkbox"
                checked={s.lock.biometric && bio.stored}
                disabled={!bio.available}
                onChange={(e) => void toggleBio((e.target as HTMLInputElement).checked)}
              />
              <span>
                <Icon name="fingerprint" size={18} /> {t.settings.biometric}
                {!bio.available && <span class="hint"> · {t.settings.biometricUnavailable}</span>}
              </span>
            </label>
          )}
        </>
      )}
      {prog && <Progress done={prog.d} total={prog.t} label={prog.label(prog.d, prog.t)} />}
      {isNative() && (
        <label class="check">
          <input
            type="checkbox"
            checked={s.secureScreen}
            onChange={(e) => {
              const v = (e.target as HTMLInputElement).checked;
              void updateSettings({ secureScreen: v });
              void DiarioNative.setSecure({ enabled: v }).catch(() => {});
            }}
          />
          <span>{t.settings.secureScreen}</span>
        </label>
      )}
    </section>
  );
}

/** Finestra per il PIN: nuovo (con conferma e avviso), cambio (attuale + nuovo) o solo attuale. */
function pinDialog(
  t: T,
  mode: 'new' | 'change' | 'current',
): Promise<{ current?: string; next: string } | null> {
  return openDialog(
    mode === 'new' ? t.settings.pinSet : mode === 'change' ? t.settings.pinChange : t.settings.pinCurrent,
    (close) => <PinForm t={t} mode={mode} close={close} />,
  );
}

function PinForm({
  t,
  mode,
  close,
}: {
  t: T;
  mode: 'new' | 'change' | 'current';
  close: (v: { current?: string; next: string } | null) => void;
}) {
  const [cur, setCur] = useState('');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState('');
  const strength = a ? pinStrength(a) : null;
  const submit = (e: Event) => {
    e.preventDefault();
    if (mode === 'current') return cur ? close({ current: cur, next: cur }) : setErr(t.settings.pinTooShort);
    if (mode === 'change' && !cur) return setErr(t.settings.pinTooShort);
    if (a.length < 4) return setErr(t.settings.pinTooShort);
    if (a !== b) return setErr(t.settings.pinMismatch);
    if (mode === 'new' && !ok) return;
    close({ current: cur || undefined, next: a });
  };
  return (
    <form class="stack" onSubmit={submit}>
      <h2>
        {mode === 'new'
          ? t.settings.pinSet
          : mode === 'change'
            ? t.settings.pinChange
            : t.settings.pinCurrent}
      </h2>
      {mode !== 'new' && (
        <label class="field">
          <span>{t.settings.pinCurrent}</span>
          <input
            class="input"
            type="password"
            autocomplete="current-password"
            data-autofocus
            value={cur}
            onInput={(e) => setCur((e.target as HTMLInputElement).value)}
            data-testid="pin-current"
          />
        </label>
      )}
      {mode !== 'current' && (
        <>
          <label class="field">
            <span>{t.settings.pinNew}</span>
            <input
              class="input"
              type="password"
              autocomplete="new-password"
              data-autofocus={mode === 'new' ? true : undefined}
              value={a}
              onInput={(e) => setA((e.target as HTMLInputElement).value)}
              aria-describedby="pin-strength"
              data-testid="pin-new"
            />
          </label>
          <p id="pin-strength" class={'hint strength-' + (strength ?? 'none')} aria-live="polite">
            {strength === 'weak'
              ? t.settings.pinWeak
              : strength === 'fair'
                ? t.settings.pinFair
                : strength === 'strong'
                  ? t.settings.pinStrong
                  : ' '}
          </p>
          <label class="field">
            <span>{t.settings.pinRepeat}</span>
            <input
              class="input"
              type="password"
              autocomplete="new-password"
              value={b}
              onInput={(e) => setB((e.target as HTMLInputElement).value)}
              data-testid="pin-repeat"
            />
          </label>
        </>
      )}
      {mode === 'new' && (
        <>
          <p class="banner warn">{t.settings.lockWarning}</p>
          <label class="check">
            <input
              type="checkbox"
              checked={ok}
              onChange={(e) => setOk((e.target as HTMLInputElement).checked)}
              data-testid="pin-understand"
            />
            <span>{t.settings.pinUnderstand}</span>
          </label>
        </>
      )}
      {err && (
        <p class="error" role="alert">
          {err}
        </p>
      )}
      <div class="row">
        <button type="button" class="btn btn-ghost grow" onClick={() => close(null)}>
          {t.common.cancel}
        </button>
        <button
          type="submit"
          class="btn btn-primary grow"
          disabled={mode === 'new' && !ok}
          data-testid="pin-ok"
        >
          {t.common.confirm}
        </button>
      </div>
    </form>
  );
}

/* ---------------- Guida Xiaomi (F) ---------------- */

export function XiaomiGuide() {
  const t = useT();
  const native = isNative();
  // Se la schermata MIUI/HyperOS non esiste, il plugin apre da sé la scheda dell'app.
  const open = (target: 'autostart' | 'battery' | 'notifications') =>
    void DiarioNative.openSettings({ target }).catch(() => {});

  return (
    <div class="stack">
      <p>{t.xiaomi.intro}</p>
      <ol class="steps">
        {t.xiaomi.steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {native ? (
        <div class="stack">
          <button type="button" class="btn" onClick={() => open('autostart')}>
            {t.xiaomi.openAutostart}
          </button>
          <button type="button" class="btn" onClick={() => open('battery')}>
            {t.xiaomi.openBattery}
          </button>
          <button type="button" class="btn" onClick={() => open('notifications')}>
            {t.xiaomi.openNotifications}
          </button>
        </div>
      ) : (
        <p class="hint">{t.xiaomi.notAndroid}</p>
      )}
      <p class="hint">{t.xiaomi.note}</p>
    </div>
  );
}

/* ---------------- Novità ---------------- */

export function Changelog() {
  const t = useT();
  return (
    <div class="stack">
      {t.changelog.entries.map((e) => (
        <section key={e.version} class="card">
          <h3>{e.version}</h3>
          <ul>
            {e.items.map((it, i) => (
              <li key={i}>{it}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
