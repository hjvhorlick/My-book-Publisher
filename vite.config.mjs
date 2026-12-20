import { defineConfig, defaultExclude } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { offlineWorkerPlugin } from './scripts/offline-worker-plugin.mjs';

export default defineConfig({
  plugins: [react(), offlineWorkerPlugin()],
  build: {
    copyPublicDir: false,
    sourcemap: false
  },
  server: {
    host: '0.0.0.0',
    allowedHosts: true
  },
  test: {
    // Arena scratch harnesses can use other runners; they are not app tests.
    exclude: [...defaultExclude, '**/.arena/**']
  }
});
