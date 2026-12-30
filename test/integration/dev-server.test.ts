import { createServer, type ProxyOptions, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SAMPLES } from '../../src/samples.js';
import { startWorkbench, type Workbench } from '../../src/server/server.js';
import { Session } from '../../src/session.js';
import config from '../../vite.config.js';

let session: Session;
let bench: Workbench;
let vite: ViteDevServer;
let dev: string;
beforeAll(async () => {
  session = await Session.start();
  bench = await startWorkbench({ session, documents: SAMPLES, initial: { papers: ['a4'], orientation: 'portrait', margins: 'default' }, port: 0, watch: false });
  const proxy = config.server!.proxy!['/api'];
  const options: ProxyOptions = typeof proxy === 'string' ? { target: proxy, changeOrigin: true } : proxy!;
  vite = await createServer({
    configFile: false,
    root: 'workbench',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, ws: false, watch: null, proxy: { '/api': { ...options, target: bench.url } } },
  });
  await vite.listen();
  const address = vite.httpServer!.address();
  if (!address || typeof address === 'string') throw new Error('Vite has no port.');
  dev = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  await vite.close();
  await bench.close();
  await session.close();
});

/** Sends what a browser sends for a fetch from the given origin. */
const post = (path: string, origin: string, site = 'same-origin', body = '') =>
  fetch(dev + path, { method: 'POST', body, headers: { origin, 'sec-fetch-site': site, 'sec-fetch-mode': 'cors' } }).then(({ status }) => status);

test('the workbench served by "pnpm dev:ui" can preview a patch and render again', async () => {
  expect(await post('/api/preview?doc=invoice&papers=a4', dev, 'same-origin', '{"without":[]}')).toBe(200);
  expect(await post('/api/preview?doc=invoice&papers=a4', dev, 'same-origin', '{"css":"p{color:red}"}')).toBe(200);
  expect(await post('/api/refresh', dev)).toBe(200);
});

test('the dev server does not vouch for other sites', async () => {
  expect(await post('/api/refresh', 'http://evil.example')).toBe(403);
  expect(await post('/api/refresh', 'http://evil.example', 'cross-site')).toBe(403);
  expect(await post('/api/refresh', dev, 'cross-site')).toBe(403);
  expect(await post('/api/preview?doc=invoice&papers=a4', 'http://evil.example', 'cross-site', '{"css":"p{color:red}"}')).toBe(403);
});
