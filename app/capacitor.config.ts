import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // I messaggi del ponte contengono note e chiavi: non devono finire nel registro di Android.
  loggingBehavior: 'none',
  appId: 'app.nodario.android',
  appName: 'Nodario',
  webDir: 'dist',
  // Le richieste di rete passano dal codice nativo solo dove serve (pagine salvate), non per ogni fetch.
  plugins: { CapacitorHttp: { enabled: false }, Keyboard: { resizeOnFullScreen: true } },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: process.env.NODARIO_PROVA === '1' },
};
export default config;
