import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, vi } from 'vitest';
import { uniqueSelector } from '../../src/audit/model.js';
import { capture } from '../../src/browser/capture.js';
import { collectFacts } from '../../src/browser/inpage.js';
import { resolveSetup } from '../../src/core/paper.js';
import { encodePng } from '../../src/pdf/png.js';
import { elementIn, useChromium } from '../helpers/chromium.js';

const { captureHtml, browser, engine } = useChromium();
const serve = async (respond: Parameters<typeof createServer>[1]) => {
  const server = createServer(respond!).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => server.close() };
};
const open = (url: string, patchCss = '') =>
  capture({ browser: browser(), engine: engine(), target: { url, label: url, shown: url, file: null }, setup: resolveSetup({ paper: 'a4' }), patchCss });

test('reports real sheets and the printable box', async () => {
  const result = await captureHtml('<p>Hello</p>');
  expect(result.sheets).toHaveLength(1);
  const [sheet] = result.sheets;
  expect(sheet!.widthPt).toBeCloseTo(595.9, 0);
  expect(sheet!.printable.x).toBeCloseTo(27.75, 1);
  expect(sheet!.printable.width).toBeCloseTo(540, 0);
  expect(result.scale).toBe(1);
  expect(result.notices).toEqual([]);
});

test('measures the ink on each sheet, with and without background graphics', async () => {
  const half = `<style>@page{margin:0}body{margin:0}</style><div style="height:148.5mm;background:#000"></div><p style="break-before:page">x</p>`;
  const { sheets } = await captureHtml(half);
  expect(sheets.map(({ inkPercent, inkPercentNoBg }) => [inkPercent, inkPercentNoBg])).toEqual([[50, 0], [0, 0]]);
});

test('locates both halves of a block that crosses a page break', async () => {
  const result = await captureHtml('<div style="height:900px"></div><div id="split" style="background:#eee;height:300px">text</div>');
  const { fragments, rect } = elementIn(result, '#split');
  expect(fragments.map((f) => f.page)).toEqual([1, 2]);
  expect((fragments[0]!.height + fragments[1]!.height) / 0.75).toBeCloseTo(rect.height, 0);
  expect(fragments[1]!.y).toBeCloseTo(result.sheets[1]!.printable.y, 0);
});

test('locates elements inside transformed, translucent layers', async () => {
  const result = await captureHtml(
    '<style>body{margin:0}</style><div style="width:200px;opacity:.5;transform:translate(40px,80px)"><div id="inner" style="width:100px;height:60px">x</div></div>',
  );
  const { fragments } = elementIn(result, '#inner');
  const { printable } = result.sheets[0]!;
  expect(fragments).toHaveLength(1);
  expect(fragments[0]!.x - printable.x).toBeCloseTo(30, 0);
  expect(fragments[0]!.y - printable.y).toBeCloseTo(60, 0);
  expect(fragments[0]!.width).toBeCloseTo(75, 0);
});

test('measures the box when the page sets its own @page margin, and says so', async () => {
  const result = await captureHtml('<style>@page{margin:30mm}</style><p>x</p>');
  expect(result.sheets[0]!.printable.x).toBeCloseTo(85, 0);
  expect(result.notices).toEqual(['The page sets its own @page margin, so the margins option has no effect.']);
});

test('notices an @page margin on any side, and only when it differs', async () => {
  const notices = async (css: string) => (await captureHtml(`<style>@page{${css}}</style><p>x</p>`)).notices;
  const margin = 'The page sets its own @page margin, so the margins option has no effect.';
  expect(await notices('margin:40mm 10mm')).toEqual([margin]);
  expect(await notices('margin:10mm 10mm 30mm')).toEqual([margin]);
  expect(await notices('margin:10mm 30mm 10mm 10mm')).toEqual([margin]);
  expect(await notices('margin:10mm')).toEqual([]);
  expect(await notices('size:210mm 297mm')).toEqual([]);
  const size = 'The page sets its own @page size, so Chromium fitted that page onto the chosen sheet.';
  for (const css of ['size:A5', 'size:A3', 'size:letter']) expect([css, await notices(css)]).toEqual([css, [size]]);
});

