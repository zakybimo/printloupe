import { describe, expect, test } from 'vitest';
import { paperSizeParity } from '../../src/audit/paper-size-parity.js';
import { findings } from '../helpers/findings.js';
import { useChromium } from '../helpers/chromium.js';

const { captureHtml } = useChromium();
const spacer = (px: number) => `<div style="height:${px}px"></div>`;
const PAGE = 1049;
const reset = '<style>body{margin:0;font:16px/20px sans-serif}h1,h2,h3,p{margin:0}</style>';

describe('trailing-blank-page', () => {
  test('100vh plus body margin leaves an empty second page', async () => {
    const [finding, ...rest] = findings(await captureHtml('<main class="invoice" style="min-height:100vh">Total</main>'), 'trailing-blank-page');
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ severity: 'error', selector: '.invoice', message: 'Page 2 is blank' });
    expect(finding!.fix).toEqual([{ selector: '.invoice', declarations: { height: 'auto', 'min-height': '0' } }]);
    expect(finding!.locations[0]).toMatchObject({ page: 2 });
  });

  test('a repeated fixed header does not hide the blank page', async () => {
    const html = '<header style="position:fixed;top:0;left:0;background:#222;color:#fff">Acme</header><main style="min-height:100vh">Total</main>';
    expect(findings(await captureHtml(html), 'trailing-blank-page')).toHaveLength(1);
  });

  test('a forced break after the last section is found', async () => {
    const [finding] = findings(await captureHtml('<section class="sheet" style="break-after:page">One</section><footer></footer>'), 'trailing-blank-page');
    expect(finding!.fix).toEqual([{ selector: '.sheet', declarations: { 'break-after': 'auto' } }]);
  });

  test('a forced break that produces no page is not reported', async () => {
    const result = await captureHtml('<section style="break-after:page">One</section>');
    expect(result.sheets).toHaveLength(1);
    expect(result.notices).toEqual([]);
    expect(findings(result, 'trailing-blank-page')).toEqual([]);
  });

  test('one stray line is a near-empty page', async () => {
    const [finding] = findings(await captureHtml(`${reset}${spacer(PAGE - 5)}<p>Thank you</p>`), 'trailing-blank-page');
    expect(finding!.message).toBe('Page 2 is almost empty');
  });

  test('a last page with real content is fine', async () => {
    const html = `${reset}${spacer(PAGE)}${'<p>A line of terms</p>'.repeat(6)}`;
    expect(findings(await captureHtml(html), 'trailing-blank-page')).toEqual([]);
  });

  test('only the break that makes the blank page is removed, not the ones between sheets', async () => {
    const html = `<style>.sheet{break-after:page}</style>${'<section class="sheet">Page</section>'.repeat(3)}<footer></footer>`;
    const [finding] = findings(await captureHtml(html), 'trailing-blank-page');
    expect(finding!.fix).toEqual([{ selector: 'body > section:nth-of-type(3)', declarations: { 'break-after': 'auto' } }]);
  });

  test('an empty spacer is hidden without hiding content that shares its class', async () => {
    const html = `${reset}<div class="box" style="height:500px">Total 900</div><div class="box" style="height:560px"></div>`;
    const [finding] = findings(await captureHtml(html), 'trailing-blank-page');
    expect(finding!.fix).toEqual([{ selector: 'body > div:nth-of-type(2)', declarations: { display: 'none' } }]);
  });

  test('padding that runs over the page is trimmed on the element that ends there', async () => {
    const section = '<section class="part" style="padding-bottom:40px">Text</section>';
    const [alone] = findings(await captureHtml(`${reset}${spacer(PAGE - 30)}${section}`), 'trailing-blank-page');
    expect(alone).toMatchObject({ message: 'Page 2 is almost empty', fix: [{ selector: '.part', declarations: { 'padding-bottom': '0' } }] });
    const [shared] = findings(await captureHtml(`${reset}${section}${spacer(PAGE - 90)}${section}`), 'trailing-blank-page');
    expect(shared!.fix).toEqual([{ selector: 'body > section:nth-of-type(2)', declarations: { 'padding-bottom': '0' } }]);
  });

  test('a stretched layout keeps its hands off elements that share its class', async () => {
    const html = '<div class="box">Note</div><main class="box" style="min-height:100vh">Total</main>';
    const [finding] = findings(await captureHtml(html), 'trailing-blank-page');
    expect(finding!.fix).toEqual([{ selector: 'main.box', declarations: { height: 'auto', 'min-height': '0' } }]);
  });

  test('an element that avoids a break after it is not blamed for the last page', async () => {
    const [finding] = findings(await captureHtml(`${reset}${spacer(PAGE - 5)}<p style="break-after:avoid-page">Thank you</p>`), 'trailing-blank-page');
    expect(finding).toMatchObject({ message: 'Page 2 is almost empty', fix: null });
  });

  test('a blank single page document is not a trailing page', async () => {
    expect(findings(await captureHtml(''), 'trailing-blank-page')).toEqual([]);
  });
});

