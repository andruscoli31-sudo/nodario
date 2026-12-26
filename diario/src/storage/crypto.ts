/**
 * Cifratura a riposo (B8). Vedi DECISIONS D11.
 * - DEK: chiave AES-GCM 256 bit casuale che cifra i record.
 * - KEK: derivata dal PIN con PBKDF2-SHA-256 (600.000 iterazioni, sale di 16 byte).
 * - La DEK è salvata solo cifrata dalla KEK («wrapped»).
 */

export const PBKDF2_ITERATIONS = 600_000;

export interface KeyEnvelope {
  id: 'crypto';
  version: 1;
  salt: Uint8Array;
  iterations: number;
  iv: Uint8Array;
  wrapped: ArrayBuffer;
  createdAt: number;
}

export interface Sealed {
  iv: Uint8Array;
  ct: ArrayBuffer;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => crypto.subtle;
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function deriveKEK(pin: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', enc.encode(pin.normalize('NFKC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

export async function generateDEK(): Promise<CryptoKey> {
  return (await subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])) as CryptoKey;
}

export async function wrapDEK(
  dek: CryptoKey,
  pin: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<KeyEnvelope> {
  const salt = rand(16);
  const iv = rand(12);
  const kek = await deriveKEK(pin, salt, iterations);
  const wrapped = await subtle().wrapKey('raw', dek, kek, { name: 'AES-GCM', iv: iv as BufferSource });
  return { id: 'crypto', version: 1, salt, iterations, iv, wrapped, createdAt: Date.now() };
}

export class WrongPinError extends Error {
  constructor() {
    super('PIN errato');
  }
}

/** Ritorna la DEK; lancia WrongPinError se il PIN non è corretto (autenticazione GCM fallita). */
export async function unwrapDEK(env: KeyEnvelope, pin: string, extractable = false): Promise<CryptoKey> {
  const kek = await deriveKEK(pin, env.salt, env.iterations);
  try {
    return await subtle().unwrapKey(
      'raw',
      env.wrapped,
      kek,
      { name: 'AES-GCM', iv: env.iv as BufferSource },
      { name: 'AES-GCM', length: 256 },
      extractable,
      ['encrypt', 'decrypt'],
    );
  } catch {
    throw new WrongPinError();
  }
}

export async function exportRawKey(k: CryptoKey): Promise<Uint8Array> {
  return new Uint8Array((await subtle().exportKey('raw', k)) as ArrayBuffer);
}
export async function importRawKey(raw: Uint8Array, extractable = false): Promise<CryptoKey> {
  return subtle().importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, extractable, [
    'encrypt',
    'decrypt',
  ]);
}

export async function sealBytes(key: CryptoKey, data: ArrayBuffer | Uint8Array): Promise<Sealed> {
  const iv = rand(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, data as BufferSource);
  return { iv, ct };
}
export async function openBytes(key: CryptoKey, s: Sealed): Promise<ArrayBuffer> {
  return subtle().decrypt({ name: 'AES-GCM', iv: s.iv as BufferSource }, key, s.ct);
}
export async function sealJSON(key: CryptoKey, value: unknown): Promise<Sealed> {
  return sealBytes(key, enc.encode(JSON.stringify(value)));
}
export async function openJSON<T>(key: CryptoKey, s: Sealed): Promise<T> {
  return JSON.parse(dec.decode(await openBytes(key, s))) as T;
}

/** Valuta la robustezza di un PIN/passphrase per l'avviso in interfaccia. */
export function pinStrength(pin: string): 'weak' | 'fair' | 'strong' {
  if (/^\d+$/.test(pin)) return pin.length >= 10 ? 'fair' : 'weak';
  if (pin.length >= 12) return 'strong';
  return pin.length >= 8 ? 'fair' : 'weak';
}

export const b64 = {
  enc(u: Uint8Array) {
    let s = '';
    for (const b of u) s += String.fromCharCode(b);
    return btoa(s);
  },
  dec(s: string) {
    const bin = atob(s);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  },
};
