export const uuid = (): string => crypto.randomUUID();
export const shortId = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(b, (x) => (x % 36).toString(36)).join('') + (b[0]! % 36).toString(36);
};

/**
 * Orologio logico ibrido: ordina le modifiche allo stesso modo su ogni dispositivo
 * anche se gli orologi non sono perfettamente allineati. Si confronta come testo.
 */
export class Clock {
  private ms = 0;
  private n = 0;
  constructor(readonly device: string, private readonly now: () => number = Date.now) {}
  tick(): string {
    const t = this.now();
    if (t > this.ms) { this.ms = t; this.n = 0; } else this.n++;
    return this.format();
  }
  /** Da chiamare quando arriva una modifica remota, così le successive risultano posteriori. */
  observe(hlc: string): void {
    const ms = Number(hlc.slice(0, 15));
    const n = parseInt(hlc.slice(16, 21), 16);
    // Un orologio remoto rotto non deve trascinare il nostro avanti di oltre un giorno.
    if (!Number.isFinite(ms) || ms > this.now() + 86_400_000) return;
    if (ms > this.ms) { this.ms = ms; this.n = n; } else if (ms === this.ms && n > this.n) this.n = n;
  }
  private format(): string {
    return `${String(this.ms).padStart(15, '0')}-${this.n.toString(16).padStart(5, '0')}-${this.device}`;
  }
}
