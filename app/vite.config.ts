import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
// La libreria del modello cita anche un motore per schede grafiche che qui non si usa: non deve finire nell'app.
const noSpareEngine = { name: 'no-spare-engine', generateBundle(_: unknown, b: Record<string, unknown>) { for (const k of Object.keys(b)) if (/asyncify.*\.wasm$/.test(k)) delete b[k]; } };
export default defineConfig({
  plugins: [react(), noSpareEngine],
  define: { __VERSION__: JSON.stringify(version) },
  worker: { format: 'es', plugins: () => [noSpareEngine] },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { target: 'chrome111', chunkSizeWarningLimit: 1500 },
  server: { port: 5199, strictPort: true },
});
