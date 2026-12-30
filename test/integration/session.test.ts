import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { resolveTarget } from '../../src/core/target.js';
import { buildPatch } from '../../src/patch.js';
import { Session } from '../../src/session.js';

let session: Session;
let folder: string;
beforeAll(async () => {
  [session, folder] = await Promise.all([Session.start(), mkdtemp(join(tmpdir(), 'printloupe-session-'))]);
});
afterAll(() => session.close());

const page = async (body: string) => {
  const file = join(folder, `${Math.random().toString(36).slice(2)}.html`);
  await writeFile(file, `<!doctype html><title>t</title><style>body{margin:0;font:16px/20px sans-serif}p,h2{margin:0}</style>${body}`);
  return resolveTarget(file);
};
const spacer = (px: number) => `<div style="height:${px}px"></div>`;
const check = async (body: string) => session.check(await page(body), { papers: ['a4'] });

test.each([
  ['trailing-blank-page', '<main class="m" style="min-height:100vh;border:1px solid">x</main><footer></footer>'],
  ['trailing-blank-page', '<section class="s" style="break-after:page">x</section><footer></footer>'],
  ['horizontal-overflow', '<div class="wide" style="width:900px">x</div>'],
  ['horizontal-overflow', '<table class="t"><tr><td style="white-space:nowrap">' + 'word '.repeat(200) + '</td></tr></table>'],
  ['horizontal-overflow', '<div class="scroll" style="overflow:auto"><table class="t" style="width:1400px"><tr><td>a</td><td>b</td></tr></table></div>'],
  ['horizontal-overflow', '<p>In place</p><div class="far" style="position:absolute;left:1800px;width:100px">Total 900</div>'],
  ['split-element', `${spacer(1000)}<div class="card" style="border:1px solid">a<br>b<br>c<br>d</div>`],
  ['orphan-heading', `${spacer(1020)}<h2>Title</h2>${'<p>text</p>'.repeat(9)}`],
  ['missing-thead-repeat', `<style>thead{display:table-row-group}</style><table class="t"><thead><tr><th>h</th></tr></thead><tbody>${'<tr><td>x</td></tr>'.repeat(80)}</tbody></table>`],
  ['background-loss', '<span class="b" style="background:#0a7d38;color:#fff;padding:9px 30px">Paid</span>'],
  ['fixed-chrome-leak', '<nav class="n">Menu</nav><p>x</p>'],
  ['dark-ink-bomb', '<style>body{background:#0b1020;color:#eee}</style><p>x</p>'],
  ['dark-ink-bomb', '<style>body{background:linear-gradient(#0b1020,rgb(20 30 60));color:#e6e9f2}</style><p>x</p>'],
  ['trailing-blank-page', `<style>.sheet{break-after:page}</style>${`<section class="sheet">${'x<br>'.repeat(9)}</section>`.repeat(3)}<footer></footer>`],
  ['trailing-blank-page', '<div class="box" style="height:500px">Total 900</div><div class="box" style="height:560px"></div>'],
  ['trailing-blank-page', `${spacer(1019)}<section class="part" style="padding-bottom:40px">x</section>`],
  ['fixed-chrome-leak', '<header style="position:sticky;top:0">Site</header><article><header>INVOICE 42</header><p>x</p></article>'],
  ['fixed-chrome-leak', '<p>x</p><button class="chat" style="position:fixed;bottom:0;right:0">Chat</button>'],
])('the patch for %s clears the finding when Chromium renders it', async (rule, body) => {
  const result = await check(body);
  const finding = result.papers[0]!.findings.find((f) => f.rule === rule);
  expect(finding, `expected a ${rule} finding`).toBeDefined();
  expect(finding!.fix).not.toBeNull();
  expect(result.patch).toMatchObject({ remaining: [], introduced: [], hidden: [], unreadable: [] });
});

test('Chromium keeps its sandbox unless told otherwise', async () => {
  const flags = async (from: Session) => {
    const cdp = await from['browser'].newBrowserCDPSession();
    return (await cdp.send('SystemInfo.getInfo')).commandLine;
  };
  expect(await flags(session)).not.toContain('--no-sandbox');
  const open = await Session.start({ sandbox: false });
  expect(await flags(open)).toContain('--no-sandbox');
  await open.close();
  vi.stubEnv('PRINTLOUPE_NO_SANDBOX', '1');
  const container = await Session.start();
  vi.unstubAllEnvs();
  expect(await flags(container)).toContain('--no-sandbox');
  await container.close();
});

test('reports page counts before and after the patch', async () => {
  const result = await check('<main style="min-height:100vh;border:1px solid">x</main>');
  expect(result.patch!.pages).toEqual([{ paper: 'a4', before: 2, after: 1 }]);
});

