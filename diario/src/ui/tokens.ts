/**
 * Token di design «Almanacco» — unica fonte dei colori (docs/diario/DESIGN.md).
 * Ogni mese ha la sua tinta, come nei calendari da parete: da quella nascono sfondo, linee e testi.
 * Le variabili CSS vengono generate da qui (applyTokens) e il test tests/unit/contrast.test.ts
 * verifica il contrasto WCAG AA su tutti i dodici mesi, in chiaro e in scuro.
 */

export interface Palette {
  dark: boolean;
  paper: string; // sfondo, della stessa famiglia della tinta
  surface: string; // fogli, schede, editor
  ink: string; // testo principale
  inkSoft: string; // testo secondario
  line: string; // divisori e fondini
  accent: string; // tinta del mese: banda del foglio, numero, selezione, azione principale
  onAccent: string; // testo sopra la tinta
  blue: string; // link e informazioni
  danger: string;
  shadow: string;
}

/** Da gennaio a dicembre: ghiaccio, viola di carnevale, prato, ciliegio, bosco, albicocca, mare, grano, uva, zucca, nebbia, abete. */
export const MONTHS = [
  '#2B5C9E', '#7C3F8C', '#4A7318', '#B03A6B', '#1F7A3A', '#A65300',
  '#0B6A94', '#806200', '#8C3B4A', '#A8470F', '#5B4B8A', '#12694F',
] as const;

/** Colore riservato a «Scrivi»: resta uguale tutto l'anno. */
export const WRITE = '#BF4326';
/** Ciò che attende una decisione. */
export const WAIT = { light: { bg: '#FFE9B8', ink: '#4A3200' }, dark: { bg: '#4D3A10', ink: '#FFE3A3' } } as const;

export function palette(month: number, dark: boolean): Palette {
  const m = MONTHS[(((month - 1) % 12) + 12) % 12]!;
  if (dark) {
    const accent = mix(m, '#FFFFFF', 0.42);
    return {
      dark,
      paper: mix(m, '#121314', 0.13),
      surface: mix(m, '#1D1F21', 0.17),
      ink: mix(m, '#F4F4F2', 0.06),
      inkSoft: mix(m, '#BDC2C0', 0.12),
      line: mix(m, '#34383A', 0.3),
      accent,
      onAccent: '#121314',
      blue: '#9DBCEB',
      danger: '#FF9C8A',
      shadow: '0, 0, 0',
    };
  }
  return {
    dark,
    paper: mix(m, '#FFFFFF', 0.095),
    surface: '#FFFFFF',
    ink: mix(m, '#17191C', 0.16),
    inkSoft: mix(m, '#50555A', 0.22),
    line: mix(m, '#FFFFFF', 0.21),
    accent: m,
    onAccent: '#FFFFFF',
    blue: '#2A549C',
    danger: '#A6291B',
    shadow: hex(mix(m, '#1A1C20', 0.4)).join(', '),
  };
}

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

export const moodPalette = (p: Palette): readonly string[] => (p.dark ? MOOD_DARK : MOOD_LIGHT);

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
export const FONT_SANS = "'Overpass Variable', 'Overpass', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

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
export const moodTint = (p: Palette, level: number) => mix(moodPalette(p)[level - 1]!, p.surface, p.dark ? 0.38 : 0.42);

function vars(p: Palette): string {
  const w = p.dark ? WAIT.dark : WAIT.light;
  const v: Record<string, string> = {
    '--write': WRITE,
    '--wait': w.bg,
    '--wait-ink': w.ink,
    '--paper': p.paper,
    '--surface': p.surface,
    '--ink': p.ink,
    '--ink-soft': p.inkSoft,
    '--line': p.line,
    '--accent': p.accent,
    '--on-accent': p.onAccent,
    '--accent-soft': mix(p.accent, p.surface, 0.11),
    '--blue': p.blue,
    '--blue-soft': mix(p.blue, p.surface, 0.1),
    '--danger': p.danger,
    '--shadow-rgb': p.shadow,
  };
  // Le dodici tinte dell'almanacco, tutte insieme: ogni strumento ha la sua.
  MONTHS.forEach((_, i) => {
    const q = palette(i + 1, p.dark);
    v[`--m${i + 1}`] = q.accent;
    v[`--m${i + 1}-on`] = q.onAccent;
  });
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

export function tokensCSS(month: number, dynamic?: { light: string; dark: string } | null): string {
  const of = (dark: boolean) => {
    const p = palette(month, dark);
    return vars(dynamic ? { ...p, accent: dark ? dynamic.dark : dynamic.light } : p);
  };
  return `:root{${of(false)}color-scheme:light;--font-serif:${FONT_SERIF};--font-sans:${FONT_SANS}}
:root[data-theme="dark"]{${of(true)}color-scheme:dark}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${of(true)}color-scheme:dark}}`;
}

export function applyTokens(month: number, dynamic?: { light: string; dark: string } | null) {
  let el = document.getElementById('diario-tokens') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'diario-tokens';
    document.head.prepend(el);
  }
  el.textContent = tokensCSS(month, dynamic);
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
