import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { resolveTarget } from '../../src/core/target.js';
import { describePatch } from '../../src/report/shared.js';
import { lossesBetween, Session } from '../../src/session.js';

let session: Session;
let folder: string;
beforeAll(async () => {
  [session, folder] = await Promise.all([Session.start(), mkdtemp(join(tmpdir(), 'printloupe-readability-'))]);
});
afterAll(() => session.close());

const save = async (html: string) => {
  const file = join(folder, `${Math.random().toString(36).slice(2)}.html`);
  await writeFile(file, `<!doctype html><title>t</title><style>body{margin:0;font:16px/20px sans-serif}p,h1,h2{margin:0}</style>${html}`);
  return resolveTarget(file);
};

/** Checks a page, prints it once more with its patch, and says which colours that print really used. */
const patched = async (html: string) => {
  const target = await save(html);
  const result = await session.check(target, { papers: ['a4'] });
  const [after] = (await session.audit(target, { papers: ['a4'] }, result.patch?.css)).renders;
  const { elements } = after!.capture;
  const colorOf = (text: string) => elements.findLast((element) => element.ownText && element.text === text)!.color.slice(0, 3);
  const backgroundOf = (selector: string) => elements.find((element, i) => i > 1 && element.group === selector)!.background.slice(0, 3);
  return { result, patch: result.patch!, colorOf, backgroundOf, elements };
};
const INK = [17, 17, 17];
const WHITE = [255, 255, 255];

test('a dark section does not turn its brand coloured sibling white', async () => {
  const { patch, colorOf, elements } = await patched(`
    <style>.section{padding:24px}.section--dark{background:#111;color:#eee;min-height:600px}.section--brand{background:#0a5bd3}.section--brand h2,.section--brand p{color:#fff}</style>
    <section class="section section--dark"><h2>Dark intro</h2><p>Text</p></section>
    <section class="section section--brand"><h2>Total due: $4,200</h2><p>Pay by 1 March</p></section>`);
  const sections = elements.filter(({ tag }) => tag === 'section').map(({ background }) => background.slice(0, 3));
  expect(sections).toEqual([WHITE, [10, 91, 211]]);
  expect([colorOf('Dark intro'), colorOf('Total due: $4,200')]).toEqual([INK, WHITE]);
  expect(patch).toMatchObject({ remaining: [], hidden: [], unreadable: [] });
});

test('light text that a wrapper hands down is recoloured on the wrapper', async () => {
  const { patch, colorOf } = await patched(`
    <style>body{background:#111;color:#fff}main{color:#cbd5e1}</style><main><h1>Report</h1><p>Revenue rose</p></main>`);
  expect([colorOf('Report'), colorOf('Revenue rose')]).toEqual([INK, INK]);
  expect(patch.css).toContain('main');
  expect(patch).toMatchObject({ remaining: [], hidden: [], unreadable: [] });
});

test('text that repeats the colour of its parent is recoloured as well', async () => {
  const { patch, colorOf } = await patched('<style>body{background:#111;color:#fff}h1{color:#fff}</style><h1>Report</h1><p>Revenue rose</p>');
  expect([colorOf('Report'), colorOf('Revenue rose')]).toEqual([INK, INK]);
  expect(patch.unreadable).toEqual([]);
});

test('a class used on a dark intro and on a navy banner is only recoloured on the intro', async () => {
  const { patch, colorOf, backgroundOf } = await patched(`
    <style>.intro{background:#111;color:#999;min-height:600px}.title{color:#fff}.banner{background:#123a7a;padding:20px}</style>
    <div class="intro"><p class="title">Dark intro</p></div><div class="banner"><p class="title">Total due: $4,200</p></div>`);
  expect([colorOf('Dark intro'), colorOf('Total due: $4,200')]).toEqual([INK, WHITE]);
  expect(backgroundOf('.banner')).toEqual([18, 58, 122]);
  expect(patch).toMatchObject({ remaining: [], hidden: [], unreadable: [] });
});

test('coloured text in the second of two dark sections is recoloured too', async () => {
  const { patch, colorOf } = await patched(`
    <style>.slide{background:#111;color:#eee;min-height:480px}.note{color:#fde68a}</style>
    <section class="slide"><p>One</p></section><section class="slide"><p class="note">Total due: 4,200</p></section>`);
  expect([colorOf('One'), colorOf('Total due: 4,200')]).toEqual([INK, INK]);
  expect(patch).toMatchObject({ remaining: [], hidden: [], unreadable: [] });
});

