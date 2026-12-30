import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { resolveTarget } from '../../src/core/target.js';
import { describePatch } from '../../src/report/shared.js';
import { lossesBetween, Session } from '../../src/session.js';

// Text that is in no text node of the page: form values, generated content, SVG labels and pictures.

let session: Session;
let folder: string;
beforeAll(async () => {
  [session, folder] = await Promise.all([Session.start(), mkdtemp(join(tmpdir(), 'printloupe-drawn-'))]);
});
afterAll(() => session.close());

const DARK = 'body{margin:0;font:16px/20px sans-serif;background:#0f172a;color:#e2e8f0}';
const request = { papers: ['a4' as const] };
const save = async (body: string) => {
  const file = join(folder, `${Math.random().toString(36).slice(2)}.html`);
  await writeFile(file, `<!doctype html><meta charset="utf-8"><title>t</title><style>${DARK}</style><h1>Report</h1>${body}`);
  return resolveTarget(file);
};
const canvas = (draw: string) => `<canvas class="t" width="300" height="60"></canvas><script>const g = document.querySelector('canvas').getContext('2d'); g.font = '20px sans-serif'; ${draw}</script>`;
const svg = (inside: string) => `<svg class="t" width="300" height="80" font-size="20">${inside}</svg>`;
const picture = (inside: string) => `<img class="t" width="300" height="80" alt="" src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80" font-size="20">${inside}</svg>`)}">`;

/** Turns the page white behind the back of the audit, and reports what that costs. */
const whiten = async (body: string, css = '') => {
  const target = await save(body);
  const before = await session.audit(target, request);
  const after = await session.audit(target, request, `body{background:#fff!important;color:#111!important}${css}`);
  return lossesBetween(before, after);
};

describe('a white page makes light text unreadable, and that is reported for', () => {
  test.each([
    ['an SVG label', svg('<text x="10" y="40" fill="#e2e8f0">Q1 4,200</text>'), 'Q1 4,200'],
    ['a grey SVG label', svg('<g fill="#94a3b8"><text x="10" y="40"><tspan>Q1 4,200</tspan></text></g>'), 'Q1 4,200'],
    ['HTML inside an SVG', svg('<foreignObject width="300" height="80"><p style="margin:0;color:#f8fafc">Q1 4,200</p></foreignObject>'), 'Q1 4,200'],
    ['grey HTML inside an SVG', svg('<foreignObject width="300" height="80"><p style="margin:0;color:#94a3b8">Q1 4,200</p></foreignObject>'), 'Q1 4,200'],
    ['the lines of an SVG', svg('<path d="M10 70L100 20L200 50L290 10" stroke="#f8fafc" stroke-width="2" fill="none"/>'), ''],
    ['an input value', '<input class="t" value="Jane Doe" style="color:#f8fafc;background:none">', 'Jane Doe'],
    ['a typed textarea value', '<textarea class="t" style="color:#f8fafc;background:none"></textarea><script>document.querySelector("textarea").value = "Call first"</script>', 'Call first'],
    ['a chosen option', '<select class="t" style="color:#f8fafc;background:none"><option>Open<option selected>Paid</select>', 'Paid'],
    ['text before an element', '<style>.t::before{content:"Total: 4,200";color:#fff}</style><p class="t"></p>', 'Total: 4,200'],
    ['text after an element', '<style>.t::after{content:"\\201C" attr(data-x);color:#fff}</style><p class="t" data-x="due">4,200 </p>', '\u201cdue'],
    ['text beside an element without a box', '<style>.t{position:relative}.t::before{content:"New";position:absolute;color:#fff}</style><div style="height:40px"><span class="t"></span></div>', 'New'],
    ['white text on a canvas', canvas("g.fillStyle = '#f8fafc'; g.fillText('Q1 4,200', 10, 40)"), ''],
    ['grey text on a canvas', canvas("g.fillStyle = '#94a3b8'; g.fillText('Q1 4,200', 10, 40)"), ''],
    ['a label beside a bar on a canvas', canvas("g.fillStyle = '#38bdf8'; g.fillRect(150, 0, 150, 60); g.fillStyle = '#f8fafc'; g.fillText('Q1 4,200', 10, 40)"), ''],
    ['a white logo in an image', picture('<rect x="10" y="10" width="60" height="60" fill="#fff"/>'), ''],
  ])('%s', async (_, body, text) => {
    expect(await whiten(body)).toEqual({ hidden: [], unreadable: [{ paper: 'a4', selector: '.t', text }] });
  });
});

