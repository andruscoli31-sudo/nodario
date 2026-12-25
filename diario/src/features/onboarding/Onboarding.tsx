import { useState } from 'preact/hooks';
import { useT } from '../../i18n';
import { openLayer } from '../../app/nav';
import { updateSettings } from '../../app/store';
import { detectLocalV4 } from '../../app/services';
import { Icon } from '../../ui/icons';
import { MigrationSection } from '../data/Data';
import './onboarding.css';

/** Primo avvio: benvenuto e, se serve, migrazione dalla v4 (B1). Nessun dato toccato senza un tocco esplicito. */
export function Onboarding() {
  const t = useT();
  const [step, setStep] = useState(0);
  const [hasV4] = useState(() => !!detectLocalV4());
  const finish = () => void updateSettings({ onboardingDone: true });
  return (
    <div class="onboarding" role="dialog" aria-modal="true" aria-labelledby="ob-h">
      <div class="ob-card stack">
        {step === 0 ? (
          <>
            <div class="ob-mark" aria-hidden="true">
              <Icon name="book" size={40} />
            </div>
            <h1 id="ob-h">{t.onboarding.welcome}</h1>
            <p>{t.onboarding.intro}</p>
            <button
              type="button"
              class="btn btn-primary btn-block"
              onClick={() => setStep(1)}
              data-testid="ob-start"
            >
              {t.onboarding.start}
            </button>
          </>
        ) : (
          <>
            <h1 id="ob-h">{t.onboarding.migrateTitle}</h1>
            <p>{t.onboarding.migrateBody}</p>
            {hasV4 && <MigrationSection />}
            <button
              type="button"
              class="btn btn-block"
              onClick={() => {
                finish();
                openLayer({ type: 'tool', name: 'data' });
              }}
            >
              <Icon name="upload" size={18} />
              {t.onboarding.migrateImport}
            </button>
            <button type="button" class="btn btn-primary btn-block" onClick={finish} data-testid="ob-skip">
              {hasV4 ? t.common.continue : t.onboarding.migrateSkip}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
