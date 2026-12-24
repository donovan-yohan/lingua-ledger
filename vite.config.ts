import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** Lists what the app needs to open, for the worker that keeps it on the device. See src/offline.js. */
const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      // Fonts for Japanese and Chinese run to hundreds of files, so those are kept as they are used.
      const files = Object.keys(bundle).filter((name) => /\.(js|css)$|quicksand-latin-.*\.woff2$/.test(name)).sort();
      const hash = createHash('sha256').update(files.join());
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw new Error('The offline copy needs index.html.');
      hash.update(page.source);
      const worker = readFileSync('src/offline.js', 'utf8');
      const version = hash.update(worker).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset', fileName: 'offline.js',
        source: worker.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files.map((name) => `/${name}`))),
      });
    },
  },
});

export default defineConfig({
  plugins: [react(), offline()],
  server: {
    port: 5175,
    strictPort: true,
    proxy: Object.fromEntries(['/api', '/auth'].map((path) => [path, 'http://localhost:8787'])),
  },
  test: {
    environment: './tests/screensEnvironment.ts',
    env: { TZ: 'America/Toronto' },
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      reporter: ['text', 'json', 'html'],
    },
  },
});