describe('a white page costs nothing for', () => {
  test.each([
    ['an SVG that takes the colour of the page', svg('<text x="10" y="40" fill="currentColor">Q1 4,200</text><path d="M10 70H290" stroke="currentColor"/>')],
    ['an SVG label on its own dark panel', svg('<rect width="300" height="80" fill="#0f172a"/><text x="10" y="40" fill="#e2e8f0">Q1 4,200</text>')],
    ['a label inside a bar', svg('<rect width="150" height="60" fill="#1d4ed8"/><text x="10" y="40" fill="#fff">Q1 4,200</text>')],
    ['bright bars', svg('<rect x="10" width="40" height="80" fill="#38bdf8"/><rect x="70" width="40" height="80" fill="#4ade80"/>')],
    ['a bright line in an SVG', svg('<path d="M10 70L290 10" stroke="#38bdf8" stroke-width="2" fill="none"/>')],
    ['a canvas with its own dark panel', canvas("g.fillStyle = '#111827'; g.beginPath(); g.roundRect(0, 0, 300, 60, 12); g.fill(); g.fillStyle = '#fff'; g.fillText('Q1 4,200', 10, 40)")],
    ['an input with its own dark background', '<input value="Jane Doe" style="color:#fff;background:#1e3a8a">'],
    ['an empty input and a tick box', '<input style="color:#fff;background:none"><input type="checkbox" checked>'],
    ['a badge drawn before an element', '<style>.t::before{content:"New";color:#fff;background:#1d4ed8}</style><p class="t">x</p>'],
    ['generated content without words', '<style>.t::before{content:"";color:#fff}.t::after{content:"\\200B" / "alt";color:#fff}</style><p class="t">x</p>'],
  ])('%s', async (_, body) => {
    expect(await whiten(body)).toEqual({ hidden: [], unreadable: [] });
  });

  test('a picture that was lost in the page already', async () => {
    expect(await whiten(svg('<text x="10" y="40" fill="#1e293b">Q1 4,200</text>'))).toEqual({ hidden: [], unreadable: [] });
  });
});

test('generated text that a patch hides is reported', async () => {
  const { hidden } = await whiten('<style>.t::before{content:"Total: 4,200"}</style><p class="t"></p>', '.t{display:none}');
  expect(hidden).toEqual([{ paper: 'a4', selector: '.t', text: 'Total: 4,200' }]);
});

describe('the patch for a dark theme', () => {
  const patched = async (body: string) => {
    const result = await session.check(await save(body), request);
    return { css: result.patch!.css, patch: result.patch!, summary: describePatch(result) };
  };
  const clean = { remaining: [], introduced: [], hidden: [], unreadable: [] };

  test('darkens SVG labels, except those inside a bar', async () => {
    const plain = await patched(svg('<text x="10" y="30" fill="#e2e8f0">Q1</text><text x="10" y="60" fill="#94a3b8">4,200</text>'));
    expect(plain.css).toContain('.t :is(text, tspan, textPath) {\n    fill: #111 !important;');
    expect(plain.patch).toMatchObject(clean);
    const mixed = await patched(svg('<rect width="150" height="80" fill="#1d4ed8"/><text x="10" y="40" fill="#fff">Q1</text><text x="200" y="40" fill="#fff">4,200</text>'));
    expect(mixed.css).toContain('.t > text:nth-of-type(2) {\n    fill: #111 !important;');
    expect(mixed.css).not.toContain('nth-of-type(1)');
    expect(mixed.patch).toMatchObject(clean);
  });

  test('darkens the labels of an SVG that it also makes narrower', async () => {
    const { patch } = await patched('<svg class="t" width="1100" height="80" font-size="20"><text x="20" y="40" fill="#e5e7eb">Label</text></svg>');
    expect(patch.css).toContain('max-width: 100%');
    expect(patch).toMatchObject(clean);
  });

  test('darkens HTML inside an SVG, except on a panel of its own', async () => {
    const box = (style: string) => svg(`<foreignObject width="300" height="80"><p style="margin:0;color:#f8fafc;${style}">Q1 4,200</p></foreignObject>`);
    const plain = await patched(box(''));
    expect(plain.css).toContain('.t > foreignObject > p {\n    color: #111 !important;');
    expect(plain.patch).toMatchObject(clean);
    const panel = await patched(box('background:#1d4ed8'));
    expect(panel.css).not.toContain('foreignObject');
    expect(panel.patch).toMatchObject(clean);
  });

  test('darkens form values, unless the field keeps a background of its own', async () => {
    const { css, patch } = await patched('<input class="a" value="Jane" style="color:#f8fafc;background:none"><input class="b" value="Paid" style="color:#fff;background:#1d4ed8">');
    expect(css).toContain('.a');
    expect(css).not.toMatch(/\.b[^{]*\{\s*color/);
    expect(patch).toMatchObject(clean);
  });

  test('darkens generated text, also when a class is shared with a badge', async () => {
    const { css, patch } = await patched(`<style>.t::before{content:"Total";color:#fff}.badge{background:#1d4ed8;color:#fff}</style><p class="t">4,200</p><p class="badge"><span class="t">900</span></p>`);
    expect(css).toMatch(/p\.t::before \{\n {4}color: #111 !important;/);
    expect(patch).toMatchObject(clean);
  });

  test('keeps inherited light text on a badge that is generated itself', async () => {
    const { patch } = await patched('<style>.t::before{content:"New";background:#1d4ed8}</style><p class="t">4,200</p>');
    expect(patch).toMatchObject(clean);
  });

  test('never claims to clear everything when a canvas becomes unreadable', async () => {
    const { patch, summary } = await patched(canvas("g.fillStyle = '#f8fafc'; g.fillText('Q1 4,200', 10, 40)"));
    expect(patch).toMatchObject({ ...clean, unreadable: [{ paper: 'a4', selector: '.t', text: '' }] });
    expect(summary).not.toContain('all of them');
    expect(summary).toContain('It also makes text or graphics hard to read: .t.');
  });
});
