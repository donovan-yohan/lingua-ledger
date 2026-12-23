import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5175,
    strictPort: true,
    proxy: Object.fromEntries(['/api', '/auth'].map((path) => [path, 'http://localhost:8787'])),
  },
  test: {
    environment: 'jsdom',
    env: { TZ: 'America/Toronto' },
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      reporter: ['text', 'json', 'html'],
    },
  },
});