test('notices when the page turns the sheet itself', async () => {
  const turned = 'The page sets its own @page orientation, so the chosen one has no effect.';
  expect((await captureHtml('<style>@page{size:A4 landscape}</style><p>x</p>')).notices).toEqual([turned]);
  expect((await captureHtml('<style>@page{size:landscape}</style><p>x</p>')).notices).toEqual([turned]);
  expect((await captureHtml('<style>@page{size:A4 landscape}</style><p>x</p>', { paper: 'a4', orientation: 'landscape' })).notices).toEqual([]);
});

test('content that shrinks the page neither causes nor hides the margin notice', async () => {
  const wide = '<div style="width:900px">x</div>';
  expect((await captureHtml(wide)).notices).toEqual([]);
  expect((await captureHtml(`<style>@page{margin:40mm 10mm}</style>${wide}`)).notices).toHaveLength(1);
});

test.each([
  ['after loading', 'onload = () => setTimeout(() => { for (;;); })'],
  ['when it is printed', 'onbeforeprint = () => { for (;;); }'],
])('a script that never stops %s ends in a clear error', async (_, script) => {
  const url = `data:text/html,${encodeURIComponent(`<p>x</p><script>${script}</script>`)}`;
  const target = { url, label: 'busy', shown: 'busy.html', file: null };
  const work = capture({ browser: browser(), engine: engine(), target, setup: resolveSetup({ paper: 'a4' }), patchCss: '', deadline: 3000 });
  await expect(work).rejects.toThrow('busy.html was not done after 3 seconds. A script on the page may never stop.');
}, 15_000);

test('reports the scale when wide content shrinks the document', async () => {
  const result = await captureHtml('<div style="width:900px;height:20px">x</div>');
  expect(result.scale).toBeGreaterThan(0.7);
  expect(result.scale).toBeLessThan(0.85);
});

test('facts come from print styles at the printed width', async () => {
  const result = await captureHtml(
    '<style>#a{display:block}@media print{#a{display:none}}@media (min-width:1000px){#b{position:fixed}}</style><p id="a">x</p><p id="b">y</p>',
  );
  expect(elementIn(result, '#a').visible).toBe(false);
  expect(elementIn(result, '#b').position).toBe('static');
});

test('builds selectors that survive odd ids, utility classes and repeats', async () => {
  const result = await captureHtml(
    '<p id="1:a">x</p><div class="md:flex p-4 invoice-card">y</div><section class="notes"><h2>n</h2><h2>m</h2></section><div class="flex p-4">z</div>',
  );
  expect(result.elements.map((e, i) => [uniqueSelector(result.elements, i), e.group]).slice(2)).toEqual([
    ['#\\31 \\:a', '#\\31 \\:a'],
    ['.invoice-card', '.invoice-card'],
    ['.notes', '.notes'],
    ['.notes > h2:nth-of-type(1)', '.notes h2'],
    ['.notes > h2:nth-of-type(2)', '.notes h2'],
    ['body > div:nth-of-type(2)', 'body > div:nth-of-type(2)'],
  ]);
});

test('namespaced tags from Word are escaped', async () => {
  const result = await captureHtml('<p class="MsoNormal">Dear customer<o:p></o:p></p><div><o:p>x</o:p></div>');
  expect(result.elements.map((e) => e.group)).toContain('.MsoNormal > o\\:p');
});

