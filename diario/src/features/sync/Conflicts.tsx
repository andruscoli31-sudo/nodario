import { fmtMedium, fmtShort, useT } from '../../i18n';
import { dateOf, hhmm, minutesOf } from '../../model/dates';
import type { Conflict } from '../../model/types';
import { categories, conflicts, deleteSimple, loadAllData, places, repo } from '../../app/store';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import './sync.css';

type T = ReturnType<typeof useT>;
type Any = Record<string, unknown>;

/** Il valore di un campo, a parole. */
function say(t: T, f: string, v: unknown): string {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return t.conflicts.empty2;
  const name = f.replace(/^d\./, '');
  if (f.startsWith('n.')) return String((v as Any).text ?? '') || t.conflicts.empty2;
  if (f.startsWith('x.')) {
    const o = (v as Any).override as Any | undefined;
    return o ? [o.title, o.start && when(String(o.start)), o.end && hhmm(minutesOf(String(o.end)))].filter(Boolean).join(', ') : t.conflicts.skipped;
  }
  if (name === 'when') {
    const [a, b, all] = v as [string, string, boolean?];
    return all ? `${fmtMedium(dateOf(a))}, ${t.event.allDay.toLowerCase()}` : `${when(a)}–${hhmm(minutesOf(b))}`;
  }
  if (name === 'mood') return t.mood.levels[Number(v) - 1] ?? String(v);
  if (name === 'weather') return t.weather.codes[String((v as Any).code)] ?? '';
  if (name === 'categoryId') return categories.value.find((c) => c.id === v)?.name ?? t.event.noCategory;
  if (name === 'placeIds') return (v as string[]).map((id) => places.value.find((p) => p.id === id)?.name ?? '?').join(', ');
  if (name === 'reminders') return (v as number[]).map((m) => t.event.reminderOptions[m] ?? t.event.reminderCustom(m)).join(', ');
  if (name === 'rule') return t.event.repeatOptions[String((v as Any).freq)] ?? '';
  if (name === 'song') return String((v as Any).title ?? (v as Any).url ?? '');
  return typeof v === 'object' ? Object.values(v as Any).filter((x) => typeof x !== 'object').join(', ') : String(v);
}
const when = (s: string) => `${fmtShort(dateOf(s))} ${hhmm(minutesOf(s))}`;
const label = (t: T, f: string) =>
  f.startsWith('n.') ? t.noteKinds.free! : f.startsWith('x.') ? t.conflicts.occurrence(fmtMedium(f.slice(2))) : (t.conflicts.fields[f.replace(/^d\./, '')] ?? f.replace(/^d\./, ''));

export function ConflictsTool() {
  const t = useT();
  const list = conflicts.value;
  const done = async (c: Conflict) => {
    await deleteSimple('conflicts', c.id);
    toast(t.conflicts.done, 'ok');
  };
  const useOther = async (c: Conflict) => {
    if (c.deleted) await repo.put(c.store, c.deleted as never);
    else
      await repo.applyFields(
        c.store,
        c.key,
        Object.fromEntries((c.fields ?? []).map((x) => [x.f, x.kept === 'mine' ? x.theirs : x.mine])),
      );
    await done(c);
    await loadAllData(true);
  };
  if (!list.length) return <p class="empty">{t.conflicts.empty}</p>;
  return (
    <div class="stack">
      <p class="lead">{t.conflicts.hint}</p>
      {list.map((c) => {
        const gone = c.deleted as Any | undefined;
        return (
          <article key={c.id} class="card stack" data-testid="conflict">
            <h3>
              {t.conflicts.stores[c.store] ?? ''}
              {c.store === 'days' && ` ${fmtMedium(c.key)}`}
            </h3>
            {gone ? (
              <p>{t.conflicts.deleted(String(gone.title ?? gone.name ?? gone.caption ?? ''))}</p>
            ) : (
              c.fields?.map((x) => (
                <div key={x.f} class="versus">
                  <b>{label(t, x.f)}</b>
                  <p>
                    <span class="hint">{t.conflicts.kept}</span>
                    {say(t, x.f, x.kept === 'mine' ? x.mine : x.theirs)}
                  </p>
                  <p>
                    <span class="hint">{t.conflicts.other}</span>
                    {say(t, x.f, x.kept === 'mine' ? x.theirs : x.mine)}
                  </p>
                </div>
              ))
            )}
            <div class="row wrap">
              <button type="button" class="btn btn-primary" onClick={() => void done(c)}>
                <Icon name="check" size={18} />
                {t.conflicts.ok}
              </button>
              <button type="button" class="btn" onClick={() => void useOther(c)} data-testid="use-other">
                {gone ? t.conflicts.restore : t.conflicts.useOther}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
