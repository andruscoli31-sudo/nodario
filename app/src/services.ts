import { Ai, AiError, GiveUp, ME, NotNow, suggestLocally, type Handler, type JobKind, type NewAttachment } from '@nodario/core';
import { langCode } from './i18n';
import { embedder } from './meaning';
import { toBase64 } from './platform/base64';
import { app } from './app';
import { decode, readDocument, readPage } from './extract';

const online = () => { if (!navigator.onLine) throw new NotNow('OFFLINE'); };
const target = async (noteId: string, id: string) => {
  const x = (await app.a.attachments(noteId)).find((y) => y.id === id);
  if (!x) throw new GiveUp('FILE_MISSING');
  if (!(await app.p.hasFile(x.sha256))) throw new NotNow('FILE_NOT_HERE_YET');
  return x;
};

/** Testo nuovo da una pagina, un'immagine o un documento: le proposte si rifanno con ciò che ora si sa. */
const more = async (id: string) => { for (const k of ['suggest', 'ai_enrich', 'embed'] as const) await app.a.enqueue(id, k); };
/** Dopo un "troppe richieste" si aspetta tutti insieme, senza riprovare nota per nota. */
let quiet = 0;
const viaAi = async (fn: () => Promise<void>) => {
  online();
  if (Date.now() < quiet) throw new NotNow('AI_QUOTA', quiet - Date.now());
  await Ai.queued(async () => { try { await fn(); } catch (e) { if (e instanceof AiError && e.code === 'QUOTA') quiet = Date.now() + e.retryMs; throw e; } });
};

export const handlers: Partial<Record<JobKind, Handler>> = {
  async fetch_page(job, a) {
    const n = await a.note(job.note_id);
    if (!n?.source_url) return;
    online();
    const r = await app.p.fetch(n.source_url, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36', Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,image/*;q=0.8,*/*;q=0.5' } });
    if (r.status === 404 || r.status === 410) throw new GiveUp(`HTTP ${r.status}`);
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    if (r.bytes.length > 30_000_000) throw new GiveUp('TOO_BIG');
    const mime = r.type.split(';')[0]!.trim().toLowerCase();
    if (mime.startsWith('image/') || mime === 'application/pdf') {
      const name = decodeURIComponent(new URL(r.url).pathname.split('/').pop() || 'file');
      await a.addAttachments(n.id, [await app.p.storeFile(r.bytes, name, mime)]);
      return;
    }
    if (mime && !/html|xml|text/.test(mime)) return;
    const page = await readPage(decode(r.bytes, r.type), r.url);
    if (page.title) await a.setDerived(n.id, 'page_title', page.title.slice(0, 300));
    if (page.text) await a.setDerived(n.id, 'page_text', page.text);
    if (page.image) {
      try {
        const i = await app.p.fetch(page.image);
        const type = i.type.split(';')[0]!;
        if (i.status === 200 && type.startsWith('image/') && i.bytes.length < 8_000_000) await a.setDerived(n.id, 'page_image', (await app.p.storeFile(i.bytes, 'anteprima', type)).sha256);
      } catch { /* l'immagine è un di più: il testo della pagina è già al sicuro */ }
    }
    await more(n.id);
  },
  async ocr(job, a) {
    const x = await target(job.note_id, job.target);
    if (!app.p.ocr) throw new GiveUp('NO_OCR');
    const text = (await app.p.ocr(x.sha256, x.mime)).trim();
    if (text) { await a.setDerived(job.note_id, 'ocr', text, undefined, x.id); await more(job.note_id); }
  },
  async doc_text(job, a) {
    const x = await target(job.note_id, job.target);
    if (x.size > 80_000_000) throw new GiveUp('TOO_BIG');
    let text = await readDocument(await app.p.readFile(x.sha256), x.mime, x.name);
    if (!text && x.mime === 'application/pdf' && app.p.ocr) text = (await app.p.ocr(x.sha256, x.mime)).trim();
    if (text) { await a.setDerived(job.note_id, 'doc_text', text, undefined, x.id); await more(job.note_id); }
  },
  suggest: (job, a) => suggestLocally(a, job.note_id),
  ai_enrich: async (job) => { const c = await app.ai.config(); if (!c.on || !c.enrich) throw new NotNow('AI_OFF', 365 * 86_400_000); await viaAi(() => app.ai.enrich(job, langCode())); },
  async transcribe(job) {
    const c = await app.ai.config();
    if (!c.on || !c.transcribe) throw new NotNow('AI_OFF', 365 * 86_400_000);
    const x = await target(job.note_id, job.target);
    if (x.size > 14_000_000) throw new GiveUp('TOO_BIG');
    await viaAi(async () => app.ai.transcribe(job.note_id, x.id, x.mime === 'audio/x-m4a' ? 'audio/mp4' : x.mime, toBase64(await app.p.readFile(x.sha256))));
    await more(job.note_id);
  },
  async embed(job) {
    const e = await embedder();
    if (!e) throw new NotNow('AI_OFF', 365 * 86_400_000);
    if (e.local) await app.mean.index(job.note_id, e); else await viaAi(() => app.mean.index(job.note_id, e));
  },
};

/** Porta nell'archivio ciò che è arrivato dal menu Condividi. L'originale in attesa si toglie solo dopo. */
let importing: Promise<number> | null = null;
export function importInbox(): Promise<number> {
  importing ??= (async () => {
    let n = 0;
    for (const it of await app.p.inbox()) {
      const done = await app.a.setting<string[]>('inbox_done', []);
      if (!done.includes(it.box)) {
        const url = /^\s*https?:\/\/\S+\s*$/.test(it.text);
        const body = [it.text.trim(), it.note.trim()].filter(Boolean).join('\n\n');
        const fresh = !it.id || !(await app.a.note(it.id));
        if (fresh) await app.a.createNote({ ...(it.id ? { id: it.id } : {}), body, title: it.id || (!url && it.subject && it.text && it.subject !== it.text) ? it.subject : null, source_app: it.app, attachments: it.files, created_at: it.at }, { ...ME, source: it.id ? 'diary' : it.app ? `share:${it.app}` : 'share' });
        await app.a.setSetting('inbox_done', [...done, it.box].slice(-50));
        if (!it.id) n++; // una nota chiesta dal Diario non è una condivisione
      }
      await app.p.inboxDone(it.box);
    }
    return n;
  })().finally(() => { importing = null; });
  return importing;
}
export async function imageSize(f: NewAttachment): Promise<NewAttachment> {
  if (!f.mime.startsWith('image/')) return f;
  return new Promise((ok) => {
    const i = new Image();
    i.onload = () => ok({ ...f, width: i.naturalWidth, height: i.naturalHeight });
    i.onerror = () => ok(f);
    i.src = app.p.fileUrl(f.sha256);
  });
}
