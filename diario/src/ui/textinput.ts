/**
 * Attributi dei campi di testo e protezione della composizione IME (BUGS.md B-01, D30).
 *
 * Le tastiere Android (Gboard) scrivono le parole in una «composizione»: un tratto di testo
 * che la tastiera può ancora correggere o sostituire, anche con la digitazione vocale.
 * Se durante la composizione la pagina riscrive il valore del campo o blocca un tasto,
 * la tastiera perde la composizione: niente correzione automatica, dettatura interrotta.
 */

/** Testo libero lungo (note, risposte, didascalie): suggerimenti e correzione attivi. */
export const PROSE = {
  autocomplete: 'on',
  autocorrect: 'on',
  autocapitalize: 'sentences',
  spellcheck: true,
} as const;

/** Testo libero breve (titoli, nomi, ricerca, inserimento rapido). */
export const SHORT_TEXT = {
  autocomplete: 'on',
  autocorrect: 'on',
  autocapitalize: 'sentences',
  spellcheck: true,
} as const;

/** Ricerca: suggerimenti della tastiera sì, maiuscola iniziale no. */
export const SEARCH_TEXT = {
  autocomplete: 'on',
  autocorrect: 'on',
  autocapitalize: 'none',
  spellcheck: true,
} as const;

/** Numeri interi non negativi (intervalli, contatori). */
export const INTEGER = { inputmode: 'numeric', pattern: '[0-9]*' } as const;

/** Indirizzi (URL): niente correzione, tastiera da URL. */
export const URL_TEXT = {
  autocomplete: 'url',
  autocorrect: 'off',
  autocapitalize: 'none',
  spellcheck: false,
  inputmode: 'url',
} as const;

/**
 * Vero se il tasto fa parte di una composizione IME. Durante la composizione Chrome per
 * Android manda `keyCode` 229 e `isComposing`: in quel caso i gestori non devono intervenire
 * (per esempio un Invio che confermerebbe il modulo prima che la parola sia scritta).
 */
export function isComposing(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

let composing: EventTarget | null = null;

/** Elemento in composizione in questo momento (null se nessuno). */
export function composingElement(): EventTarget | null {
  return composing;
}

/** Registra l'inizio e la fine delle composizioni in tutto il documento. Una sola volta. */
export function installCompositionTracking(doc: Document = document) {
  doc.addEventListener('compositionstart', (e) => (composing = e.target), true);
  doc.addEventListener('compositionend', () => (composing = null), true);
  doc.addEventListener('focusout', () => (composing = null), true);
}

/**
 * Valore da passare a un campo controllato: durante la composizione si usa il valore
 * che il campo ha già, così il diff di Preact non lo riscrive mai sotto la tastiera.
 */
export function imeSafeValue(el: HTMLInputElement | HTMLTextAreaElement | null, storeValue: string): string {
  return el && composing === el ? el.value : storeValue;
}

/**
 * Tastiera aperta (APK e browser su telefono): la barra inferiore si nasconde perché non copra
 * il campo, e il campo attivo resta visibile quando lo spazio si riduce.
 */
export function installKeyboardLayout(win: Window = window) {
  const doc = win.document;
  let tallest = win.innerHeight;
  const editable = (el: Element | null): el is HTMLElement =>
    !!el &&
    (el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement &&
        !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(el.type)) ||
      (el as HTMLElement).isContentEditable);
  const update = () => {
    const h = win.visualViewport?.height ?? win.innerHeight;
    if (!doc.activeElement || !editable(doc.activeElement)) tallest = Math.max(tallest, h);
    const open = editable(doc.activeElement) && h < tallest * 0.8;
    doc.documentElement.classList.toggle('kbd-open', open);
    if (open) {
      const el = doc.activeElement as HTMLElement;
      // dopo il ridimensionamento: il campo resta nell'area visibile
      setTimeout(() => el.scrollIntoView?.({ block: 'nearest' }), 60);
    }
  };
  (win.visualViewport ?? win).addEventListener('resize', update);
  doc.addEventListener('focusin', () => setTimeout(update, 300));
  doc.addEventListener('focusout', () => setTimeout(update, 50));
}