describe('horizontal-overflow', () => {
  test('content cut off at the paper edge is an error', async () => {
    const [finding] = findings(await captureHtml(`${reset}<div class="wide" style="width:2400px">x</div>`), 'horizontal-overflow');
    expect(finding).toMatchObject({ severity: 'error', selector: '.wide' });
    expect(finding!.message).toContain('cut off');
    expect(finding!.fix).toEqual([{ selector: '.wide', declarations: { 'max-width': '100%', 'min-width': '0' } }]);
  });

  test('an element pushed entirely off the sheet is an error', async () => {
    const [finding] = findings(await captureHtml('<div class="far" style="position:absolute;left:1800px;width:100px">x</div>'), 'horizontal-overflow');
    expect(finding).toMatchObject({ severity: 'error', selector: '.far', message: 'Never reaches the paper' });
  });

  test('only the element that is off the sheet goes back into the flow', async () => {
    const html = `${reset}<div class="wrap" style="position:relative;height:300px"><span class="tag" style="position:absolute;left:200px;top:120px">In place</span><span class="tag" style="position:absolute;left:3000px;top:0">Off</span></div>`;
    const [finding, ...rest] = findings(await captureHtml(html), 'horizontal-overflow');
    expect(rest).toEqual([]);
    expect(finding!.fix).toEqual([{ selector: '.wrap > span:nth-of-type(2)', declarations: { position: 'static' } }]);
  });

  test('an element parked off the left edge on purpose stays there', async () => {
    const html = `${reset}<style>.note{position:absolute;top:20px;left:3000px}.skip{left:-9999px}</style><p>x</p><a class="note skip" href="#x">Skip to content</a><div class="note">Off</div>`;
    const [finding] = findings(await captureHtml(html), 'horizontal-overflow');
    expect(finding!.fix).toEqual([{ selector: 'div.note', declarations: { position: 'static' } }]);
  });

  test('siblings that have no box do not make the fix more specific', async () => {
    const html = `${reset}<p>x</p><div class="note" style="position:absolute;left:3000px">Off</div><div class="note" style="display:none">Closed</div>`;
    const [finding] = findings(await captureHtml(html), 'horizontal-overflow');
    expect(finding!.fix).toEqual([{ selector: '.note', declarations: { position: 'static' } }]);
  });

  test('only the container whose content is cut off stops scrolling', async () => {
    const box = (width: number) => `<div class="box" style="overflow:auto;height:40px"><div style="width:${width}px">x</div></div>`;
    const [finding] = findings(await captureHtml(`${reset}<main class="all">${box(1400)}${box(100)}</main>`), 'horizontal-overflow');
    expect(finding!.fix![0]).toEqual({ selector: '.all > div:nth-of-type(1)', declarations: { overflow: 'visible' } });
    const [both] = findings(await captureHtml(`${reset}<main class="all">${box(1400)}${box(1400)}</main>`), 'horizontal-overflow');
    expect(both!.fix![0]!.selector).toBe('.box');
  });

  test('content that makes Chromium shrink the page is a warning with the measured scale', async () => {
    const [finding, ...rest] = findings(await captureHtml(`${reset}<div class="wide" style="width:900px"><p>x</p></div>`), 'horizontal-overflow');
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ severity: 'warn', selector: '.wide', message: 'Too wide, so Chromium prints the whole page at 80%' });
  });

  test('a scroll container hides its overflow on paper', async () => {
    const html = '<div class="scroller" style="overflow-x:auto"><table style="width:1400px"><tr><td>a</td><td>b</td></tr></table></div>';
    const [finding] = findings(await captureHtml(html), 'horizontal-overflow');
    expect(finding).toMatchObject({ severity: 'error', selector: '.scroller' });
    expect(finding!.evidence).toMatch(/69\dpx/);
  });

  test('an unbreakable line is blamed on the text that holds it', async () => {
    const [finding] = findings(await captureHtml(`${reset}<p class="id" style="white-space:nowrap">${'abcdef '.repeat(180)}</p>`), 'horizontal-overflow');
    expect(finding!.selector).toBe('.id');
    expect(finding!.fix![0]!.declarations).toMatchObject({ 'white-space': 'normal' });
  });

  test('a carousel that hides its own overflow is quiet', async () => {
    const html = '<div style="overflow:hidden"><div style="width:3000px">x</div></div><p>fits</p>';
    expect(findings(await captureHtml(html), 'horizontal-overflow')).toEqual([]);
  });
});

