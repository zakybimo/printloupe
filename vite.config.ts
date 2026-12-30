import preact from '@preact/preset-vite';
import { defineConfig, type ProxyOptions } from 'vite';

const api: ProxyOptions = {
  target: 'http://127.0.0.1:4747',
  changeOrigin: true,
  configure(proxy, { target }) {
    proxy.on('proxyReq', (outgoing, request) => {
      // printloupe refuses other origins. Only a request from this dev server's own page may pass as one of its own.
      if (request.headers.origin === `http://${request.headers.host}`) outgoing.setHeader('origin', new URL(String(target)).origin);
    });
  },
};

export default defineConfig({
  root: 'workbench',
  plugins: [preact()],
  build: { outDir: '../dist/workbench', emptyOutDir: true, assetsInlineLimit: 0 },
  // For "pnpm dev:ui": run "node dist/bin.js demo --no-open" next to it.
  server: { proxy: { '/api': api } },
});
