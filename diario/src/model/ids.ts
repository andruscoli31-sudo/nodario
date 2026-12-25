/** Identificativi stabili, ordinabili nel tempo e unici tra dispositivi (pronti per una futura sincronizzazione). */
export function newId(prefix = ''): string {
  const t = Date.now().toString(36).padStart(9, '0');
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const r = [...bytes]
    .map((b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 12);
  return prefix + t + r;
}