describe('split-element', () => {
  const rows = (style = '') =>
    `${reset}<table class="items" style="width:100%;border-spacing:0"><thead><tr><th>Item</th></tr></thead><tbody>${`<tr style="${style}"><td>one<br>two<br>three<br>four</td></tr>`.repeat(20)}</tbody></table>`;

  test('a table row cut across pages is an error', async () => {
    const [finding, ...rest] = findings(await captureHtml(rows()), 'split-element');
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ severity: 'error', selector: '.items tbody tr', count: 1 });
    expect(finding!.locations.map((l) => l.page)).toEqual([1, 2]);
    expect(finding!.fix).toEqual([{ selector: '.items tbody tr', declarations: { 'break-inside': 'avoid' } }]);
  });

  test('rows that already avoid breaks are quiet', async () => {
    expect(findings(await captureHtml(rows('break-inside:avoid')), 'split-element')).toEqual([]);
  });

  test('a split card is a warning and its contents are not reported again', async () => {
    const html = `${reset}${spacer(PAGE - 60)}<div class="card" style="border:1px solid"><figure style="margin:0">a<br>b<br>c<br>d<br>e<br>f</figure></div>`;
    const all = findings(await captureHtml(html), 'split-element');
    expect(all.map((f) => [f.severity, f.selector])).toEqual([['warn', '.card']]);
  });

  test('a table row or signature cut inside a card is still an error', async () => {
    const card = (body: string) => `${reset}${spacer(PAGE - 130)}<div class="card" style="border:1px solid">${body}</div>`;
    const row = '<tr><td>a<br>b<br>c<br>d</td></tr>';
    const table = findings(await captureHtml(card(`<table class="items">${row.repeat(3)}</table>`)), 'split-element');
    expect(table.map((f) => [f.severity, f.selector])).toEqual([['error', '.items tbody tr'], ['warn', '.card']]);
    const signed = findings(await captureHtml(card(`${spacer(80)}<div class="signature">a<br>b<br>c<br>d</div>`)), 'split-element');
    expect(signed.map((f) => [f.severity, f.selector])).toEqual([['error', '.signature'], ['warn', '.card']]);
  });

  test('a signature block is an error', async () => {
    const html = `${reset}${spacer(PAGE - 50)}<div class="signature-block">Signed<br>by<br>us<br>and<br>you</div>`;
    expect(findings(await captureHtml(html), 'split-element')[0]).toMatchObject({ severity: 'error', selector: '.signature-block' });
  });

  test('rows and figures that fill most of a page are left alone, like cards', async () => {
    const figure = (px: number) => `${reset}${spacer(PAGE - 200)}<figure class="chart" style="margin:0;height:${px}px">x</figure>`;
    expect(findings(await captureHtml(figure(800)), 'split-element')).toEqual([]);
    expect(findings(await captureHtml(figure(500)), 'split-element').map((f) => f.selector)).toEqual(['.chart']);
    const row = `${reset}${spacer(PAGE - 200)}<table class="t"><tr><td>${'line<br>'.repeat(40)}</td></tr></table>`;
    expect(findings(await captureHtml(row), 'split-element')).toEqual([]);
  });

  test('a panel taller than a page has to split', async () => {
    const html = `${reset}<div class="panel" style="border:1px solid">${'<p>line</p>'.repeat(80)}</div>`;
    expect(findings(await captureHtml(html), 'split-element')).toEqual([]);
  });
});