test('a form is measured whatever its fields are called', async () => {
  const script = `for (let type = HTMLFormElement; type !== Function.prototype; type = Object.getPrototypeOf(type)) {
    for (const name of Object.getOwnPropertyNames(type.prototype)) document.querySelector('form').append(Object.assign(document.createElement('input'), { name }));
  }`;
  const page = (fill: string) => captureHtml(`<form class="booking"><h2>Book</h2></form><script>${fill}</script>`);
  const [plain, hostile] = await Promise.all([page(''), page(script)]);
  const facts = (result: typeof plain) => result.elements.slice(2, 4).map(({ tag, group, text, visible, role, parent }) => ({ tag, group, text, visible, role, parent }));
  expect(hostile.elements.length).toBeGreaterThan(200);
  expect(facts(hostile)).toEqual(facts(plain));
});

test('form fields named like DOM properties do not hide the form', async () => {
  const fields = ['children', 'id', 'style', 'parentElement', 'textContent'].map((name) => `<input name="${name}">`).join('');
  const result = await captureHtml(`<form class="booking">${fields}<p id="after">x</p></form>`);
  expect(elementIn(result, '.booking').fragments).toHaveLength(1);
  expect(elementIn(result, '#after').fragments).toHaveLength(1);
});

test('a page is measured whatever its forms are called', async () => {
  const names = ['body', 'fonts', 'documentElement', 'querySelectorAll', 'createElement', 'adoptedStyleSheets'];
  const result = await captureHtml(`${names.map((name) => `<form name="${name}"></form>`).join('')}<p id="after">x</p>`, {}, '#after { color: rgb(1 2 3) }');
  expect(elementIn(result, '#after')).toMatchObject({ color: [1, 2, 3, 1], fragments: [{ page: 1 }] });
});

test('an element from an unknown XML namespace is skipped, not fatal', async () => {
  const result = await captureHtml('<p id="after">x</p><script>document.body.prepend(document.createElementNS("urn:example", "meta-data"))</script>');
  expect(elementIn(result, '#after').fragments).toHaveLength(1);
});

test('characters that could reorder or control text are escaped in selectors', async () => {
  const result = await captureHtml('<p>x</p><script>document.querySelector("p").className = "a\\u202eb\\u009bc"</script>', {}, '.a\\202e b\\9b c { color: rgb(1 2 3) }');
  expect(result.elements[2]).toMatchObject({ group: '.a\\202e b\\9b c', color: [1, 2, 3, 1] });
});

test('tells utility classes from names that merely start like one', async () => {
  const names = ['items', 'top-bar', 'text-block', 'left-panel', 'table-totals'];
  const utilities = ['items-center', 'top-0', 'text-gray-500', 'mt-4', 'grid-cols-2', 'max-w-3xl', 'bg-white', 'flex-col', 'hover:underline'];
  const result = await captureHtml([...names, ...utilities].map((name) => `<div class="${name}">x</div>`).join(''));
  const groups = result.elements.slice(2).map((e) => e.group);
  expect(groups.slice(0, names.length)).toEqual(names.map((name) => `.${name}`));
  expect(groups.slice(names.length).every((group) => group.startsWith('body > div'))).toBe(true);
});

test('measuring a long table asks the document for each kind of element, not for each element', async () => {
  const page = await browser().newPage();
  await page.setContent(`<table class="items"><tbody>${'<tr><td>1<td>2<td>3</tr>'.repeat(1000)}</tbody></table>`);
  await page.evaluate(() => {
    const original = Document.prototype.querySelectorAll;
    Object.assign(window, { queries: 0 });
    Document.prototype.querySelectorAll = function (this: Document, selector: string) {
      (window as unknown as { queries: number }).queries++;
      return original.call(this, selector);
    } as typeof original;
  });
  const { elements } = await page.evaluate(collectFacts, 20_000);
  expect(elements.length).toBeGreaterThan(4000);
  expect(await page.evaluate(() => (window as unknown as { queries: number }).queries)).toBeLessThan(20);
  await page.close();
});

