import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { PAPERS } from '../../src/core/paper.js';
import { createAccess } from '../../src/mcp/access.js';
import { createMcpServer } from '../../src/mcp/server.js';
import { Session } from '../../src/session.js';

let folder: string;
let session: Session;
let client: Client;
let site: Server;
let origin: string;
/** The same site under a name that does not count as this computer, because of the dot. */
let refused: string;
let reached: string[] = [];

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
    if (request.headers.host!.startsWith('localhost.')) reached.push(request.url!);
    else if (request.url === '/away') return response.writeHead(302, { location: `${refused}/landed` }).end();
    const pages: Record<string, string> = {
      '/nests': `<iframe src="${refused}/nested"></iframe>`,
      '/moves': `<script>location.href="${refused}/moved"</script>`,
      '/nests-redirect': '<iframe src="/away"></iframe>',
      '/moves-redirect': '<script>location.href="/away"</script>',
    };
    return response.setHeader('content-type', 'text/html').end(`<!doctype html><title>t</title><p>Served</p>${pages[request.url!] ?? ''}`);
  }).listen(0, '127.0.0.1');
  await new Promise((done) => site.once('listening', done));
  const { port } = site.address() as AddressInfo;
  origin = `http://127.0.0.1:${port}`;
  refused = `http://localhost.:${port}`;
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

test('check_print shortens a long list of findings without hiding a rule', async () => {
  const wide = Array.from({ length: 60 }, (_, i) => `<div id="w${i}" style="width:4000px;height:4px;border:1px solid">x</div>`).join('');
  await writeFile(join(folder, 'many.html'), `<!doctype html><title>t</title>${wide}<nav>Menu</nav>`);
  const { text } = await call('check_print', { target: 'many.html' });
  expect(text.match(/^ +error +horizontal-overflow/gm)!.length).toBeLessThan(40);
  expect(text).toContain('fixed-chrome-leak');
  expect(text).toMatch(/\d+ more findings are not listed: \d+ horizontal-overflow\./);
});

test('a page with endless names cannot flood the result', async () => {
  await writeFile(join(folder, 'names.html'), `<!doctype html><title>t</title><nav class="${'a'.repeat(200_000)}">Menu</nav>`);
  const checked = await call('check_print', { target: 'names.html' });
  expect(checked.text).toContain('fixed-chrome-leak');
  expect(checked.text).toMatch(/The patch is \d+ KB, which is too long to show here/);
  const tried = await call('try_css', { target: 'names.html', css: 'nav{display:none}' });
  const missing = await call('check_print', { target: `${'b'.repeat(100_000)}.html` });
  for (const { text } of [checked, tried, missing]) expect(text.length).toBeLessThan(5000);
});

test('try_css says what the CSS clears and what is left', async () => {
  const { isError, text } = await call('try_css', { target: 'invoice.html', css: '@media print{.items tr{break-inside:avoid}}' });
  expect(isError).toBe(false);
  expect(text).toContain('The CSS clears split-element on .items tbody tr.');
  expect(text).toMatch(/warn +background-loss/);
  expect(text).not.toMatch(/error +split-element/);
});

test('try_css reports pages, new problems and lost content', async () => {
  const added = await call('try_css', { target: 'clean.html', css: 'p{height:1500px;border:1px solid}' });
  expect(added.text).toContain('Pages: A4 1 to 2.');
  const hidden = await call('try_css', { target: 'clean.html', css: 'p{display:none}' });
  expect(hidden.text).toContain('It also hides content that printed before: body > p.');
  const wide = await call('try_css', { target: 'clean.html', css: 'p{width:4000px;border:1px solid}' });
  expect(wide.text).toContain('It adds 1 new problem: horizontal-overflow on body > p.');
});

