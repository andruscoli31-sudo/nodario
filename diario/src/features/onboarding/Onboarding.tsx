import { useState } from 'preact/hooks';
import { useT } from '../../i18n';
import { updateSettings, settings } from '../../app/store';
import type { ImportCheck } from '../../app/services';
import { Icon } from '../../ui/icons';
import { CountsTable, ImportSection } from '../data/Data';
import './onboarding.css';

/** Primo avvio: benvenuto, poi i dati del vecchio Diario, che resta installato e non viene toccato. */
export function Onboarding() {
  const t = useT();
  const [step, setStep] = useState(0);
  const [check, setCheck] = useState<ImportCheck | null>(null);
  const finish = () => void updateSettings({ onboardingDone: true, lastSeenVersion: settings.peek().lastSeenVersion });
  return (
    <div class="onboarding" role="dialog" aria-modal="true" aria-labelledby="ob-h">
      <div class="ob-card stack">
        {step === 0 ? (
          <>
            <div class="ob-leaf" aria-hidden="true">
              <span />
              <b>{new Date().getDate()}</b>
            </div>
            <h1 id="ob-h">{t.onboarding.welcome}</h1>
            <p>{t.onboarding.intro}</p>
            <button type="button" class="btn btn-primary btn-block" onClick={() => setStep(1)} data-testid="ob-start">
              {t.onboarding.start}
            </button>
          </>
        ) : check ? (
          <>
            <h1 id="ob-h">{t.onboarding.doneTitle}</h1>
            <p role="status" class={check.ok ? '' : 'error-text'}>
              {check.ok ? t.onboarding.doneOk : t.onboarding.doneBad}
            </p>
            <CountsTable before={check.before} after={check.after} />
            <p class="notice">
              <Icon name="alert" size={20} />
              <span>{t.onboarding.keepOld}</span>
            </p>
            <button type="button" class="btn btn-primary btn-block" onClick={finish} data-testid="ob-open">
              {t.onboarding.open}
            </button>
          </>
        ) : (
          <>
            <h1 id="ob-h">{t.onboarding.oldTitle}</h1>
            <p>{t.onboarding.oldBody}</p>
            <ol class="ob-steps">
              {t.onboarding.oldSteps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <ImportSection guided onDone={setCheck} />
            <button type="button" class="btn btn-block" onClick={finish} data-testid="ob-skip">
              {t.onboarding.skip}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
