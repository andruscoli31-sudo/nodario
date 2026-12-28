/**
 * Legge le tabelle di un file SQLite che sta tutto in memoria, senza un motore: serve solo per i mazzi di altre app.
 * Capisce le tabelle normali; indici, tabelle senza rowid e scrittura non servono. Un file rovinato dà un errore, mai un ciclo infinito.
 */
export type Cell = number | string | Uint8Array | null;
export class SqliteFile {
  private readonly v: DataView;
  private readonly page: number;
  private readonly usable: number;
  private readonly text: TextDecoder;
  private readonly roots = new Map<string, number>();
  constructor(private readonly b: Uint8Array) {
    if (b.length < 512 || new TextDecoder().decode(b.subarray(0, 15)) !== 'SQLite format 3') throw new Error('NOT_SQLITE');
    this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const p = this.v.getUint16(16);
    this.page = p === 1 ? 65536 : p;
    if (this.page < 512 || this.page & (this.page - 1)) throw new Error('NOT_SQLITE');
    this.usable = this.page - b[20]!;
    this.text = new TextDecoder(({ 2: 'utf-16le', 3: 'utf-16be' } as Record<number, string>)[this.v.getUint32(56)] ?? 'utf-8');
    for (const { row } of this.scan(1)) if (row[0] === 'table' && typeof row[1] === 'string' && typeof row[3] === 'number') this.roots.set(row[1], row[3]);
  }
  has(table: string): boolean { return this.roots.has(table); }
  /** Righe in ordine di `id`. La colonna che è anche `INTEGER PRIMARY KEY` nel file vale null: il suo valore è `id`. */
  *rows(table: string): Generator<{ id: number; row: Cell[] }> { const r = this.roots.get(table); if (r) yield* this.scan(r); }

  private varint(p: number): [number, number] {
    let n = 0;
    for (let i = 0; i < 9; i++) {
      const x = this.v.getUint8(p + i);
      if (i === 8) return [n * 256 + x, 9];
      n = n * 128 + (x & 127);
      if (x < 128) return [n, i + 1];
    }
    return [n, 9];
  }
  private *scan(root: number): Generator<{ id: number; row: Cell[] }> {
    const seen = new Set<number>(), todo = [root];
    // Una riga sta in un posto solo: se la somma supera il file, qualcuno ha indicato le stesse righe molte volte.
    let left = this.b.length * 2;
    while (todo.length) {
      const n = todo.pop()!;
      if (n < 1 || seen.has(n) || n * this.page > this.b.length) throw new Error('DAMAGED');
      seen.add(n);
      const start = (n - 1) * this.page, h = start + (n === 1 ? 100 : 0), type = this.b[h], count = this.v.getUint16(h + 3), end = h + (type === 5 ? 12 : 8) + count * 2;
      if (end > start + this.page) throw new Error('DAMAGED');
      if (type === 5) {
        const kids: number[] = [];
        for (let i = 0; i < count; i++) kids.push(this.v.getUint32(start + this.v.getUint16(h + 12 + i * 2)));
        kids.push(this.v.getUint32(h + 8));
        todo.push(...kids.reverse());
      } else if (type === 13) for (let i = 0; i < count; i++) {
        const p = start + this.v.getUint16(h + 8 + i * 2);
        if (p < end || p >= start + this.page || (left -= this.varint(p)[0] + 4) < 0) throw new Error('DAMAGED');
        yield this.cell(p);
      }
      else throw new Error('DAMAGED');
    }
  }
  private cell(p: number): { id: number; row: Cell[] } {
    const [size, a] = this.varint(p), [id, c] = this.varint(p + a), from = p + a + c, max = this.usable - 35;
    if (size > this.b.length) throw new Error('DAMAGED');
    if (size <= max) return { id, row: this.record(this.b.subarray(from, from + size)) };
    // Una riga lunga continua in altre pagine, una dopo l'altra.
    const min = Math.floor(((this.usable - 12) * 32) / 255) - 23, k = min + ((size - min) % (this.usable - 4)), local = k <= max ? k : min, out = new Uint8Array(size);
    out.set(this.b.subarray(from, from + local));
    for (let o = local, next = this.v.getUint32(from + local); o < size;) {
      if (next < 1 || next * this.page > this.b.length) throw new Error('DAMAGED');
      const s = (next - 1) * this.page, len = Math.min(size - o, this.usable - 4);
      out.set(this.b.subarray(s + 4, s + 4 + len), o);
      o += len; next = this.v.getUint32(s);
    }
    return { id, row: this.record(out) };
  }
  private record(r: Uint8Array): Cell[] {
    const v = new DataView(r.buffer, r.byteOffset, r.byteLength), out: Cell[] = [];
    const vi = (p: number): [number, number] => { let n = 0, i = 0; for (; i < 8; i++) { const x = v.getUint8(p + i); n = n * 128 + (x & 127); if (x < 128) return [n, i + 1]; } return [n * 2 + v.getUint8(p + 8), 9]; };
    const [head, first] = vi(0);
    for (let p = first, at = head; p < head;) {
      const [t, l] = vi(p);
      p += l;
      if (t === 0) out.push(null);
      else if (t <= 6) {
        const n = [0, 1, 2, 3, 4, 6, 8][t]!;
        let x = v.getInt8(at);
        for (let i = 1; i < n; i++) x = x * 256 + v.getUint8(at + i);
        out.push(x); at += n;
      } else if (t === 7) { out.push(v.getFloat64(at)); at += 8; }
      else if (t === 8 || t === 9) out.push(t - 8);
      else { const n = (t - (t % 2 ? 13 : 12)) / 2, part = r.subarray(at, at + n); out.push(t % 2 ? this.text.decode(part) : part); at += n; }
    }
    return out;
  }
}
