/**
 * Token di design «Carta e inchiostro» — unica fonte dei colori (DESIGN-SYSTEM.md).
 * Le variabili CSS vengono generate da qui (applyTokens) e il test tests/unit/contrast.test.ts
 * verifica il contrasto WCAG AA su questi stessi valori.
 */

export interface Palette {
  paper: string; // carta: sfondo
  surface: string; // superficie: fogli, schede, editor
  ink: string; // inchiostro: testo principale
  inkSoft: string; // inchiostro-tenue: testo secondario
  line: string; // linea: divisori
  accent: string; // accento: azione principale, data, selezione
  onAccent: string; // testo sopra l'accento
  blue: string; // blu-inchiostro: link, impegni, informazioni
  danger: string;
  shadow: string;
}

export const LIGHT: Palette = {
  paper: '#F7F2E9',
  surface: '#FFFDF8',
  ink: '#23212B',
  inkSoft: '#6E6A60',
  line: '#E4DCCB',
  // Specifica: #C8553D (3,9:1 sulla carta, sotto AA). Scurito per AA sul testo piccolo: vedi DECISIONS D18.
  accent: '#B04832',
  onAccent: '#FFFFFF',
  blue: '#3D5A80',
  danger: '#A63A2B',
  shadow: '35, 33, 43',
};

export const DARK: Palette = {
  paper: '#1B1A17',
  surface: '#252420',
  ink: '#EDE7DC',
  inkSoft: '#A8A196',
  line: '#3A372F',
  accent: '#E07A5F',
  onAccent: '#1B1A17',
  blue: '#8AA4C8',
  danger: '#F08A78',
  shadow: '0, 0, 0',
};

/**
 * Umore (1 = pessimo … 5 = ottimo): nero, rosso, grigio neutro, verde chiaro, verde (D32).
 * Un colore per tema: nel tema scuro il nero ha un anello chiaro (`--mood-1-ring`) per restare
 * visibile. Il colore non è mai l'unico segnale: ogni livello ha un simbolo e un'etichetta.
 * I numeri dell'umore salvati non cambiano: cambia solo il colore associato.
 */
export const MOOD_LIGHT = ['#1F1D24', '#C0392B', '#8A8478', '#5E9B3A', '#1D7A3E'] as const;
export const MOOD_DARK = ['#0B0A0D', '#E5584A', '#A39C90', '#A6D57C', '#45B86A'] as const;
/** Colori del tema chiaro: per le immagini esportate (sfondo chiaro). */
export const MOOD_COLORS = MOOD_LIGHT;
/** Simboli dei livelli, leggibili senza colore. */
export const MOOD_SYMBOLS = ['−−', '−', '=', '+', '++'] as const;

export const moodPalette = (p: Palette): readonly string[] => (p === DARK ? MOOD_DARK : MOOD_LIGHT);

/** Bordo che rende visibile il pallino quando il colore si confonde con la superficie (< 3:1). */
export function moodRing(p: Palette, level: number): string {
  const c = moodPalette(p)[level - 1]!;
  return contrast(c, p.surface) < 3 ? p.inkSoft : c;
}

/** Testo sopra il colore pieno dell'umore: il più leggibile tra bianco e inchiostro scuro. */
export const moodOn = (p: Palette, level: number) => onColor(moodPalette(p)[level - 1]!);

/** Colore del testo con il contrasto maggiore su uno sfondo qualsiasi. */
export function onColor(bg: string): string {
  return contrast('#FFFFFF', bg) >= contrast('#1B1A17', bg) ? '#FFFFFF' : '#1B1A17';
}

/** Colori proposti per le categorie (devono restare distinguibili in entrambi i temi). */
export const CATEGORY_COLORS = [
  '#B04832',
  '#D98A2B',
  '#B59A1E',
  '#5E8C4A',
  '#2F8F7A',
  '#3D5A80',
  '#6A5FB0',
  '#A0508E',
  '#7A6B5D',
  '#4F6D7A',
] as const;

export const FONT_SERIF = "'Fraunces Variable', 'Fraunces', Georgia, 'Times New Roman', serif";
export const FONT_SANS =
  "'Inter Variable', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** Mescola due colori esadecimali (p = quota del primo). */
export function mix(a: string, b: string, p: number): string {
  const pa = hex(a),
    pb = hex(b);
  const c = pa.map((v, i) => Math.round(v * p + pb[i]! * (1 - p)));
  return (
    '#' +
    c
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}
function hex(h: string) {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}

/** Tinta dell'umore per lo sfondo delle celle del calendario (testo in inchiostro sopra). */
export const moodTint = (p: Palette, level: number) => mix(moodPalette(p)[level - 1]!, p.surface, 0.42);

function vars(p: Palette): string {
  const v: Record<string, string> = {
    '--paper': p.paper,
    '--surface': p.surface,
    '--ink': p.ink,
    '--ink-soft': p.inkSoft,
    '--line': p.line,
    '--accent': p.accent,
    '--on-accent': p.onAccent,
    '--accent-soft': mix(p.accent, p.surface, 0.1),
    '--blue': p.blue,
    '--blue-soft': mix(p.blue, p.surface, 0.1),
    '--danger': p.danger,
    '--shadow-rgb': p.shadow,
  };
  moodPalette(p).forEach((c, i) => {
    v[`--mood-${i + 1}`] = c;
    v[`--mood-${i + 1}-tint`] = moodTint(p, i + 1);
    v[`--mood-${i + 1}-ring`] = moodRing(p, i + 1);
    v[`--mood-${i + 1}-on`] = moodOn(p, i + 1);
  });
  return Object.entries(v)
    .map(([k, val]) => `${k}:${val};`)
    .join('');
}

export function tokensCSS(): string {
  return `:root{${vars(LIGHT)}color-scheme:light;--font-serif:${FONT_SERIF};--font-sans:${FONT_SANS}}
:root[data-theme="dark"]{${vars(DARK)}color-scheme:dark}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${vars(DARK)}color-scheme:dark}}`;
}

export function applyTokens(dynamicAccent?: { light: string; dark: string } | null) {
  let el = document.getElementById('diario-tokens') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'diario-tokens';
    document.head.prepend(el);
  }
  let css = tokensCSS();
  if (dynamicAccent) {
    css += `:root{--accent:${dynamicAccent.light};--accent-soft:${mix(dynamicAccent.light, LIGHT.surface, 0.1)}}
:root[data-theme="dark"]{--accent:${dynamicAccent.dark};--accent-soft:${mix(dynamicAccent.dark, DARK.surface, 0.1)}}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--accent:${dynamicAccent.dark};--accent-soft:${mix(dynamicAccent.dark, DARK.surface, 0.1)}}}`;
  }
  el.textContent = css;
}

/* Contrasto WCAG */
export function luminance(h: string): number {
  return hex(h)
    .map((v) => v / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i]!, 0);
}
export function contrast(a: string, b: string): number {
  const la = luminance(a),
    lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
