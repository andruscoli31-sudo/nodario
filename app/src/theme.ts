import { Observable } from './app';
export type Theme = 'auto' | 'light' | 'dark';
const media = matchMedia('(prefers-color-scheme: dark)');
class ThemeStore extends Observable<Theme> {
  apply(): void { document.documentElement.dataset.theme = this.value === 'auto' ? (media.matches ? 'dark' : 'light') : this.value; }
  choose(v: Theme): void { localStorage.setItem('theme', v); this.set(v); this.apply(); }
}
export const theme = new ThemeStore((localStorage.getItem('theme') as Theme | null) ?? 'auto');
theme.apply();
media.addEventListener('change', () => theme.apply());
