import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createAccess } from '../../src/mcp/access.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { Session } from '../../src/session.js';

let folder: string;
let session: Session;
let client: Client;
let site: Server;
let origin: string;

const connect = async (start: () => Promise<Session>, root: string) => {
  const [near, far] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ access: createAccess({ root, remote: false }), session: start }).connect(far);
  const connected = new Client({ name: 'test', version: '1.0.0' });
  await connected.connect(near);
  return connected;
};

beforeAll(async () => {
  const base = await mkdtemp(join(tmpdir(), 'printloupe mcp '));
  folder = join(base, 'project');
  await mkdir(folder);
  await writeFile(join(base, 'secret.html'), '<body style="margin:0;background:#000">');
  await writeFile(join(base, 'shared.css'), 'p{color:red}');
  await writeFile(join(folder, 'invoice.html'), await readFile('samples/invoice.html'));
  await writeFile(join(folder, 'clean.html'), '<!doctype html><title>t</title><p>Fine</p>');
  site = createServer((request, response) => {
    // With the dot it is a host the server does not know, and still one that answers.
    if (request.url === '/away') return response.writeHead(302, { location: `http://localhost.:${(site.address() as AddressInfo).port}/` }).end();
    return response.setHeader('content-type', 'text/html').end('<!doctype html><title>t</title><p>Served</p>');
  }).listen(0, '127.0.0.1');
  await new Promise((done) => site.once('listening', done));
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  session = await Session.start();
  client = await connect(() => Promise.resolve(session), folder);
});

afterAll(async () => {
  await client.close();
  await session.close();
  site.close();
});

type Block = { type: string; text?: string; data?: string; mimeType?: string };

const call = async (name: string, args: Record<string, unknown>, on = client) => {
  const { content, isError = false } = (await on.callTool({ name, arguments: args })) as { content: Block[]; isError?: boolean };
  const text = content.flatMap((block) => block.text ?? []).join('\n');
  const image = content.find(({ type }) => type === 'image');
  return { isError, text, image, png: image ? Buffer.from(image.data!, 'base64') : null };
};

test('three read-only tools are offered', async () => {
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name)).toEqual(['check_print', 'try_css', 'view_sheet']);
  for (const { annotations, description, inputSchema } of tools) {
    expect(annotations).toMatchObject({ readOnlyHint: true });
    expect(description).toBeTruthy();
    expect(inputSchema.required).toContain('target');
  }
});

test('check_print names the problems, measures them and returns the tested patch', async () => {
  const { isError, text } = await call('check_print', { target: 'invoice.html' });
  expect(isError).toBe(false);
  for (const part of ['invoice.html', 'A4 portrait, default margins: 3 pages', 'trailing-blank-page', '32pt of its 56pt height is on page 1', '2 errors, 2 warnings', 'clears all of them (A4: 3 to 2 pages)', '```css\n@media print']) {
    expect(text).toContain(part);
  }
  expect(text).not.toContain('printloupe inspect');
  expect(text).not.toContain('\u001b');
});

test('check_print passes a clean page on the papers asked for', async () => {
  const { text } = await call('check_print', { target: 'clean.html', papers: ['a4', 'letter'], landscape: true, margins: 'narrow' });
  expect(text).toContain('A4 landscape, narrow margins: 1 page');
  expect(text).toContain('US Letter landscape, narrow margins: 1 page');
  expect(text).toContain('No print problems found.');
  expect(text).not.toContain('```css');
});

test('check_print shortens a very long list of findings', async () => {
  const wide = Array.from({ length: 60 }, (_, i) => `<div id="w${i}" style="width:4000px;height:4px;border:1px solid">x</div>`).join('');
  await writeFile(join(folder, 'many.html'), `<!doctype html><title>t</title>${wide}`);
  const { text } = await call('check_print', { target: 'many.html' });
  expect(text.match(/horizontal-overflow/g)!.length).toBeLessThanOrEqual(30);
  expect(text).toMatch(/\d+ more findings are not listed/);
});

test('try_css says what the CSS clears and what is left', async () => {
  const { isError, text } = await call('try_css', { target: 'invoice.html', css: '@media print{.items tr{break-inside:avoid}}' });
  expect(isError).toBe(false);
  expect(text).toMatch(/Cleared: .*split-element on \.items tbody tr/);
  expect(text).toMatch(/warn +background-loss/);
  expect(text).not.toMatch(/error +split-element/);
});

test('try_css reports pages, new problems and lost content', async () => {
  const added = await call('try_css', { target: 'clean.html', css: 'p{height:1500px;border:1px solid}' });
  expect(added.text).toContain('Pages: A4 1 to 2.');
  const hidden = await call('try_css', { target: 'clean.html', css: 'p{display:none}' });
  expect(hidden.text).toMatch(/Hides content that printed before: body > p/);
  const wide = await call('try_css', { target: 'clean.html', css: 'p{width:4000px;border:1px solid}' });
  expect(wide.text).toMatch(/New problems: horizontal-overflow on body > p/);
});