describe('orphan-heading', () => {
  test('a heading left at the foot of a page', async () => {
    const html = `${reset}${spacer(PAGE - 30)}<h2 class="title">Payment</h2><p>Due in 30 days</p>`;
    const [finding] = findings(await captureHtml(html), 'orphan-heading');
    expect(finding).toMatchObject({ severity: 'warn', selector: '.title', message: 'Heading on page 1, its content on page 2' });
    expect(finding!.fix).toEqual([{ selector: '.title', declarations: { 'break-after': 'avoid' } }]);
  });

  test('a heading that travels with its content is fine', async () => {
    const html = `${reset}${spacer(PAGE - 60)}<h2>Payment</h2><p>Due in 30 days</p>`;
    expect(findings(await captureHtml(html), 'orphan-heading')).toEqual([]);
  });

  test('a heading whose own break rule is ignored gets other advice', async () => {
    const html = `${reset}${spacer(PAGE - 30)}<div><h2 style="break-after:avoid">Payment</h2><div style="height:10px"></div></div><p>a<br>b<br>c<br>d</p>`;
    const [finding] = findings(await captureHtml(html), 'orphan-heading');
    expect(finding!.fix).toBeNull();
    expect(finding!.advice).toContain('break-after: avoid is set but had no effect');
  });

  test.each([
    ['on the heading', '<h1 style="break-after:page">Annual report</h1><p>Text</p>'],
    ['on the cover around it', '<section style="break-after:page"><h1>Annual report</h1></section><p>Text</p>'],
    ['on an empty element after it', '<h1>Annual report</h1><div style="break-after:page"></div><p>Text</p>'],
    ['before an empty element after it', '<h1>Annual report</h1><div style="page-break-before:always"></div><p>Text</p>'],
    ['before the content', '<h1>Annual report</h1><section style="break-before:page"><p>Text</p></section>'],
    ['by a page name on the cover', '<section style="page:cover"><h1>Annual report</h1></section><p>Text</p>'],
    ['by a page name on the content', '<h1>Annual report</h1><section style="page:body"><p>Text</p></section>'],
  ])('a page break asked for %s is a cover page, not an orphan', async (_, body) => {
    const result = await captureHtml(`${reset}${body}`);
    expect(result.sheets).toHaveLength(2);
    expect(findings(result, 'orphan-heading')).toEqual([]);
  });

  test('a break between columns does not excuse the heading', async () => {
    const html = `${reset}${spacer(PAGE - 30)}<h2>Payment</h2><p style="break-before:column">Due in 30 days</p>`;
    expect(findings(await captureHtml(html), 'orphan-heading')).toHaveLength(1);
  });

  test('a break that comes after the content does not excuse the heading', async () => {
    const html = `${reset}${spacer(PAGE - 30)}<section style="break-after:page"><h2>Payment</h2><p>Due in 30 days</p></section><p>Next</p>`;
    expect(findings(await captureHtml(html), 'orphan-heading')).toHaveLength(1);
  });

  test('a page name that the heading shares with its content does not excuse it', async () => {
    const html = `${reset}<section style="page:chapter">${spacer(PAGE - 30)}<h2>Payment</h2><p>Due in 30 days</p></section>`;
    expect(findings(await captureHtml(html), 'orphan-heading')).toHaveLength(1);
  });

  test('a heading that ends the document is not an orphan', async () => {
    expect(findings(await captureHtml('<p>x</p><h2>Fin</h2>'), 'orphan-heading')).toEqual([]);
  });
});

describe('missing-thead-repeat', () => {
  const body = '<tr><td>x</td></tr>'.repeat(80);

  test('a long table without a thead needs markup, not CSS', async () => {
    const [finding] = findings(await captureHtml(`<table class="log"><tr><th>When</th></tr>${body}</table>`), 'missing-thead-repeat');
    expect(finding).toMatchObject({ severity: 'warn', selector: '.log', fix: null });
    expect(finding!.advice).toContain('<thead>');
    expect(finding!.locations.map((l) => l.page)).toEqual([2]);
  });

  test('a thead that lost its display is fixable', async () => {
    const html = `<style>thead{display:table-row-group}</style><table class="log"><thead><tr><th>When</th></tr></thead><tbody>${body}</tbody></table>`;
    const [finding] = findings(await captureHtml(html), 'missing-thead-repeat');
    expect(finding!.fix).toEqual([{ selector: '.log thead', declarations: { display: 'table-header-group' } }]);
  });

  test('a repeating thead and a single page table are fine', async () => {
    const html = `<table><thead><tr><th>When</th></tr></thead><tbody>${body}</tbody></table><table><tr><td>short</td></tr></table>`;
    expect(findings(await captureHtml(html), 'missing-thead-repeat')).toEqual([]);
  });
});

