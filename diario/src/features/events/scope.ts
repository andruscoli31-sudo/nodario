import type { useT } from '../../i18n';
import type { EditScope } from '../../model/recurrence';
import { chooseDialog } from '../../ui/feedback';

/** Chiede su quali occorrenze di una serie agire (A5). */
export function scopeChoice(
  t: ReturnType<typeof useT>,
  action: 'edit' | 'delete',
  allowThis = true,
): Promise<EditScope | null> {
  const options: { value: EditScope; label: string }[] = [];
  if (allowThis) options.push({ value: 'this', label: t.event.scopeThis });
  options.push(
    { value: 'following', label: t.event.scopeFollowing },
    { value: 'all', label: t.event.scopeAll },
  );
  return chooseDialog<EditScope>(
    t.event.scopeTitle,
    action === 'edit' ? t.event.scopeEditBody : t.event.scopeDeleteBody,
    options,
  );
}
