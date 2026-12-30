import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Preview, View, WorkbenchState } from '../../src/core/api.js';
import { resolveTarget } from '../../src/core/target.js';
import { startWorkbench, type Workbench } from '../../src/server/server.js';
import { Session } from '../../src/session.js';

let session: Session;
let bench: Workbench;
let folder: string;
const page = (body: string, css = 'site.css') => `<!doctype html><title>t</title><link rel="stylesheet" href="${css}">${body}`;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'printloupe-server-'));
  await mkdir(join(folder, 'static', 'assets'), { recursive: true });
  await writeFile(join(folder, 'static', 'index.html'), '<title>workbench</title>');
  await writeFile(join(folder, 'static', 'assets', 'app.js'), 'export {}');
  await writeFile(join(folder, 'secret.txt'), 'secret');
  await writeFile(join(folder, 'site.css'), 'main{min-height:100vh;border:1px solid}');
  await writeFile(join(folder, 'a.html'), page('<nav class="n">Menu</nav><main class="m">x</main>'));
  session = await Session.start();
  bench = await startWorkbench({
    session,
    documents: [{ slug: 'a', title: 'a.html', summary: '', target: resolveTarget(join(folder, 'a.html')) }],
    initial: { papers: ['a4'], orientation: 'portrait', margins: 'default' },
    port: 0,
    watch: true,
    staticDir: join(folder, 'static'),
  });
});
afterAll(async () => {
  await bench.close();
  await session.close();
});

const get = (path: string) => fetch(new URL(path, bench.url));
const preview = (path: string, body: string) => fetch(new URL(path, bench.url), { method: 'POST', body });
const json = async <T>(path: string) => (await get(path)).json() as Promise<T>;
const raw = (path: string, headers = {}, method = 'GET') =>
  new Promise<number>((done, fail) => {
    const { hostname, port } = new URL(bench.url);
    request({ hostname, port, path, method, headers }, (response) => {
      response.resume();
      done(response.statusCode!);
    }).on('error', fail).end();
  });