describe('background-loss', () => {
  const badge = (style: string) => `<p><span class="badge" style="display:inline-block;padding:4px 12px;color:#fff;${style}">Paid</span></p>`;

  test('a badge that vanishes without background graphics', async () => {
    const [finding] = findings(await captureHtml(badge('background:#0a7d38')), 'background-loss');
    expect(finding).toMatchObject({ severity: 'warn', selector: '.badge' });
    expect(finding!.fix).toEqual([
      { selector: '.badge', declarations: { '-webkit-print-color-adjust': 'exact', 'print-color-adjust': 'exact' } },
    ]);
  });

  test('gradients count too', async () => {
    expect(findings(await captureHtml(badge('background:linear-gradient(#0a7d38,#064)')), 'background-loss')).toHaveLength(1);
  });

  test('header cells are grouped by tag, whatever their alignment class', async () => {
    const html = '<style>.t th{background:#0c5c54;color:#fff}</style><table class="t"><thead><tr><th>Item name</th><th class="num">Amount due</th></tr></thead><tbody><tr><td>a</td><td class="num">1</td></tr></tbody></table>';
    expect(findings(await captureHtml(html), 'background-loss').map((f) => [f.selector, f.count, f.locations.length])).toEqual([['.t th', 2, 1]]);
  });

  test('a navigation bar is not also reported here', async () => {
    expect(findings(await captureHtml('<nav style="background:#0a7d38;color:#fff">Menu</nav>'), 'background-loss')).toEqual([]);
  });

  test('exact colours and faint tints are quiet', async () => {
    expect(findings(await captureHtml(badge('background:#0a7d38;print-color-adjust:exact')), 'background-loss')).toEqual([]);
    expect(findings(await captureHtml(badge('background:#f6f8fa;color:#111')), 'background-loss')).toEqual([]);
  });
});

describe('fixed-chrome-leak', () => {
  test('a fixed bar repeats on every page and covers content', async () => {
    const html = `${reset}<div class="topbar" style="position:fixed;top:0;left:0;right:0;height:50px;background:#ddd">Menu</div>${'<p>line of text</p>'.repeat(80)}`;
    const [finding, ...rest] = findings(await captureHtml(html), 'fixed-chrome-leak');
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ severity: 'warn', selector: '.topbar', message: 'Fixed element repeats on all 2 pages and covers content' });
    expect(finding!.fix).toEqual([{ selector: '.topbar', declarations: { display: 'none' } }]);
  });

  test('navigation and buttons print, reported once for the outer element', async () => {
    const all = findings(await captureHtml('<nav class="menu"><button>Open</button></nav><p>x</p><button class="buy">Buy</button>'), 'fixed-chrome-leak');
    expect(all.map((f) => f.selector)).toEqual(['.menu', '.buy']);
  });

  test('content that shares a class with a sticky panel is never hidden', async () => {
    const html = '<aside class="card toc" style="position:sticky;top:0">Contents</aside><div class="card">TOTAL 900 EUR</div>';
    const [finding, ...rest] = findings(await captureHtml(html), 'fixed-chrome-leak');
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ selector: 'aside.card', fix: [{ selector: 'aside.card', declarations: { display: 'none' } }] });
  });

  test('a sticky site header does not take the invoice header with it', async () => {
    const html = '<header style="position:sticky;top:0">Site</header><article><header>INVOICE 42</header><p>x</p></article>';
    const [finding, ...rest] = findings(await captureHtml(html), 'fixed-chrome-leak');
    expect(rest).toEqual([]);
    expect(finding!.fix).toEqual([{ selector: 'body > header', declarations: { display: 'none' } }]);
  });

  test('content matched through a second class is noticed too', async () => {
    const html = '<div class="panel" style="position:sticky;top:0">Filters</div><div class="invoice panel">TOTAL 900 EUR</div>';
    expect(findings(await captureHtml(html), 'fixed-chrome-leak').map((f) => f.selector)).toEqual(['body > div:nth-of-type(1)']);
  });

  test('a container without a height of its own is not empty', async () => {
    const html = '<div class="bar" style="position:sticky;top:0">Menu</div><p>x</p><div class="bar"><div style="float:left">TOTAL 900 EUR</div></div>';
    const [finding, ...rest] = findings(await captureHtml(html), 'fixed-chrome-leak');
    expect(rest).toEqual([]);
    expect(finding!.fix).toEqual([{ selector: 'body > div:nth-of-type(1)', declarations: { display: 'none' } }]);
  });

  test('buttons that all leak share one finding', async () => {
    const all = findings(await captureHtml('<button class="buy">Buy</button><p>x</p><button class="buy">Sell</button>'), 'fixed-chrome-leak');
    expect(all.map((f) => [f.selector, f.count])).toEqual([['.buy', 2]]);
  });

  test('a fixed button is interactive itself, a fixed footer line is not', async () => {
    const html = '<p>x</p><button class="chat" style="position:fixed;bottom:0;right:0">Chat</button><div class="foot" style="position:fixed;bottom:0;left:0">Acme Ltd</div>';
    const all = findings(await captureHtml(html), 'fixed-chrome-leak');
    expect(all.map((f) => [f.selector, f.severity, f.fix !== null])).toEqual([['.chat', 'warn', true], ['.foot', 'info', false]]);
  });

  test('chrome hidden for print and sticky table headers are quiet', async () => {
    const html = '<style>@media print{nav{display:none}}</style><nav>Menu</nav><table><thead><tr><th style="position:sticky;top:0">A</th></tr></thead></table>';
    expect(findings(await captureHtml(html), 'fixed-chrome-leak')).toEqual([]);
  });
});

