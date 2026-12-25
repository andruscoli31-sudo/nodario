import { SCHEMA_VERSION, type Settings } from './types';
import { parseHex } from './colors';
import { DEFAULT_ORDER, normalizePrefs } from './sections';
import { MEMORY_KINDS } from './memories';

export function defaultSettings(now = Date.now()): Settings {
  return {
    id: 'settings',
    schema: SCHEMA_VERSION,
    theme: 'system',
    dynamicColor: false,
    locale: 'it',
    ruledPaper: true,
    photoQuality: 'medium',
    prompts: [
      { id: 'p-dream', text: '', builtin: 'dream', enabled: true },
      { id: 'p-reflection', text: '', builtin: 'reflection', enabled: true },
      { id: 'p-learned', text: '', builtin: 'learned', enabled: true },
    ],
    defaultReminders: [10],
    remindersEnabled: false,
    memoriesNotification: false,
    memoriesNotificationTime: '20:00',
    writeReminder: false,
    writeReminderTime: '21:30',
    writeReminderDays: [0, 1, 2, 3, 4, 5, 6],
    counterReminder: false,
    counterReminderTime: '22:00',
    memoryKinds: [],
    pinnedMemories: [],
    lock: { enabled: false, autoLockMinutes: 5, biometric: false },
    secureScreen: true,
    backup: { enabled: false, everyDays: 7 },
    customColors: [],
    sections: { order: [...DEFAULT_ORDER], hidden: [] },
    onboardingDone: false,
    updatedAt: now,
  };
}

/** Completa impostazioni parziali o di versioni precedenti con i valori predefiniti. */
export function withDefaults(s: Partial<Settings> | null | undefined, now = Date.now()): Settings {
  const d = defaultSettings(now);
  if (!s) return d;
  return {
    ...d,
    ...s,
    lock: { ...d.lock, ...(s.lock ?? {}) },
    backup: { ...d.backup, ...(s.backup ?? {}) },
    prompts: Array.isArray(s.prompts) && s.prompts.length ? s.prompts : d.prompts,
    // tavolozza personale: solo esadecimali validi, senza doppioni (arriva anche dai backup)
    sections: normalizePrefs(s.sections),
    customColors: Array.isArray(s.customColors)
      ? ([
          ...new Set(s.customColors.map((c) => (typeof c === 'string' ? parseHex(c) : null)).filter(Boolean)),
        ].slice(-24) as string[])
      : d.customColors,
    writeReminderTime: validTime(s.writeReminderTime) ?? d.writeReminderTime,
    counterReminderTime: validTime(s.counterReminderTime) ?? d.counterReminderTime,
    memoriesNotificationTime: validTime(s.memoriesNotificationTime) ?? d.memoriesNotificationTime,
    writeReminderDays: Array.isArray(s.writeReminderDays)
      ? [...new Set(s.writeReminderDays.filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort()
      : d.writeReminderDays,
    memoryKinds: Array.isArray(s.memoryKinds) ? s.memoryKinds.filter((k) => MEMORY_KINDS.includes(k)) : [],
    pinnedMemories: Array.isArray(s.pinnedMemories)
      ? [
          ...new Set(
            s.pinnedMemories.filter((k) => typeof k === 'string' && /^[a-z]+\|\d{4}-\d{2}-\d{2}\|/.test(k)),
          ),
        ].slice(0, 50)
      : [],
    id: 'settings',
    schema: SCHEMA_VERSION,
  };
}

function validTime(v: unknown): string | null {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null;
}

export const PHOTO_QUALITY: Record<Settings['photoQuality'], { maxSide: number; quality: number }> = {
  small: { maxSide: 1024, quality: 0.72 },
  medium: { maxSide: 1600, quality: 0.8 },
  high: { maxSide: 2560, quality: 0.9 },
};
