import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.nodario.android',
  appName: 'Nodario',
  webDir: 'dist',
  // Le richieste di rete passano dal codice nativo solo dove serve (pagine salvate), non per ogni fetch.
  plugins: { CapacitorHttp: { enabled: false }, Keyboard: { resizeOnFullScreen: true } },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
};
export default config;
