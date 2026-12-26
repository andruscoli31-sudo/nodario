import { useEffect, useState } from 'preact/hooks';
import { useT } from '../../i18n';
import { afterUnlock } from '../../app/lock';
import { repo, settings } from '../../app/store';
import { DiarioNative, isNative } from '../../platform/native';
import { b64, WrongPinError } from '../../storage/crypto';
import { Icon } from '../../ui/icons';
import './lock.css';

/** Schermata di sblocco. Dopo 5 errori, attesa crescente (30 s, 60 s, …). */
export function LockScreen() {
  const t = useT();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [fails, setFails] = useState(0);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const bio = isNative() && settings.value.lock.biometric;

  useEffect(() => {
    if (!waitUntil) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [waitUntil]);

  const tryBio = async () => {
    try {
      const r = await DiarioNative.vaultLoad({ title: t.lock.biometricReason, cancel: t.common.cancel });
      const raw = b64.dec(r.key);
      await repo.unlockWithRawKey(raw);
      raw.fill(0);
      await afterUnlock();
    } catch {
      /* annullato o non disponibile: resta il PIN */
    }
  };
  useEffect(() => {
    if (bio) void tryBio();
  }, []);

  const wait = waitUntil > now ? Math.ceil((waitUntil - now) / 1000) : 0;
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!pin || wait) return;
    setBusy(true);
    setErr('');
    try {
      await repo.unlock(pin);
      setPin('');
      await afterUnlock();
    } catch (x) {
      const f = fails + 1;
      setFails(f);
      setErr(x instanceof WrongPinError ? t.lock.wrong : t.common.error);
      if (f >= 5) setWaitUntil(Date.now() + 30_000 * 2 ** Math.min(5, f - 5));
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main class="lock-screen" aria-labelledby="lock-h">
      <form class="lock-card stack" onSubmit={(e) => void submit(e)}>
        <Icon name="lock" size={36} />
        <h1 id="lock-h">{t.lock.title}</h1>
        <label class="field">
          <span>{t.lock.enterPin}</span>
          <input
            class="input lock-input"
            type="password"
            autocomplete="current-password"
            autoFocus
            value={pin}
            disabled={!!wait}
            aria-invalid={!!err}
            aria-describedby="lock-err"
            onInput={(e) => setPin((e.target as HTMLInputElement).value)}
            data-testid="lock-pin"
          />
        </label>
        <p id="lock-err" class="error" role="alert">
          {wait ? t.lock.wait(wait) : err}
        </p>
        <button
          type="submit"
          class="btn btn-primary btn-block"
          disabled={busy || !pin || !!wait}
          data-testid="lock-unlock"
        >
          {t.lock.unlock}
        </button>
        {bio && (
          <button type="button" class="btn btn-block" onClick={() => void tryBio()}>
            <Icon name="fingerprint" size={20} />
            {t.lock.biometric}
          </button>
        )}
      </form>
    </main>
  );
}
