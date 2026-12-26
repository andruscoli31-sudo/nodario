import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Observable } from './app';
export type Theme = 'auto' | 'light' | 'dark';
const media = matchMedia('(prefers-color-scheme: dark)');
class ThemeStore extends Observable<Theme> {
  /** Le strisce di sistema prendono il colore della pagina: le collega l'avvio, quando il telefono è pronto. */
  painted: (() => void) | null = null;
  apply(): void {
    document.documentElement.dataset.theme = this.value === 'auto' ? (media.matches ? 'dark' : 'light') : this.value;
    // Orologio e batteria leggibili anche quando l'aspetto scelto non è quello del telefono.
    if (Capacitor.isNativePlatform()) void SystemBars.setStyle({ style: this.value === 'dark' ? SystemBarsStyle.Dark : this.value === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Default }).catch(() => undefined);
    this.painted?.();
  }
  choose(v: Theme): void { localStorage.setItem('theme', v); this.set(v); this.apply(); }
}
export const theme = new ThemeStore((localStorage.getItem('theme') as Theme | null) ?? 'auto');
theme.apply();
media.addEventListener('change', () => theme.apply());