test('try_css refuses CSS that is empty or too large', async () => {
  expect(await call('try_css', { target: 'clean.html', css: ' ' })).toMatchObject({ isError: true });
  const large = await call('try_css', { target: 'clean.html', css: `/*${'é'.repeat(33_000)}*/` });
  expect(large).toMatchObject({ isError: true });
  expect(large.text).toContain('64 KB');
});

test('view_sheet returns one sheet as a PNG with a caption', async () => {
  const { image, png, text } = await call('view_sheet', { target: 'invoice.html', page: 2 });
  expect(image!.mimeType).toBe('image/png');
  expect(png!.subarray(1, 4).toString()).toBe('PNG');
  expect([png!.readUInt32BE(16), png!.readUInt32BE(20)]).toEqual([1062, 1500]);
  expect(text).toContain('Page 2 of 3');
  expect(text).toContain('A4 portrait');
});

test('view_sheet can leave out backgrounds and apply CSS', async () => {
  const [on, off, styled] = await Promise.all([
    call('view_sheet', { target: 'invoice.html' }),
    call('view_sheet', { target: 'invoice.html', backgrounds: false }),
    call('view_sheet', { target: 'invoice.html', css: '.invoice{display:none}' }),
  ]);
  expect(off.png!.equals(on.png!)).toBe(false);
  expect(styled.text).toContain('Page 1 of 1');
});

test('view_sheet says how many pages there are when asked for one too many', async () => {
  const { isError, text } = await call('view_sheet', { target: 'clean.html', page: 2 });
  expect(isError).toBe(true);
  expect(text).toBe('There is no page 2. This print has 1 page.');
});

test('a page on this computer can be checked by address', async () => {
  expect((await call('check_print', { target: `${origin}/` })).text).toContain('No print problems found.');
});

test('targets outside the root and remote pages are refused', async () => {
  const file = await call('check_print', { target: '../secret.html' });
  expect(file).toMatchObject({ isError: true });
  expect(file.text).toContain('--root');
  const url = await call('check_print', { target: 'https://example.com/' });
  expect(url).toMatchObject({ isError: true });
  expect(url.text).toContain('--allow-remote');
});

test('a page cannot show files outside the root, and the result says they are missing', async () => {
  const secret = pathToFileURL(join(folder, '..', 'secret.html')).href;
  await writeFile(join(folder, 'frame.html'), `<!doctype html><title>t</title><link rel="stylesheet" href="../shared.css"><iframe src="${secret}" style="width:600px;height:800px;border:0"></iframe>`);
  const { text } = await call('view_sheet', { target: 'frame.html' });
  expect(text).toContain(' 0% ink');
  expect(text).toContain('2 local files outside the allowed folder were not loaded');
  // Without the limits the same page prints the black frame.
  const free = await session.audit({ url: pathToFileURL(join(folder, 'frame.html')).href, label: 'f', shown: 'f', file: null }, { papers: ['a4'] });
  expect(free.renders[0]!.inspection.sheets[0]!.inkPercent).toBeGreaterThan(20);
});

test('a page cannot send the browser to a remote site', async () => {
  const redirected = await call('view_sheet', { target: `${origin}/away` });
  expect(redirected).toMatchObject({ isError: true, image: undefined });
  expect(redirected.text).toContain('may not be opened');
  await writeFile(join(folder, 'leave.html'), '<!doctype html><title>t</title><p>Here</p><script>location.href="http://192.0.2.1/"</script>');
  const scripted = await call('view_sheet', { target: 'leave.html' });
  expect(scripted).toMatchObject({ isError: true, text: 'leave.html moved on to 192.0.2.1, which may not be opened.' });
});

test('arguments that do not fit the schema come back as an error the model can read', async () => {
  const { isError, text } = await call('check_print', { target: 'clean.html', papers: ['a5'] });
  expect(isError).toBe(true);
  expect(text).toContain('papers');
});

test('a browser that does not start is reported and tried again on the next call', async () => {
  let starts = 0;
  const flaky = await connect(() => (++starts === 1 ? Promise.reject(new Error("spawn failed '/home/jo/chrome'")) : Promise.resolve(session)), folder);
  const first = await call('check_print', { target: 'clean.html' }, flaky);
  expect(first).toMatchObject({ isError: true, text: "spawn failed 'chrome'" });
  expect((await call('check_print', { target: 'clean.html' }, flaky)).isError).toBe(false);
  await flaky.close();
});
