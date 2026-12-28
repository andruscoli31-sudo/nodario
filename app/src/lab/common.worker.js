/* oxlint-disable no-unused-vars -- queste funzioni le usano gli altri operai: i file si uniscono all'avvio */
// Comune agli operai: raccoglie ciò che il codice scrive e lo manda a pezzi, senza farsi sommergere.
const MAX_OUT = 20000;
let outId = 0, outBuf = '', outLen = 0, outCut = false, outAt = 0, outMute = false, outAside = '';
const flush = () => { if (outBuf) { postMessage({ id: outId, out: outBuf }); outBuf = ''; } outAt = performance.now(); };
const write = (s) => {
  if (outMute) { if (outAside.length < 2000) outAside += s; return; }
  if (outCut || !s) return;
  if (outLen + s.length > MAX_OUT) { s = s.slice(0, MAX_OUT - outLen); outCut = true; }
  outLen += s.length; outBuf += s;
  if (outCut || outBuf.length > 4000 || performance.now() - outAt > 60) flush();
};
const begin = (id) => { outId = id; outBuf = ''; outLen = 0; outCut = false; outMute = false; outAside = ''; outAt = performance.now(); postMessage({ id, start: true }); return performance.now(); };
const finish = (t0, r) => { flush(); postMessage({ id: outId, done: { ms: performance.now() - t0, cut: outCut, ...r } }); };
const short = (s, n = 400) => { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s; };
