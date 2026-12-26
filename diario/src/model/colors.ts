/**
 * Colori e pattern degli impegni (seconda mandata, punto 1; D33).
 *
 * Un colore si salva come **token**, non come valore: `"verde-3"` per una tinta della tavolozza,
 * `"#2A9D8F"` per un colore scelto a mano. Programma, Calendario, Oggi e widget risolvono lo
 * stesso token con `resolveColor`, quindi la scelta resta coerente ovunque. Se in futuro la
 * tavolozza cambia di tono, gli impegni seguono senza migrazioni.
 */

export type ColorToken = string;
export type PatternId = 'stripes' | 'cow' | 'dots' | 'checks' | 'waves' | 'diagonal';

export const PATTERNS: PatternId[] = ['stripes', 'cow', 'dots', 'checks', 'waves', 'diagonal'];

/** Aspetto di un impegno. Senza `pattern` è un colore pieno. */
export interface EventStyle {
  color: ColorToken;
  pattern?: PatternId;
  /** Secondo colore del pattern; se manca si usa una variante più chiara o più scura del primo. */
  color2?: ColorToken;
}

/** Famiglie della tavolozza, ordinate per tonalità (12 famiglie × 4 passi = 48 tinte). */
export const FAMILIES = [
  { id: 'rosso', h: 4, s: 72 },
  { id: 'arancio', h: 24, s: 80 },
  { id: 'ambra', h: 40, s: 85 },
  { id: 'giallo', h: 52, s: 80 },
  { id: 'lime', h: 80, s: 55 },
  { id: 'verde', h: 135, s: 45 },
  { id: 'acqua', h: 168, s: 55 },
  { id: 'ciano', h: 190, s: 65 },
  { id: 'azzurro', h: 210, s: 70 },
  { id: 'blu', h: 228, s: 55 },
  { id: 'viola', h: 268, s: 45 },
  { id: 'rosa', h: 330, s: 60 },
] as const;

/** Luminosità dei quattro passi: chiaro, medio chiaro, medio scuro, scuro. */
const STEPS = [80, 64, 48, 32];

export type FamilyId = (typeof FAMILIES)[number]['id'];

export interface Swatch {
  token: ColorToken;
  family: FamilyId;
  step: number;
  hex: string;
}

export const PALETTE: Swatch[] = FAMILIES.flatMap((f) =>
  STEPS.map((l, i) => ({
    token: `${f.id}-${i + 1}`,
    family: f.id,
    step: i + 1,
    // un po' meno saturazione nei passi chiari, per non abbagliare
    hex: hslToHex(f.h, i === 0 ? f.s * 0.85 : f.s, l),
  })),
);

const byToken = new Map(PALETTE.map((s) => [s.token, s.hex]));

export const HEX_RE = /^#[0-9a-f]{6}$/i;

export function isColorToken(t: unknown): t is ColorToken {
  return typeof t === 'string' && (byToken.has(t) || HEX_RE.test(t));
}

/** Normalizza un esadecimale scritto a mano (#abc, abc, #AABBCC) oppure restituisce null. */
export function parseHex(input: string): string | null {
  let s = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = [...s].map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(s) ? '#' + s.toUpperCase() : null;
}

/** Valore esadecimale di un token (tavolozza o esadecimale). Token sconosciuto: grigio neutro. */
export function resolveColor(token: ColorToken | null | undefined, fallback = '#8A8478'): string {
  if (!token) return fallback;
  return byToken.get(token) ?? (HEX_RE.test(token) ? token.toUpperCase() : fallback);
}

/* ---------------- Contrasto ---------------- */

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