test('serves the page, its assets and the state', async () => {
  expect(await (await get('/')).text()).toContain('workbench');
  expect((await get('/assets/app.js')).headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  expect(await json<WorkbenchState>('/api/state')).toMatchObject({ version: '0.1.0', watching: true, documents: [{ slug: 'a', title: 'a.html' }] });
});

test('a view leads to real page images and PDFs, with and without backgrounds', async () => {
  const view = await json<View>('/api/view?doc=a&papers=a4,letter&orientation=landscape');
  expect(view.papers.map((p) => [p.setup.paper, p.setup.orientation])).toEqual([['a4', 'landscape'], ['letter', 'landscape']]);
  const image = await get(`/api/render/${view.id}/a4/1.png?bg=off&scale=1`);
  expect(image.headers.get('content-type')).toBe('image/png');
  const png = Buffer.from(await image.arrayBuffer());
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([842, 596]);
  const pdf = await get(`/api/render/${view.id}/letter.pdf?bg=on`);
  expect(pdf.headers.get('content-disposition')).toBe('attachment; filename="a-letter.pdf"');
  expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('a preview renders every fix, or all but the ones left out', async () => {
  const without = async (...ids: string[]) => (await (await preview('/api/preview?doc=a&papers=a4', JSON.stringify({ without: ids }))).json()) as Preview;
  const all = await without();
  expect(all.fixes.map((f) => f.id)).toEqual(['trailing-blank-page:.m', 'fixed-chrome-leak:.n']);
  expect(all.papers[0]!.findings).toEqual([]);
  expect(all.papers[0]!.sheets).toHaveLength(1);
  const one = await without('trailing-blank-page:.m');
  expect(one.enabled).toEqual(['fixed-chrome-leak:.n']);
  expect(one.css).not.toContain('.m');
  expect(one.papers[0]!.sheets).toHaveLength(2);
  const none = await without('trailing-blank-page:.m', 'fixed-chrome-leak:.n');
  expect(none.css).toBe('');
});

const custom = async (body: object, query = 'doc=a&papers=a4') => {
  const response = await preview(`/api/preview?${query}`, JSON.stringify(body));
  expect(response.status).toBe(200);
  return (await response.json()) as Preview;
};

test('a preview prints CSS written by hand and audits it like a generated patch', async () => {
  const css = '@media print { .m { min-height: 0 !important } .n { display: none } }';
  const result = await custom({ css });
  expect(result).toMatchObject({ css, custom: true, enabled: [], hidden: [], unreadable: [] });
  expect(result.fixes.map((f) => f.id)).toEqual(['trailing-blank-page:.m', 'fixed-chrome-leak:.n']);
  expect(result.papers[0]!.findings).toEqual([]);
  expect(result.papers[0]!.sheets).toHaveLength(1);
  expect((await custom({ css })).id).toBe(result.id);

  const generated = await custom({ without: [] });
  expect(generated.custom).toBe(false);
  expect(generated.css).not.toBe(css);
  expect((await custom({})).id).toBe(generated.id);
});

test('CSS written by hand that hides content or makes it unreadable is reported', async () => {
  const file = join(folder, 'losses.html');
  await writeFile(file, '<!doctype html><title>t</title><p class="total">TOTAL 900</p><p class="note">Note</p>');
  const documents = [{ slug: 'l', title: 'l', summary: '', target: resolveTarget(file) }];
  const other = await startWorkbench({ session, documents, initial: { papers: ['a4'], orientation: 'portrait', margins: 'default' }, port: 0, watch: false });
  const body = JSON.stringify({ css: '.total { display: none } .note { color: #eee }' });
  const result = (await (await fetch(new URL('/api/preview?doc=l&papers=a4', other.url), { method: 'POST', body })).json()) as Preview;
  await other.close();
  expect(result.fixes).toEqual([]);
  expect(result.hidden).toEqual([{ paper: 'a4', selector: '.total', text: 'TOTAL 900' }]);
  expect(result.unreadable).toEqual([{ paper: 'a4', selector: '.note', text: 'Note' }]);
});

test('CSS written by hand changes the PDF to download and never the source', async () => {
  const source = await readFile(join(folder, 'a.html'), 'utf8');
  const result = await custom({ css: '@media print { .m { break-before: page; min-height: 250vh } }' });
  const pdf = Buffer.from(await (await get(`/api/render/${result.id}/a4.pdf?bg=on`)).arrayBuffer());
  expect(session.engine.pageSizes(pdf)).toHaveLength(result.papers[0]!.sheets.length);
  expect(result.papers[0]!.sheets.length).toBeGreaterThan(2);
  expect(await readFile(join(folder, 'a.html'), 'utf8')).toBe(source);
});

test('no CSS at all previews the page as it is', async () => {
  const { id } = await json<View>('/api/view?doc=a&papers=a4');
  expect(await custom({ css: ' \n' })).toMatchObject({ id, custom: true, hidden: [], unreadable: [] });
});

test('CSS written by hand may take 64 KB, counted in bytes', async () => {
  const status = async (css: string) => (await preview('/api/preview?doc=a&papers=a4', JSON.stringify({ css }))).status;
  expect(await status(`/*${'x'.repeat(65_532)}*/`)).toBe(200);
  expect(await status(`/*${'x'.repeat(65_533)}*/`)).toBe(413);
  expect(await status(`/*${'\u20ac'.repeat(22_000)}*/`)).toBe(413);
});

test('the guards against other sites cover previews with CSS', async () => {
  const path = '/api/preview?doc=a&papers=a4';
  expect(await raw(path, { host: 'evil.example' }, 'POST')).toBe(403);
  expect(await raw(path, { origin: 'http://evil.example' }, 'POST')).toBe(403);
  expect(await raw(path, { 'sec-fetch-site': 'cross-site' }, 'POST')).toBe(403);
});

test('hundreds of long selectors can be left out of a preview', async () => {
  const ids = Array.from({ length: 1000 }, (_, i) => `split-element:body > div:nth-of-type(${i}) > section > article`);
  expect((await preview('/api/preview?doc=a&papers=a4', JSON.stringify({ without: ids }))).status).toBe(200);
});

test('a preview request that makes no sense is refused', async () => {
  for (const [body, status] of [['', 400], ['{"without":"x"}', 400], ['[1]', 400], ['null', 400], ['"x"', 400], ['{"without":null}', 400], ['{"without":[1]}', 400], ['{"css":null}', 400], ['{"css":["a"]}', 400], ['{"css":"","without":"x"}', 400], [' '.repeat(2_000_000), 413]] as const) {
    expect((await preview('/api/preview?doc=a&papers=a4', body)).status).toBe(status);
  }
});

test('bad requests get a status and a sentence', async () => {
  for (const [path, status] of [
    ['/api/view?doc=zzz&papers=a4', 404],
    ['/api/view?doc=a&papers=a9', 400],
    ['/api/view?doc=a&papers=a4&orientation=up', 400],
    ['/api/render/zzz/a4/1.png', 404],
    ['/api/nope', 404],
  ] as const) {
    const response = await get(path);
    expect([path, response.status]).toEqual([path, status]);
    expect(((await response.json()) as { error: string }).error).toMatch(/\.$/);
  }
  const { id } = await json<View>('/api/view?doc=a&papers=a4');
  expect((await get(`/api/render/${id}/a4/99.png`)).status).toBe(404);
  expect((await get(`/api/render/${id}/a4/1.png?scale=50`)).status).toBe(400);
});

test('refuses other hosts, other origins and paths outside the static folder', async () => {
  expect(await raw('/api/state', { host: 'evil.example' })).toBe(403);
  expect(await raw('/api/refresh', { origin: 'http://evil.example' }, 'POST')).toBe(403);
  expect(await raw('/../secret.txt')).toBe(404);
  expect(await raw('/%2e%2e%2fsecret.txt')).toBe(404);
  expect(await raw('/assets/..%5c..%5csecret.txt')).toBe(404);
});

test('another site cannot make printloupe render, but a link to the workbench opens', async () => {
  const from = { 'sec-fetch-site': 'cross-site' };
  expect(await raw('/api/view?doc=a&papers=a4', from)).toBe(403);
  expect(await raw('/api/state', { ...from, 'sec-fetch-mode': 'navigate' })).toBe(403);
  expect(await raw('/assets/app.js', { ...from, 'sec-fetch-mode': 'no-cors' })).toBe(403);
  expect(await raw('/', { ...from, 'sec-fetch-mode': 'navigate' })).toBe(200);
  expect(await raw('/api/state', { 'sec-fetch-site': 'same-origin' })).toBe(200);
});

test('an address that cannot be decoded is a bad request', async () => {
  expect(await raw('/%')).toBe(400);
  expect(await raw('//')).toBe(400);
});

test('editing a stylesheet the page uses announces a reload and changes the next view', async () => {
  const before = await json<View>('/api/view?doc=a&papers=a4');
  expect(before.papers[0]!.sheets).toHaveLength(2);
  const events = (await get('/api/events')).body!.pipeThrough(new TextDecoderStream()).getReader();
  await events.read();
  await writeFile(join(folder, 'site.css'), 'main{border:1px solid}');
  expect((await events.read()).value).toContain('event: reload');
  const after = await json<View>('/api/view?doc=a&papers=a4');
  expect(after.id).not.toBe(before.id);
  expect(after.papers[0]!.sheets).toHaveLength(1);
  await events.cancel();
});

test('watching a page that links to a folder that does not exist still works', async () => {
  const file = join(folder, 'missing.html');
  await writeFile(file, page('<p>x</p>', '/printloupe-no-such-folder/app.css'));
  const documents = [{ slug: 'm', title: 'm', summary: '', target: resolveTarget(file) }];
  const other = await startWorkbench({ session, documents, initial: { papers: ['a4'], orientation: 'portrait', margins: 'default' }, port: 0, watch: true });
  const view = await fetch(new URL('/api/view?doc=m&papers=a4', other.url));
  expect([view.status, ((await view.json()) as View).papers?.length]).toEqual([200, 1]);
  const events = (await fetch(new URL('/api/events', other.url))).body!.pipeThrough(new TextDecoderStream()).getReader();
  await events.read();
  await writeFile(file, page('<p>changed</p>'));
  expect((await events.read()).value).toContain('event: reload');
  await events.cancel();
  await other.close();
});

// Windows and macOS open a file whatever the case of its name, and report the name on disk when it changes.
test.skipIf(process.platform === 'linux')('a stylesheet linked in another case is watched too', async () => {
  const file = join(folder, 'case.html');
  await writeFile(join(folder, 'print.css'), 'p{color:red}');
  await writeFile(file, page('<p>x</p>', 'PRINT.CSS'));
  const documents = [{ slug: 'c', title: 'c', summary: '', target: resolveTarget(file) }];
  const other = await startWorkbench({ session, documents, initial: { papers: ['a4'], orientation: 'portrait', margins: 'default' }, port: 0, watch: true });
  await (await fetch(new URL('/api/view?doc=c&papers=a4', other.url))).json();
  const events = (await fetch(new URL('/api/events', other.url))).body!.pipeThrough(new TextDecoderStream()).getReader();
  await events.read();
  await writeFile(join(folder, 'print.css'), 'p{color:blue}');
  const next = await Promise.race([events.read(), new Promise<null>((done) => setTimeout(done, 3000, null))]);
  await events.cancel();
  await other.close();
  expect(next?.value).toContain('event: reload');
});

test('a taken port is an error when asked for, and skipped otherwise', async () => {
  const blocker = createServer().listen(0, '127.0.0.1');
  await new Promise((done) => blocker.once('listening', done));
  const { port } = blocker.address() as AddressInfo;
  const options = { session, documents: [], initial: { papers: ['a4' as const], orientation: 'portrait' as const, margins: 'default' as const }, watch: false, staticDir: join(folder, 'static') };
  await expect(startWorkbench({ ...options, port })).rejects.toThrow(`Port ${port} is already in use`);
  const other = await startWorkbench({ ...options, port: null, firstPort: port });
  expect(Number(new URL(other.url).port)).toBeGreaterThan(port);
  await other.close();
  blocker.close();
});
