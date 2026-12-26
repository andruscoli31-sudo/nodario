import { signal } from '@preact/signals';
import { flushSaves, loadAllData, loadInitial, repo, resetMemory, settings } from './store';
import { flushUndo } from '../ui/feedback';

/** Stato del blocco con PIN (B4). Con il diario bloccato, in memoria non resta nulla di decifrato. */
export const locked = signal(false);

export async function lockNow() {
  if (!repo.encrypted) return;
  flushUndo();
  await flushSaves();
  repo.lock();
  resetMemory();
  locked.value = true;
}

export async function afterUnlock() {
  locked.value = false;
  await loadInitial();
  await loadAllData();
}

/** Blocco automatico dopo N minuti in background (0 = subito). */
export function installAutoLock() {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (!repo.encrypted || locked.value) return;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      if (settings.peek().lock.autoLockMinutes === 0) void lockNow();
    } else if (hiddenAt && Date.now() - hiddenAt >= settings.peek().lock.autoLockMinutes * 60_000) {
      void lockNow();
    }
  });
}
