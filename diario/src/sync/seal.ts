import { b64, importRawKey, openBytes, sealBytes } from '../storage/crypto';

/**
 * Cifratura di ciò che lascia il telefono. La chiave del Diario (256 bit) nasce qui e il server non
 * la vede mai: riceve contenuti illeggibili, con nomi che sono impronte e non dicono di che giorno
 * o di che cosa si tratta.
 */
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64url = {
  enc: (u: Uint8Array) => b64.enc(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s: string) => b64.dec(s.replace(/-/g, '+').replace(/_/g, '/')),
};
const hex = (u: ArrayBuffer) => Array.from(new Uint8Array(u), (x) => x.toString(16).padStart(2, '0')).join('');

export const newDiaryKey = () => b64url.enc(crypto.getRandomValues(new Uint8Array(32)));

export class Sealer {
  private constructor(
    private data: CryptoKey,
    private names: CryptoKey,
  ) {}
  static async from(diaryKey: string): Promise<Sealer> {
    const raw = b64url.dec(diaryKey);
    if (raw.length !== 32) throw new Error('KEY');
    const base = await crypto.subtle.importKey('raw', raw as BufferSource, 'HKDF', false, ['deriveBits']);
    const derive = async (info: string) =>
      new Uint8Array(
        await crypto.subtle.deriveBits(
          { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) },
          base,
          256,
        ),
      );
    return new Sealer(
      await importRawKey(await derive('diario contenuti')),
      await crypto.subtle.importKey('raw', await derive('diario nomi'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
    );
  }
  async name(what: string): Promise<string> {
    return hex(await crypto.subtle.sign('HMAC', this.names, enc.encode(what)));
  }
  async bytes(data: Uint8Array): Promise<Uint8Array> {
    const s = await sealBytes(this.data, data);
    const out = new Uint8Array(12 + s.ct.byteLength);
    out.set(s.iv);
    out.set(new Uint8Array(s.ct), 12);
    return out;
  }
  async open(all: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await openBytes(this.data, { iv: all.slice(0, 12), ct: all.slice(12).buffer }));
  }
  /** La lunghezza si arrotonda, così non rivela quanto si è scritto. Il nome fa parte del contenuto sigillato. */
  async json(name: string, v: unknown): Promise<string> {
    const s = JSON.stringify({ name, v });
    const size = enc.encode(s).length;
    return b64.enc(await this.bytes(enc.encode(s + ' '.repeat((256 - (size % 256)) % 256))));
  }
  async openJson<T>(name: string, body: string): Promise<T> {
    const o = JSON.parse(dec.decode(await this.open(b64.dec(body)))) as { name: string; v: T };
    if (o.name !== name) throw new Error('NAME');
    return o.v;
  }
}

/* ---------- Codice di collegamento ---------- */

export interface Server {
  url: string;
  /** Chiave del server personale. */
  key: string;
  /** Chiave del Diario: senza, ciò che è cifrato sul server non si rilegge. */
  diary: string;
}
const HEAD = 'DIARIO6.';
export const toCode = (s: Server) => HEAD + b64url.enc(enc.encode(JSON.stringify([s.url, s.key, s.diary])));
export function fromCode(text: string): Server | null {
  const m = /DIARIO6\.([\w-]+)/.exec(text.replace(/\s+/g, ''));
  if (!m) return null;
  try {
    const [url, key, diary] = JSON.parse(dec.decode(b64url.dec(m[1]!))) as string[];
    return url && key && diary && b64url.dec(diary).length === 32 ? { url, key, diary } : null;
  } catch {
    return null;
  }
}
