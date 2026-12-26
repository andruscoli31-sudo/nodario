import { toast } from '../ui/feedback';
import { t } from '../i18n';

/** Copia un testo; se il telefono non lo permette lo dice, senza far finta. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const a = document.createElement('textarea');
    a.value = text;
    a.style.position = 'fixed';
    a.style.opacity = '0';
    document.body.append(a);
    a.select();
    const ok = document.execCommand('copy');
    a.remove();
    if (!ok) toast(t().common.error, 'error');
    return ok;
  }
}
