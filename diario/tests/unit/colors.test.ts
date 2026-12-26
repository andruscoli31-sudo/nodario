import { describe, expect, it } from 'vitest';
import {
  FAMILIES,
  PALETTE,
  PATTERNS,
  contrastRatio,
  isColorToken,
  parseHex,
  patternSVG,
  resolveColor,
  resolveStyle,
  sanitizeStyle,
} from '../../src/model/colors';
import { parseICS, icsToEvents, toICS } from '../../src/model/ics';
import type { CalEvent } from '../../src/model/types';

describe('tavolozza degli impegni (punto 1)', () => {
  it('almeno 48 tinte, distinte, organizzate per famiglia', () => {
    expect(PALETTE.length).toBeGreaterThanOrEqual(48);
    expect(new Set(PALETTE.map((s) => s.hex)).size).toBe(PALETTE.length);
    for (const f of FAMILIES) expect(PALETTE.filter((s) => s.family === f.id)).toHaveLength(4);
  });

  it('i token si risolvono sempre allo stesso colore', () => {
    for (const s of PALETTE) expect(resolveColor(s.token)).toBe(s.hex);
    expect(resolveColor('#2a9d8f')).toBe('#2A9D8F');
    expect(resolveColor('sconosciuto')).toBe('#8A8478');
    expect(resolveColor(undefined, '#123456')).toBe('#123456');
  });

  it('esadecimale personalizzato', () => {
    expect(parseHex('#abc')).toBe('#AABBCC');
    expect(parseHex('2a9d8f')).toBe('#2A9D8F');
    expect(parseHex('#12345')).toBeNull();
    expect(parseHex('rosso')).toBeNull();
    expect(isColorToken('verde-3')).toBe(true);
    expect(isColorToken('#2A9D8F')).toBe(true);
    expect(isColorToken('verde-9')).toBe(false);
  });

  it('il testo ha sempre contrasto AA, con o senza pattern', () => {
    const hexes = [...PALETTE.map((s) => s.token), '#FFFFFF', '#000000', '#808080', '#FFFF00'];
    for (const color of hexes) {
      const solid = resolveStyle({ color });
      expect(solid.minContrast).toBeGreaterThanOrEqual(4.5);
      for (const pattern of PATTERNS) {
        for (const color2 of [undefined, '#FFFFFF', '#000000', 'rosso-1', 'blu-4']) {
          const r = resolveStyle({ color, pattern, ...(color2 ? { color2 } : {}) });
          expect(r.minContrast, `${color} ${pattern} ${color2}`).toBeGreaterThanOrEqual(4.5);
          // con la targhetta il testo sta sul colore base
          if (r.backing) expect(contrastRatio(r.text, r.bg)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("il pattern è un'aggiunta: senza pattern il colore è pieno", () => {
    const r = resolveStyle({ color: 'verde-3' });
    expect(r.pattern).toBeNull();
    expect(r.second).toBeNull();
  });

  it('ogni pattern produce una tessera SVG piccola e valida', () => {
    for (const p of PATTERNS) {
      const svg = patternSVG(p, '#123456');
      expect(svg).toMatch(/^<svg [^>]*width="(\d+)"/);
      expect(Number(/width="(\d+)"/.exec(svg)![1])).toBeLessThanOrEqual(40);
    }
  });

  it('importazione: stili non validi vengono scartati', () => {
    expect(sanitizeStyle({ color: 'verde-2', pattern: 'cow' })).toEqual({ color: 'verde-2', pattern: 'cow' });
    expect(sanitizeStyle({ color: 'verde-2', pattern: 'fiamme' })).toEqual({ color: 'verde-2' });
    expect(sanitizeStyle({ color: 'javascript:alert(1)' })).toBeUndefined();
    expect(sanitizeStyle(null)).toBeUndefined();
  });

  it('ICS: colore e pattern vanno e tornano', () => {
    const e: CalEvent = {
      id: 'a',
      title: 'Yoga',
      note: '',
      start: '2027-01-04T18:00',
      end: '2027-01-04T19:00',
      categoryId: null,
      reminders: [],
      style: { color: 'viola-2', pattern: 'dots', color2: '#FFFFFF' },
      createdAt: 0,
      updatedAt: 0,
    };
    const back = icsToEvents(
      parseICS(toICS([e], new Map())),
      () => null,
      () => 'b',
    );
    expect(back[0]!.style).toEqual(e.style);
  });
});
