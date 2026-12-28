import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { Observable } from './app';
export type Theme = 'auto' | 'light' | 'dark';
const media = matchMedia('(prefers-color-scheme: dark)');
class ThemeStore extends Observable<Theme> {
  /** Le strisce di sistema prendono il colore della pagina: le collega l'avvio, quando il telefono è pronto. */
  painted: (() => void) | null = null;
  /** Colore delle scritte su una testata piena; nullo quando in cima c'è lo sfondo normale. */
  private over: string | null = null;
  /** Orologio e batteria devono leggersi anche sopra una testata colorata, ma solo se la pagina arriva fin lassù. */
  header(on: string | null): void { if (this.over !== on) { this.over = on; this.apply(); } }
  apply(): void {
    document.documentElement.dataset.theme = this.value === 'auto' ? (media.matches ? 'dark' : 'light') : this.value;
    // Orologio e batteria leggibili anche quando l'aspetto scelto non è quello del telefono.
    if (Capacitor.isNativePlatform()) {
      const page = this.value === 'dark' ? SystemBarsStyle.Dark : this.value === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Default;
      const under = this.over && parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) > 0;
      void SystemBars.setStyle({ style: page }).then(() => (under ? SystemBars.setStyle({ bar: SystemBarType.StatusBar, style: this.over === '#fff' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }) : undefined)).catch(() => undefined);
    }
    this.painted?.();
  }
  choose(v: Theme): void { localStorage.setItem('theme', v); this.set(v); this.apply(); }
}
export const theme = new ThemeStore((localStorage.getItem('theme') as Theme | null) ?? 'auto');
theme.apply();
media.addEventListener('change', () => theme.apply());