test('a clean page has no findings and no patch', async () => {
  const result = await check('<p>All good</p>');
  expect(result.summary).toEqual({ error: 0, warn: 0, info: 0 });
  expect(result.patch).toBeNull();
});

test('a page that fits A4 but spills on Letter is a cross-paper warning with a working fix', async () => {
  const target = await page(`<div class="resume" style="padding:1px">${'<p>line of a resume</p>'.repeat(51)}</div>`);
  const result = await session.check(target, { papers: ['a4', 'letter', 'thermal'] });
  expect(result.papers.map((p) => p.sheets.length).slice(0, 2)).toEqual([1, 2]);
  expect(result.crossPaper).toHaveLength(1);
  expect(result.crossPaper[0]).toMatchObject({ rule: 'paper-size-parity', severity: 'warn', message: '1 page on A4 but 2 on US Letter' });
  expect(result.crossPaper[0]!.fix).toEqual([{ selector: 'body', declarations: { zoom: expect.stringMatching(/^0\.9\d$/) } }]);
  expect(result.patch!.remaining).not.toContain('paper-size-parity:body');
  expect(result.patch!.pages.find((p) => p.paper === 'letter')).toEqual({ paper: 'letter', before: 2, after: 1 });
});

test('long documents that differ by a page are only informational', async () => {
  const target = await page('<p>line</p>'.repeat(150));
  const result = await session.check(target, { papers: ['a4', 'letter'] });
  expect(result.crossPaper[0]).toMatchObject({ severity: 'info', fix: null });
});

test('a patch that pushes a heading onto a page break fixes that too', async () => {
  const body = `${spacer(960)}<div class="card" style="border:1px solid">a<br>b<br>c<br>d<br>e</div>${spacer(907)}<h2 class="late">Late</h2><p>${'x<br>'.repeat(9)}</p>`;
  const result = await check(body);
  expect(result.papers[0]!.findings.map((f) => f.id)).toEqual(['split-element:.card']);
  expect(result.patch!.followUps.map((f) => f.id)).toEqual(['orphan-heading:.late']);
  expect(result.patch!.css).toContain('.late');
  expect(result.patch!.remaining).toEqual([]);
});

test('a problem that only the patch causes is reported as introduced', async () => {
  const rows = `<tr><td>${'word '.repeat(60)}</td></tr>`.repeat(40);
  const { patch } = await check(`<div class="wrap" style="overflow:auto"><table class="t" style="white-space:nowrap">${rows}</table></div>`);
  expect(patch!.remaining).toEqual(['missing-thead-repeat:.t']);
  expect(patch!.introduced.map((f) => [f.id, f.fix])).toEqual([['missing-thead-repeat:.t', null]]);
});

test('hiding leaked chrome keeps the content next to it', async () => {
  const { patch } = await check('<aside class="card toc" style="position:sticky;top:0">Contents</aside><div class="card">TOTAL</div>');
  expect(patch).toMatchObject({ remaining: [], introduced: [], hidden: [] });
});

test('content that disappears because of the patch is reported', async () => {
  const layout = '<style>.page{display:flex}.main{flex:1;container-type:inline-size}@container (min-width:600px){.total{display:none}}</style>';
  const body = `${layout}<div class="page"><nav class="side" style="width:300px">Menu</nav><div class="main"><p class="total">TOTAL 900</p><p>x</p></div></div>`;
  const { patch } = await check(body);
  expect(patch!.css).toContain('.side');
  expect(patch!.hidden).toEqual([{ paper: 'a4', selector: '.total', text: 'TOTAL 900' }]);
});

test('the patch leaves the page break after a cover heading alone', async () => {
  const { papers, patch } = await check('<style>h1{break-after:page}</style><nav class="n">Menu</nav><h1>Annual report</h1><p>Text</p>');
  expect(papers[0]!.sheets).toHaveLength(2);
  expect(patch!.pages).toEqual([{ paper: 'a4', before: 2, after: 2 }]);
});

test('a patch built from chosen fixes leaves the other findings alone', async () => {
  const target = await page('<nav class="n">Menu</nav><main class="m" style="min-height:100vh;border:1px solid">x</main>');
  const request = { papers: ['a4' as const] };
  const [before] = (await session.audit(target, request)).renders;
  expect(before!.inspection.findings.map((f) => f.id)).toEqual(['trailing-blank-page:.m', 'fixed-chrome-leak:.n']);
  const css = buildPatch(before!.inspection.findings, ['fixed-chrome-leak:.n']);
  const [after] = (await session.audit(target, request, css)).renders;
  expect(after!.inspection.findings.map((f) => f.id)).toEqual(['trailing-blank-page:.m']);
});
