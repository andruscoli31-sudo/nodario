import { GiveUp } from '@nodario/core';
import { strFromU8, unzipSync } from 'fflate';

const MAX = 400_000;
/** Le pagine cinesi più vecchie non usano UTF-8: si rispetta la codifica dichiarata. */
export function decode(bytes: Uint8Array, type = ''): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const cs = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try { return new TextDecoder(cs).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
export interface Page { title: string; text: string; image: string | null }

const BLOCK = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|TR|SECTION|ARTICLE|FIGCAPTION|DT|DD|UL|OL|TABLE)$/;
function plain(root: Node): string {
  let s = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) s += n.textContent!.replace(/\s+/g, ' ');
    else if (n.nodeName === 'BR') s += '\n';
    else { const b = BLOCK.test(n.nodeName); if (b) s += '\n'; n.childNodes.forEach(walk); if (b) s += '\n'; }
  };
  walk(root);
  return s.replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Legge la pagina senza eseguirla: niente script, niente richieste, solo testo. */
export async function readPage(html: string, url: string): Promise<Page> {
  const { Readability } = await import('@mozilla/readability');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = (k: string) => doc.querySelector(`meta[property="${k}"],meta[name="${k}"]`)?.getAttribute('content')?.trim() || '';
  const base = doc.createElement('base');
  base.href = url;
  doc.head.prepend(base);
  const image = meta('og:image') || meta('twitter:image');
  const title = meta('og:title') || doc.title.trim();
  const description = meta('og:description') || meta('description');
  const art = new Readability(doc, { charThreshold: 200 }).parse();
  const body = art?.content ? plain(new DOMParser().parseFromString(art.content, 'text/html').body) : '';
  let img: string | null = null;
  try { img = image ? new URL(image, url).href : null; } catch { /* indirizzo non valido */ }
  return { title: title || art?.title || '', text: (body || description).slice(0, MAX), image: img && /^https?:/.test(img) ? img : null };
}

function xmlText(xml: string, para: RegExp, tab?: RegExp): string {
  const s = (tab ? xml.replace(tab, '\t') : xml).replace(para, '\n').replace(/<[^>]+>/g, '');
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(x?)([\da-f]+);/gi, (_, x: string, n: string) => String.fromCodePoint(parseInt(n, x ? 16 : 10) || 32)).replace(/&amp;/g, '&');
}
const num = (s: string) => Number(/(\d+)\D*$/.exec(s)?.[1] ?? 0);

/** Testo dei documenti. Per un PDF scansionato restituisce una stringa vuota: tocca all'OCR. */
export async function readDocument(bytes: Uint8Array, mime: string, name: string): Promise<string> {
  const clean = (s: string) => s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX);
  if (mime === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    const task = pdfjs.getDocument({ data: bytes.slice() });
    const doc = await task.promise.catch((e: Error) => { throw new GiveUp(e.name === 'PasswordException' ? 'PDF_LOCKED' : 'UNREADABLE'); });
    let out = '';
    for (let i = 1; i <= doc.numPages && out.length < MAX; i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      for (const it of c.items) if ('str' in it) out += it.str + (it.hasEOL ? '\n' : '');
      out += '\n\n';
    }
    const pages = doc.numPages;
    await task.destroy();
    return out.replace(/\s/g, '').length < pages * 12 ? '' : clean(out);
  }
  if (/wordprocessingml|presentationml|spreadsheetml|opendocument|epub/.test(mime)) {
    const want = /^word\/(document|footnotes)\.xml$|^ppt\/slides\/slide\d+\.xml$|^ppt\/notesSlides\/.+\.xml$|^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$|^content\.xml$|\.x?html?$/;
    let zip: Record<string, Uint8Array>;
    // Limite anti "zip bomb": un documento non può espandersi senza controllo.
    try { zip = unzipSync(bytes, { filter: (f) => want.test(f.name) && f.originalSize < 40_000_000 }); } catch { throw new GiveUp('UNREADABLE'); }
    const names = Object.keys(zip).sort((a, b) => num(a) - num(b));
    if (names.some((n) => n.startsWith('xl/'))) {
      const shared = zip['xl/sharedStrings.xml'] ? strFromU8(zip['xl/sharedStrings.xml']).split('</si>').map((x) => xmlText(x, /$^/g)) : [];
      return clean(names.filter((n) => n.startsWith('xl/worksheets')).map((n) => strFromU8(zip[n]!).split('</row>').map((r) => [...r.matchAll(/<c([^>]*)>(.*?)<\/c>/gs)].map(([, a, b]) => { const v = xmlText(b!, /$^/g); return /t="s"/.test(a!) ? (shared[Number(v)] ?? '') : v; }).join('\t')).join('\n')).join('\n\n'));
    }
    return clean(names.map((n) => /html?$/.test(n) ? plain(new DOMParser().parseFromString(strFromU8(zip[n]!), 'text/html').body) : xmlText(strFromU8(zip[n]!), /<\/(w:p|a:p|text:p|text:h)>|<w:br\/>/g, /<w:tab\/>|<text:tab\/>/g)).join('\n\n'));
  }
  const raw = decode(bytes);
  return clean(/html/.test(mime) || /\.html?$/i.test(name) ? plain(new DOMParser().parseFromString(raw, 'text/html').body) : raw);
}