test('a badge that keeps its background also keeps the light text it inherits', async () => {
  const { patch, colorOf } = await patched('<style>body{background:#111;color:#fff}.badge{background:#0a5bd3;display:inline-block}</style><p>Report</p><p><span class="badge">Paid</span></p>');
  expect([colorOf('Report'), colorOf('Paid')]).toEqual([INK, WHITE]);
  expect(patch.unreadable).toEqual([]);
});

test('text on a faint gradient is recoloured, because the paper shows through', async () => {
  const { patch, colorOf } = await patched(`
    <style>body{background:#111;color:#fff}.glass{background:linear-gradient(rgb(255 255 255 / .08),transparent);color:#e2e8f0}</style>
    <h1>Report</h1><p class="glass">Revenue rose</p>`);
  expect(colorOf('Revenue rose')).toEqual(INK);
  expect(patch.unreadable).toEqual([]);
});

test('light gradient text becomes ink', async () => {
  const { patch, elements } = await patched(`
    <style>body{background:#111;color:#fff}h1{background:linear-gradient(#c4b5fd,#67e8f9);-webkit-background-clip:text;-webkit-text-fill-color:transparent}</style>
    <h1>Report</h1><p>Revenue rose</p>`);
  expect(elements.find(({ tag }) => tag === 'h1')!.color.slice(0, 3)).toEqual(INK);
  expect(patch.unreadable).toEqual([]);
});

test('a patch that leaves white text on white never claims to clear everything', async () => {
  const { result, patch } = await patched(`
    <style>.art{position:absolute;inset:0;height:1000px;background:#111}.over{position:relative;color:#fff}</style>
    <div class="art"></div><p class="over">Total due: $4,200</p>`);
  expect(patch.remaining).toEqual([]);
  expect(patch.unreadable).toEqual([{ paper: 'a4', selector: '.over', text: 'Total due: $4,200' }]);
  expect(describePatch(result)).not.toContain('all of them');
  expect(describePatch(result)).toContain('It also makes text or graphics hard to read: .over.');
});

test.each([
  ['white on white', '<div class="s" style="background:#0a5bd3"><p class="t" style="color:#fff">Total</p></div>', '.s{background:#fff!important;color:#111!important}'],
  ['pale on white', '<style>body{background:#111}</style><main style="color:#cbd5e1"><p class="t">Total</p></main>', 'body{background:#fff!important;color:#111!important}'],
  ['dark on navy', '<div style="background:#123a7a"><p class="t" style="color:#fff">Total</p></div>', '.t{color:#111!important}'],
  ['pale yellow on white', '<div class="s" style="background:#111"><p class="t" style="color:#fde68a">Total</p></div>', '.s{background:#fff!important}'],
])('a patch that prints %s is caught, whoever wrote it', async (_, html, css) => {
  const target = await save(html);
  const request = { papers: ['a4' as const] };
  const [before, after] = [await session.audit(target, request), await session.audit(target, request, css)];
  expect(lossesBetween(before, after)).toEqual({ hidden: [], unreadable: [{ paper: 'a4', selector: '.t', text: 'Total' }] });
  expect(lossesBetween(before, before).unreadable).toEqual([]);
});

test('text that was pale before the patch is not blamed on it', async () => {
  const { patch } = await patched('<style>.pale{color:#ddd}</style><nav>Menu</nav><p class="pale">Fine print</p>');
  expect(patch.unreadable).toEqual([]);
});

test('a badge that fades between colours keeps its light text, and prints in its final colour', async () => {
  const { patch, colorOf } = await patched(`
    <style>body{background:#111;color:#fff}.badge{background:#0a5bd3;display:inline-block;transition:color .2s}</style><p>Report</p><p><span class="badge">Paid</span></p>`);
  expect([colorOf('Report'), colorOf('Paid')]).toEqual([INK, WHITE]);
  expect(patch).toMatchObject({ remaining: [], hidden: [], unreadable: [] });
});

test('checking what a patch costs has a deadline too', async () => {
  const audit = await session.audit(await save('<p>One</p><p>Two</p>'), { papers: ['a4'] });
  expect(() => lossesBetween(audit, audit, 0)).toThrow('The patch was not checked after 0 seconds. The page may nest too many elements.');
  expect(lossesBetween(audit, audit)).toEqual({ hidden: [], unreadable: [] });
});
