import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'workbench',
  plugins: [preact()],
  build: { outDir: '../dist/workbench', emptyOutDir: true, assetsInlineLimit: 0 },
  // For "pnpm dev:ui": run "node dist/bin.js demo --no-open" next to it.
  server: { proxy: { '/api': 'http://127.0.0.1:4747' } },
});