test('a strict CSP does not block the patch or the probe', async () => {
  const site = await serve((_, response) => {
    response.setHeader('content-security-policy', "default-src 'none'");
    response.setHeader('content-type', 'text/html');
    response.end('<p id="gone">a</p><p id="kept">b</p>');
  });
  const result = await open(site.url, '@media print { #gone { display: none } }');
  expect(elementIn(result, '#gone').visible).toBe(false);
  expect(elementIn(result, '#kept').fragments).toHaveLength(1);
  site.close();
});

test('an HTTP error page is refused', async () => {
  const site = await serve((_, response) => response.writeHead(404).end('nope'));
  await expect(open(site.url)).rejects.toThrow(/answered 404/);
  site.close();
});

test('a server that is not running is a clear error', async () => {
  await expect(open('http://127.0.0.1:9/')).rejects.toThrow(/^Could not load http:\/\/127\.0\.0\.1:9\/: /);
});

test('prints where transitions and animations end, not a moment on the way', async () => {
  const css = '@keyframes in{from{opacity:0}}@keyframes blink{from{opacity:0}}#in{animation:in 60s both}#blink{animation:blink 60s infinite}#fade{color:red;transition:color 60s}@media print{#fade{color:rgb(1 2 3)}}';
  const result = await captureHtml(`<style>${css}</style><p id="in">a</p><p id="blink">b</p><p id="fade">c</p>`);
  expect(['#in', '#blink', '#fade'].map((selector) => elementIn(result, selector).visible)).toEqual([true, true, true]);
  expect(elementIn(result, '#fade').color).toEqual([1, 2, 3, 1]);
});

test('a page that crashes Chromium ends in a clear error', async () => {
  const script = 'Object.defineProperty(FontFaceSet.prototype, "ready", { get: () => new Promise(() => {}) })';
  const target = { url: `data:text/html,${encodeURIComponent(`<p>x</p><script>${script}</script>`)}`, label: 'big', shown: 'big.html', file: null };
  const known = new Set(browser().contexts());
  const work = capture({ browser: browser(), engine: engine(), target, setup: resolveSetup({ paper: 'a4' }), patchCss: '' });
  const failure = expect(work).rejects.toThrow(/^Chromium crashed while printing big\.html\. The page may need more memory than it can get\.$/);
  const page = await vi.waitUntil(() => browser().contexts().find((context) => !known.has(context))?.pages()[0]);
  await page.waitForFunction('document.readyState === "complete" && location.protocol === "data:"');
  const cdp = await page.context().newCDPSession(page);
  cdp.send('Page.crash').catch(() => {});
  await failure;
});

test('locates pictures, although their content covers their background', async () => {
  const opaque = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  const result = await captureHtml(`<img id="photo" width="200" height="40" src="${opaque}"><canvas id="chart" width="100" height="40"></canvas><script>document.querySelector("canvas").getContext("2d").fillRect(0, 0, 100, 40)</script>`);
  expect(elementIn(result, '#photo').fragments).toMatchObject([{ page: 1, width: 150, height: 30 }]);
  expect(elementIn(result, '#chart').fragments).toMatchObject([{ page: 1, width: 75, height: 30 }]);
});

test('fonts and images that only the patch asks for are printed', async () => {
  const font = await readFile('node_modules/@fontsource-variable/libre-franklin/files/libre-franklin-latin-wght-normal.woff2');
  const png = await encodePng({ width: 1, height: 1, data: new Uint8Array([0, 0, 0, 255]) });
  const site = await serve(({ url }, response) => {
    if (url !== '/font' && url !== '/image') return response.setHeader('content-type', 'text/html').end('<p class="a">Text</p><div class="b" style="height:500px"></div>');
    setTimeout(() => response.end(url === '/font' ? font : png), 400);
  });
  const result = await open(site.url, '@media print { @font-face { font-family: Late; src: url(/font) } .a { font-family: Late } .b { background: url(/image) } }');
  // Each platform spells the name its own way.
  expect(Buffer.from(result.pdf.on).toString('latin1')).toMatch(/Libre-?Franklin/);
  expect(result.sheets[0]!.inkPercent).toBeGreaterThan(20);
  site.close();
});