test('a long name does not push the warning about lost content out of the result', async () => {
  const name = 'n'.repeat(3000);
  await writeFile(join(folder, 'long.html'), `<!doctype html><title>t</title><p class="${name}">x</p><p id="b">y</p>`);
  const { text } = await call('try_css', { target: 'long.html', css: `.${name}{width:4000px;border:1px solid}#b{display:none}` });
  expect(text).toContain('It also hides content that printed before: #b.');
  expect(text.length).toBeLessThan(3000);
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

test('a page cannot send the browser to a remote site, and that site is never contacted', async () => {
  reached = [];
  const message = 'moved on to localhost.:';
  const redirected = await call('view_sheet', { target: `${origin}/away` });
  expect(redirected).toMatchObject({ isError: true, image: undefined });
  expect(redirected.text).toContain(message);
  for (const [name, script] of [['leave', 'GO'], ['late', 'onbeforeprint=()=>{GO}']] as const) {
    await writeFile(join(folder, `${name}.html`), `<!doctype html><title>t</title><p>Here</p><script>${script.replace('GO', `location.href="${refused}/"`)}</script>`);
    const scripted = await call('view_sheet', { target: `${name}.html` });
    expect(scripted, name).toMatchObject({ isError: true });
    expect(scripted.text, name).toContain(message);
  }
  expect(reached).toEqual([]);
});

test('a page cannot show a remote site in a frame, and the result says it is missing', async () => {
  reached = [];
  const frame = (url: string) => `<iframe src="${url}" style="width:300px;height:300px"></iframe>`;
  await writeFile(join(folder, 'frames.html'), `<!doctype html><title>t</title>${frame(`${refused}/direct`)}${frame(`${origin}/away`)}${frame(`${origin}/`)}`);
  const { isError, text } = await call('view_sheet', { target: 'frames.html' });
  expect(isError).toBe(false);
  expect(text).toContain('2 frames from other hosts were not loaded');
  expect(reached).toEqual([]);
});

test.each(['nests', 'moves'])('a frame of another site that %s a remote page does not contact it', async (name) => {
  reached = [];
  await writeFile(join(folder, `${name}.html`), `<!doctype html><title>t</title><iframe src="${origin}/${name}"></iframe>`);
  expect((await call('view_sheet', { target: `${name}.html` })).text).toContain('1 frame from another host was not loaded');
  expect(reached).toEqual([]);
});

// Chromium has sent the request by the time printloupe hears of it, so all it can do is keep the result back.
test.each(['nests-redirect', 'moves-redirect'])('a frame of another site cannot show a remote page through a redirect: %s', async (name) => {
  await writeFile(join(folder, `${name}.html`), `<!doctype html><title>t</title><iframe src="${origin}/${name}"></iframe>`);
  const { image, text } = await call('view_sheet', { target: `${name}.html` });
  expect(image).toBeUndefined();
  expect(text).toContain('moved on to localhost.:');
});

test('a popup opens nothing', async () => {
  reached = [];
  const { browser } = session as unknown as { browser: Browser };
  const open = browser.newContext.bind(browser);
  const opened: string[] = [];
  const spy = vi.spyOn(browser, 'newContext').mockImplementation(async (options) => {
    const context = await open(options);
    context.on('response', (response) => opened.push(response.url()));
    context.on('requestfinished', (request) => opened.push(request.url()));
    return context;
  });
  const secret = pathToFileURL(join(folder, '..', 'secret.html')).href;
  await writeFile(join(folder, 'popup.html'), `<!doctype html><title>t</title><p>x</p><script>for(const url of ["${secret}","${refused}/","${origin}/away"])window.open(url)</script>`);
  const { isError } = await call('view_sheet', { target: 'popup.html' });
  spy.mockRestore();
  expect(isError).toBe(false);
  expect(new Set(opened)).toEqual(new Set([pathToFileURL(join(folder, 'popup.html')).href]));
  expect(reached).toEqual([]);
});

test('a cancelled call stops printing', async () => {
  const { browser } = session as unknown as { browser: Browser };
  await writeFile(join(folder, 'endless.html'), '<!doctype html><title>t</title><p>x</p><script>onload=()=>setTimeout(()=>{for(;;);})</script>');
  const cancel = new AbortController();
  const pending = client.callTool({ name: 'check_print', arguments: { target: 'endless.html' } }, { signal: cancel.signal });
  const failed = expect(pending).rejects.toThrow();
  await vi.waitFor(() => expect(browser.contexts()).toHaveLength(1), 5000);
  cancel.abort();
  await failed;
  await vi.waitFor(() => expect(browser.contexts()).toHaveLength(0), 5000);
});

test('a call that is cancelled before its page opens stops as well', async () => {
  const { browser } = session as unknown as { browser: Browser };
  const cancel = new AbortController();
  const target = createAccess({ root: folder, remote: false }).target('endless.html');
  const pending = session.audit(target, { papers: ['a4'], signal: cancel.signal });
  cancel.abort();
  await expect(pending).rejects.toThrow('Stopped printing endless.html.');
  await vi.waitFor(() => expect(browser.contexts()).toHaveLength(0), 5000);
}, 20_000);

test('every paper the CLI knows is offered', async () => {
  const { tools } = await client.listTools();
  const { papers } = tools[0]!.inputSchema.properties as { papers: { items: { enum: string[] } } };
  expect(papers.items.enum).toEqual(Object.keys(PAPERS));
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
