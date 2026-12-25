import { computed } from '@preact/signals';
import type { Day, ISODate, Note, Photo } from '../../model/types';
import { allBundles, allPhotos, contentDates, searchRev, wordsRev } from '../../app/store';

/** Viste derivate per strumenti e statistiche, ricalcolate solo quando cambiano i dati. */
export const derived = computed(() => {
  void searchRev.value;
  void wordsRev.value;
  void contentDates.value;
  const days = new Map<ISODate, Day>();
  const notesByDay = new Map<ISODate, Note[]>();
  for (const b of allBundles()) {
    if (b.day) days.set(b.date, b.day);
    if (b.notes.length) notesByDay.set(b.date, b.notes);
  }
  const photosByDay = new Map<ISODate, Photo[]>();
  for (const p of allPhotos()) {
    const l = photosByDay.get(p.date);
    if (l) l.push(p);
    else photosByDay.set(p.date, [p]);
  }
  return { days, notesByDay, photosByDay };
});
