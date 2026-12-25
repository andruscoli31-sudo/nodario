import { SCHEMA_VERSION, type Snapshot } from '../../model/types';
import { withDefaults } from '../../model/settings';

/**
 * Migrazioni dello schema v5+ (B3). Ogni passo converte un'istantanea dalla versione N alla N+1.
 * Per aggiungere lo schema 6: scrivere `5: (s) => ({...s, schema: 6, ...})`, alzare SCHEMA_VERSION
 * in model/types.ts, aggiungere una fixture in tests/fixtures/ e un test in tests/unit/migrations.test.ts.
 * La v4 (localStorage) ha un convertitore dedicato: ./v4.ts.
 */
export const SNAPSHOT_MIGRATIONS: Record<number, (s: Snapshot) => Snapshot> = {
  // 5 → 6: (futuro)
};

export class SchemaError extends Error {}

export function upgradeSnapshot(input: Snapshot): Snapshot {
  let s = { ...input };
  if (typeof s.schema !== 'number') throw new SchemaError('Versione dello schema mancante');
  if (s.schema > SCHEMA_VERSION)
    throw new SchemaError(`Il file viene da una versione più recente (schema ${s.schema}). Aggiorna l’app.`);
  while (s.schema < SCHEMA_VERSION) {
    const step = SNAPSHOT_MIGRATIONS[s.schema];
    if (!step) throw new SchemaError(`Nessuna migrazione dallo schema ${s.schema}`);
    s = step(s);
  }
  for (const k of [
    'days',
    'notes',
    'events',
    'photos',
    'categories',
    'places',
    'countdowns',
    'counters',
    'calendars',
  ] as const)
    if (!Array.isArray(s[k])) s[k] = [];
  if (s.settings) s.settings = withDefaults(s.settings);
  return s;
}
