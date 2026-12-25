import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../../../app/capacitor.config';
import { PROSE, SEARCH_TEXT, isComposing } from '../../src/ui/textinput';

/** Regressione BUGS.md B-01: correzione automatica e dettatura di Gboard. */
describe('tastiera (Gboard)', () => {
  it('Capacitor usa la connessione della tastiera di Chrome (captureInput spento)', () => {
    expect(config.android?.captureInput).not.toBe(true);
  });

  it('la finestra Android si ridimensiona con la tastiera', () => {
    const manifest = readFileSync('../app/android/app/src/main/AndroidManifest.xml', 'utf8');
    expect(manifest).toMatch(/DiarioActivity"[^>]*android:windowSoftInputMode="adjustResize"/);
  });

  it('i campi di testo libero hanno suggerimenti e correzione attivi', () => {
    for (const p of [PROSE, SEARCH_TEXT]) {
      expect(p.autocomplete).toBe('on');
      expect(p.autocorrect).toBe('on');
      expect(p.spellcheck).toBe(true);
    }
  });

  it('nessun campo di testo libero disattiva i suggerimenti', () => {
    const files = [
      'src/features/writing/Editor.tsx',
      'src/features/schedule/Schedule.tsx',
      'src/features/calendar/Calendar.tsx',
      'src/features/events/EventForm.tsx',
    ];
    for (const f of files) expect(readFileSync(f, 'utf8')).not.toMatch(/autocomplete="off"/);
  });

  it('i tasti durante la composizione vengono riconosciuti', () => {
    expect(isComposing({ isComposing: true, keyCode: 13 } as KeyboardEvent)).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 229 } as KeyboardEvent)).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 13 } as KeyboardEvent)).toBe(false);
  });
});
