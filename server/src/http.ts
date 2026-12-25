import { Denied } from './agents.ts';

export interface Env { DB: D1Database; FILES?: R2Bucket; OWNER_KEY: string }
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE' };
export const json = (v: unknown, status = 200) => new Response(typeof v === 'string' ? v : JSON.stringify(v), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });
export const PART = 1 << 20, DB_LIMIT = 330 * PART;
export const readBody = async <T>(r: Request): Promise<T> => { try { return await r.json() as T; } catch { throw new Denied(400, 'Richiesta non leggibile'); } };