export function mixHex(a: string, b: string, p: number): string {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16);
  const ch = [16, 8, 0].map((sh) => Math.round(((pa >> sh) & 255) * p + ((pb >> sh) & 255) * (1 - p)));
  return (
    '#' +
    ch
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

const WHITE = '#FFFFFF';
// Nero puro: con il bianco garantisce almeno 4,58:1 su qualunque sfondo (con #1B1A17 no).
const INK = '#000000';

/** Il testo più leggibile su uno sfondo: bianco o inchiostro scuro. */
export function textOn(bg: string): string {
  return contrastRatio(WHITE, bg) >= contrastRatio(INK, bg) ? WHITE : INK;
}

/** Quanto è visibile il secondo colore del pattern sopra il primo. */
export const PATTERN_ALPHA = 0.55;

/** Secondo colore predefinito: una variante del primo, più chiara se è scuro e viceversa. */
export function defaultSecond(base: string): string {
  return luminance(base) > 0.3 ? mixHex(base, '#000000', 0.62) : mixHex(base, '#FFFFFF', 0.55);
}

export interface ResolvedStyle {
  bg: string;
  second: string | null;
  pattern: PatternId | null;
  text: string;
  /**
   * Vero se il testo, da solo, non raggiungerebbe 4,5:1 su ogni punto del pattern: allora
   * il titolo riceve un fondo pieno del colore base (la «targhetta»), che garantisce il contrasto.
   */
  backing: boolean;
  /** Contrasto minimo del testo sullo sfondo effettivo (con targhetta se serve). */
  minContrast: number;
}

export function resolveStyle(style: EventStyle): ResolvedStyle {
  const bg = resolveColor(style.color);
  const text = textOn(bg);
  if (!style.pattern) {
    return { bg, second: null, pattern: null, text, backing: false, minContrast: contrastRatio(text, bg) };
  }
  const second = style.color2 ? resolveColor(style.color2) : defaultSecond(bg);
  const blended = mixHex(second, bg, PATTERN_ALPHA);
  const worst = Math.min(contrastRatio(text, bg), contrastRatio(text, blended));
  const backing = worst < 4.5;
  return {
    bg,
    second,
    pattern: style.pattern,
    text,
    backing,
    minContrast: backing ? contrastRatio(text, bg) : worst,
  };
}

/* ---------------- Pattern (SVG in data URI, ripetuti) ---------------- */

/** Tessera SVG del pattern: piccola (10–40 px) perché resti leggibile anche nei blocchi brevi. */
export function patternSVG(id: PatternId, color: string, alpha = PATTERN_ALPHA): string {
  const f = `fill="${color}" fill-opacity="${alpha}"`;
  const st = `stroke="${color}" stroke-opacity="${alpha}" fill="none"`;
  const body: Record<PatternId, [number, string]> = {
    stripes: [12, `<rect width="12" height="5" ${f}/>`],
    cow: [
      40,
      `<path ${f} d="M2 3c5-4 14-2 15 4s-3 11-9 10-6-4-8-6-2-6 2-8zM24 18c4-3 13-1 14 5s-4 10-9 9-5-3-7-6 0-6 2-8zM6 27c3-1 7 0 7 4s-3 6-6 5-4-2-4-5 1-3 3-4zM30 2c3-1 7 1 6 4s-4 4-6 2-3-5 0-6z"/>`,
    ],
    dots: [12, `<circle cx="3" cy="3" r="2" ${f}/><circle cx="9" cy="9" r="2" ${f}/>`],
    checks: [12, `<rect width="6" height="6" ${f}/><rect x="6" y="6" width="6" height="6" ${f}/>`],
    waves: [16, `<path ${st} stroke-width="2.2" d="M0 6q4-4 8 0t8 0M0 14q4-4 8 0t8 0"/>`],
    diagonal: [10, `<path ${st} stroke-width="2.4" d="M-2 12L12 -2M3 17L17 3M-7 7L7 -7"/>`],
  };
  const [size, inner] = body[id];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${inner}</svg>`;
}

/** Proprietà CSS di sfondo per un impegno con stile. */
export function styleCSS(style: EventStyle): {
  background: string;
  color: string;
  '--ev-text': string;
  '--ev-bg': string;
} {
  const r = resolveStyle(style);
  const layers = r.pattern
    ? `url("data:image/svg+xml,${encodeURIComponent(patternSVG(r.pattern, r.second!))}") repeat, ${r.bg}`
    : r.bg;
  return { background: layers, color: r.text, '--ev-text': r.text, '--ev-bg': r.bg };
}

/* ---------------- Utilità ---------------- */

function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return (
    '#' +
    [f(0), f(8), f(4)]
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase()
  );
}

/** Valida e ripulisce uno stile letto da un file (importazione). */
export function sanitizeStyle(x: unknown): EventStyle | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const o = x as Record<string, unknown>;
  if (!isColorToken(o.color)) return undefined;
  const st: EventStyle = { color: o.color };
  if (typeof o.pattern === 'string' && (PATTERNS as string[]).includes(o.pattern))
    st.pattern = o.pattern as PatternId;
  if (isColorToken(o.color2)) st.color2 = o.color2;
  return st;
}