describe('paper-size-parity', () => {
  const parity = async (lines: number) => {
    const html = `${reset}${'<p>line</p>'.repeat(lines)}`;
    return paperSizeParity(await Promise.all([captureHtml(html), captureHtml(html, { paper: 'letter' })]));
  };

  test('a page that only fits A4 is reported', async () => {
    expect((await parity(51)).map((f) => f.message)).toEqual(['1 page on A4 but 2 on US Letter']);
  });

  test('the same number of pages is quiet, even when they break elsewhere', async () => {
    expect(await parity(40)).toEqual([]);
    expect(await parity(80)).toEqual([]);
  });
});

describe('inside a shadow root', () => {
  test('the finding explains why there is no patch', async () => {
    const html = '<site-menu><template shadowrootmode="open"><nav>Menu</nav></template></site-menu><p>x</p>';
    const page = '<script>const t=document.querySelector("template");if(t){const h=t.parentElement;h.attachShadow({mode:"open"}).append(t.content);t.remove()}</script>';
    const [finding] = findings(await captureHtml(html + page), 'fixed-chrome-leak');
    expect(finding).toMatchObject({ selector: 'body > site-menu >>> nav', fix: null });
    expect(finding!.advice).toContain('Hide interface elements');
    expect(finding!.advice).toContain('shadow root');
  });
});

describe('dark-ink-bomb', () => {
  test('a dark body, with only the unreadable text recoloured', async () => {
    const html = '<style>body{background:#0b1020;color:#e6e9f2}.muted{color:#aab}.chip{background:#ffd166;color:#111}</style><p>One</p><p class="muted">Two</p><p class="chip">Three</p>';
    const [finding] = findings(await captureHtml(html), 'dark-ink-bomb');
    expect(finding).toMatchObject({ severity: 'warn', selector: 'body' });
    expect(finding!.evidence).toMatch(/\d\d% of page 1/);
    expect(finding!.fix).toEqual([
      { selector: 'body', declarations: { background: '#fff', color: '#111' } },
      { selector: '.muted', declarations: { color: '#111' } },
    ]);
  });

  test('a dark gradient is found and cleared like a dark colour', async () => {
    const html = '<style>body{background:linear-gradient(#0b1020,rgb(20 30 60));color:#e6e9f2}</style><p>One</p>';
    const result = await captureHtml(html);
    const [finding, ...rest] = findings(result, 'dark-ink-bomb');
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ selector: 'body', fix: [{ selector: 'body', declarations: { background: '#fff', color: '#111' } }] });
    expect(findings(result, 'background-loss')).toEqual([]);
  });

  test('a light gradient and a see-through shade are not dark surfaces', async () => {
    const block = 'height:500px;background:#111';
    for (const image of ['linear-gradient(#fff,#eef)', 'linear-gradient(transparent,rgb(0 0 0 / .4))']) {
      const html = `<main class="page" style="background-image:${image}"><div class="art" style="${block}"></div></main>`;
      expect(findings(await captureHtml(html), 'dark-ink-bomb').map((f) => f.selector)).toEqual(['.art']);
    }
  });

  test('a dark banner is not an ink bomb', async () => {
    expect(findings(await captureHtml('<header style="background:#111;color:#fff;height:120px">Acme</header>'), 'dark-ink-bomb')).toEqual([]);
  });

  test('the bomb is not also reported as a lost background', async () => {
    const html = '<main class="dash" style="background:#0b1020;color:#fff;height:900px">x</main>';
    expect(findings(await captureHtml(html), 'background-loss')).toEqual([]);
  });
});
