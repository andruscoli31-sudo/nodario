import * as P from '@phosphor-icons/react';
import type { Icon } from '@phosphor-icons/react';

/** Le "linee": colore pieno e colore del testo che ci sta sopra, leggibile in entrambi i temi. */
export const LINES = {
  red: ['#D92B26', '#fff'], blue: ['#0B6BC7', '#fff'], yellow: ['#F5B700', '#0E1B3D'], green: ['#00824F', '#fff'], violet: ['#7B3FB0', '#fff'], orange: ['#F07818', '#0E1B3D'],
  teal: ['#007F86', '#fff'], pink: ['#EE6FA8', '#0E1B3D'], sky: ['#4FB4F0', '#0E1B3D'], lime: ['#9CC31B', '#0E1B3D'], brown: ['#8A5A36', '#fff'], slate: ['#5D6B8A', '#fff'],
} as const satisfies Record<string, readonly [string, string]>;
export type LineColor = keyof typeof LINES;
export const NONE: readonly [string, string] = ['#8E9AB5', '#0E1B3D'];
export const lineOf = (c?: string | null): readonly [string, string] => (c && c in LINES ? LINES[c as LineColor] : NONE);

export const ICONS: Record<string, Icon> = {
  tag: P.TagIcon, bulb: P.LightbulbIcon, book: P.BookOpenIcon, translate: P.TranslateIcon, music: P.MusicNotesIcon, map: P.MapTrifoldIcon, atom: P.AtomIcon, home: P.HouseIcon, pot: P.CookingPotIcon,
  work: P.BriefcaseIcon, heart: P.HeartIcon, star: P.StarIcon, code: P.CodeIcon, money: P.CoinsIcon, camera: P.CameraIcon, plant: P.PlantIcon, sport: P.SneakerMoveIcon, people: P.UsersThreeIcon,
  school: P.GraduationCapIcon, film: P.FilmSlateIcon, tool: P.WrenchIcon, art: P.PaletteIcon, news: P.NewspaperIcon, plane: P.AirplaneTiltIcon, health: P.HeartbeatIcon, game: P.GameControllerIcon,
};
export const iconOf = (n?: string | null): Icon => ICONS[n ?? ''] ?? P.TagIcon;
export const COLOR_NAMES = Object.keys(LINES) as LineColor[];
export const ICON_NAMES = Object.keys(ICONS);
