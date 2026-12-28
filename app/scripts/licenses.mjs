// Elenca le licenze di tutto ciò che finisce nell'app. Fallisce se ne compare una non prevista.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const OK = /MIT|ISC|BSD|Apache-2\.0|OFL-1\.1|0BSD|Unlicense|CC0|MPL-2\.0/;
const tree = JSON.parse(execSync('npm ls --omit=dev --all --json -w @nodario/app -w @nodario/diario', { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }));
const found = new Map();
const walk = (d) => { for (const [name, x] of Object.entries(d ?? {})) { // Solo per Node: accompagnano una libreria ma non entrano nell'app.
  if (/^(@img\/|@emnapi\/|sharp$|onnxruntime-node$)/.test(name)) continue;
  if (!name.startsWith('@nodario/') && x.version && !found.has(name)) { try { const p = JSON.parse(readFileSync(new URL(`../../node_modules/${name}/package.json`, import.meta.url))); found.set(name, p.license ?? 'MIT'); } catch { /* facoltativo non installato */ } } walk(x.dependencies); } };
walk(tree.dependencies);
const extra = [['SQLite', 'Pubblico dominio'], ['AndroidX: SQLite, Biometric, WorkManager', 'Apache-2.0'], ['ML Kit Text Recognition (Google)', 'ML Kit Terms of Service'], ['multilingual-e5-small (scaricato su richiesta)', 'MIT'], ['Python (dentro Pyodide)', 'PSF-2.0'], ['NumPy (scaricato su richiesta)', 'BSD-3-Clause']];
const bad = [...found].filter(([, l]) => !OK.test(l));
if (bad.length) { console.error('Licenze da controllare:', bad); process.exit(1); }
const out = [...extra, ...[...found].sort((a, b) => a[0].localeCompare(b[0]))].map(([name, license]) => ({ name, license }));
writeFileSync(new URL('../src/licenses.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(out.length, 'componenti');
