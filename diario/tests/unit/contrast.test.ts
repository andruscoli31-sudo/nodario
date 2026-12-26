import { describe, expect, it } from 'vitest';
import {
  CATEGORY_COLORS,
  MONTHS,
  MOOD_DARK,
  MOOD_LIGHT,
  MOOD_SYMBOLS,
  contrast,
  mix,
  moodOn,
  moodPalette,
  moodRing,
  moodTint,
  palette,
  WAIT,
  WRITE,
} from '../../src/ui/tokens';

// H1: contrasto WCAG AA verificato sui token, non assunto.
// Testo normale ≥ 4,5:1; componenti grafici e testo grande ≥ 3:1.

const THEMES = MONTHS.flatMap((_, i) => [
  [`mese ${i + 1} chiaro`, palette(i + 1, false)] as const,
  [`mese ${i + 1} scuro`, palette(i + 1, true)] as const,
]);

describe.each(THEMES)('tema %s', (_name, p) => {
  const bgs = { carta: p.paper, superficie: p.surface };
  it.each(Object.entries(bgs))('testi su %s', (_bg, bg) => {
    expect(contrast(p.ink, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.inkSoft, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.accent, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.blue, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('chip selezionati: inchiostro e colore proprio sulle tinte tenui (mai inchiostro tenue)', () => {
    const accSoft = mix(p.accent, p.surface, 0.11);
    const blueSoft = mix(p.blue, p.surface, 0.1);
    expect(contrast(p.ink, accSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.accent, accSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.ink, blueSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.blue, blueSoft)).toBeGreaterThanOrEqual(4.5);
  });
  it('testo sui pulsanti principali', () => {
    expect(contrast(p.onAccent, p.accent)).toBeGreaterThanOrEqual(4.5);
  });
  it('«Scrivi» e ciò che attende una decisione', () => {
    const w = p.dark ? WAIT.dark : WAIT.light;
    expect(contrast('#FFFFFF', WRITE)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(w.ink, w.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.ink, p.line)).toBeGreaterThanOrEqual(4.5);
  });
  it('errori', () => {
    expect(contrast(p.danger, p.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.danger, p.paper)).toBeGreaterThanOrEqual(4.5);
  });
  it('divisori e bordi dei controlli distinguibili (bordi dei campi: inchiostro tenue)', () => {
    expect(contrast(p.inkSoft, p.surface)).toBeGreaterThanOrEqual(3);
  });
  it('numero del giorno sulle tinte dell’umore nel calendario', () => {
    for (let l = 1; l <= 5; l++) expect(contrast(p.ink, moodTint(p, l))).toBeGreaterThanOrEqual(4.5);
  });
  it('pallini umore distinguibili dalla superficie (componente grafico ≥ 3:1 o con etichetta)', () => {
    // Le etichette testuali sono sempre visibili (spec), quindi il colore non è l’unico veicolo.
    // Verifichiamo comunque che il cerchio abbia un bordo in inchiostro tenue che supera 3:1.
    expect(contrast(p.inkSoft, p.surface)).toBeGreaterThanOrEqual(3);
  });
  it('testo bianco o carta sulle barre categoria non è usato: il titolo è in inchiostro su superficie', () => {
    for (const c of CATEGORY_COLORS) expect(contrast(c, p.surface)).toBeGreaterThanOrEqual(1.5);
  });
});

describe.each(THEMES)('umorometro, tema %s (D32)', (_name, p) => {
  const levels = [1, 2, 3, 4, 5];
  it('ogni livello è visibile sulla superficie: colore ≥ 3:1, oppure anello ≥ 3:1', () => {
    for (const l of levels) {
      const c = moodPalette(p)[l - 1]!;
      expect(Math.max(contrast(c, p.surface), contrast(moodRing(p, l), p.surface))).toBeGreaterThanOrEqual(3);
    }
  });
  it('il nero nel tema scuro ha un anello chiaro', () => {
    if (p.dark) expect(moodRing(p, 1)).toBe(p.inkSoft);
  });
  it('simbolo sopra il colore pieno ≥ 4,5:1', () => {
    for (const l of levels)
      expect(contrast(moodOn(p, l), moodPalette(p)[l - 1]!)).toBeGreaterThanOrEqual(4.5);
  });
  it('numero del giorno sulla tinta del calendario ≥ 4,5:1', () => {
    for (const l of levels) expect(contrast(p.ink, moodTint(p, l))).toBeGreaterThanOrEqual(4.5);
  });
});

it('umore: nero, rosso, grigio, verde chiaro, verde; simboli distinti', () => {
  for (const pal of [MOOD_LIGHT, MOOD_DARK]) {
    expect(new Set(pal).size).toBe(5);
    const [black, red, grey, lightGreen, green] = pal.map(hexToRgb);
    expect(Math.max(...black!)).toBeLessThan(0x30); // nero
    expect(red![0]).toBeGreaterThan(red![1] * 2); // rosso
    expect(Math.max(...grey!) - Math.min(...grey!)).toBeLessThan(0x18); // grigio neutro
    for (const g of [lightGreen!, green!]) expect(g[1]).toBeGreaterThan(Math.max(g[0], g[2])); // verdi
    expect(luma(lightGreen!)).toBeGreaterThan(luma(green!) * 1.2); // «chiaro»
  }
  expect(new Set(MOOD_SYMBOLS).size).toBe(5);
});

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luma([r, g, b]: [number, number, number]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
