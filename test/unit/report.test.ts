import { describe, expect, test } from 'vitest';
import type { CheckResult, Finding } from '../../src/core/types.js';
import { htmlReport } from '../../src/report/html.js';
import { markdownReport } from '../../src/report/markdown.js';
import { terminalReport } from '../../src/report/terminal.js';
import type { Audit, Session } from '../../src/session.js';

const finding = (extra: Partial<Finding> = {}): Finding => ({
  id: 'split-element:.items tr', rule: 'split-element', severity: 'error', selector: '.items tr', message: 'Table row is cut between pages 1 and 2',
  evidence: '32pt of its 56pt height is on page 1.', count: 2, locations: [{ page: 1, x: 0, y: 0, width: 1, height: 1 }],
  fix: [{ selector: '.items tr', declarations: { 'break-inside': 'avoid' } }], advice: 'Move it.', ...extra,
});
const result = (findings: Finding[], extra: Partial<CheckResult> = {}): CheckResult => ({
  tool: 'printloupe', version: '0.1.0', target: 'file:///x/invoice.html', browser: 'Chrome (160)',
  papers: [{ setup: { paper: 'a4', orientation: 'portrait', margins: 'default', widthMm: 210, heightMm: 297, marginMm: 10 }, sheets: [1, 2].map((page) => ({ page, widthPt: 595, heightPt: 842, printable: { x: 0, y: 0, width: 1, height: 1 }, inkPercent: 10 + page, inkPercentNoBg: 7 + page })), scale: 1, findings, notices: ['A notice.'] }],
  crossPaper: [], summary: { error: findings.length, warn: 0, info: 0 }, patch: null, ...extra,
});

test('terminal output leads with the page count and ends with a verdict', () => {
  const text = terminalReport(result([finding()], { patch: { css: 'x', followUps: [], remaining: [], introduced: [], hidden: [], unreadable: [], pages: [{ paper: 'a4', before: 3, after: 2 }] } }), { color: false });
  expect(text).toContain('A4 portrait, default margins: 2 pages');
  expect(text).toContain('error  split-element  Table row is cut between pages 1 and 2 (2 elements)');
  expect(text).toContain('.items tr');
  expect(text).toContain('note   A notice.');
  expect(text).toContain('1 error, 0 warnings');
  expect(text).toContain('The generated patch clears all of them (A4: 3 to 2 pages).');
});

test('text and markdown name the ink on each sheet, with and without background graphics', () => {
  const line = 'Ink per page: 11%, 12%. Without background graphics: 8%, 9%.';
  expect(terminalReport(result([]), { color: false })).toContain(line);
  expect(markdownReport(result([]))).toContain(line);
});

test('a long document gets the average ink and the heaviest page instead of a long list', () => {
  const long = result([]);
  const [sheet] = long.papers[0]!.sheets;
  long.papers[0]!.sheets = Array.from({ length: 9 }, (_, i) => ({ ...sheet!, page: i + 1, inkPercent: i === 6 ? 90 : 0, inkPercentNoBg: 4 }));
  expect(terminalReport(long, { color: false })).toContain('Ink per page: 10% on average, at most 90% (page 7). Without background graphics: 4% on average.');
});

test('the HTML report puts the ink under each sheet', async () => {
  const session = { engine: { rasterize: () => ({ width: 1, height: 1, data: new Uint8Array(4) }) } } as unknown as Session;
  const all = result([]);
  const audit = { renders: [{ inspection: all.papers[0]!, capture: { pdf: { on: new Uint8Array() } } }], crossPaper: [] } as unknown as Audit;
  const html = await htmlReport(all, audit, session);
  expect(html).toContain('<figcaption>Page 1 of 2 - 11% ink, 8% without backgrounds</figcaption>');
});

test('terminal output for a clean page', () => {
  expect(terminalReport(result([]), { color: false })).toContain('No print problems found.');
});

test('text from the page cannot send control codes to the terminal', () => {
  const hostile = 'Title \u001b]0;owned\u0007\u001b[31mred\u009b2J\u202e\r';
  const all = result([finding({ evidence: hostile, message: hostile, selector: hostile, advice: hostile, fix: null })], { target: hostile, browser: hostile });
  const text = terminalReport(all, { color: false });
  expect(text).toContain('Title red');
  expect(text.replaceAll('\n', '')).not.toMatch(/[\p{Cc}\u202e]/u);
});

test('a partial patch says what is left', () => {
  const patch = { css: 'x', followUps: [], remaining: ['b'], introduced: [], hidden: [], unreadable: [], pages: [{ paper: 'a4' as const, before: 2, after: 2 }] };
  const text = terminalReport(result([finding(), finding({ id: 'b' })], { patch }), { color: false });
  expect(text).toContain('The generated patch clears 1 of 2.');
});

test('markdown escapes table syntax and includes the patch', () => {
  const css = '@media print {}\n';
  const text = markdownReport(result([finding({ selector: 'a|b', message: 'x | y' })], { patch: { css, followUps: [], remaining: [], introduced: [], hidden: [], unreadable: [], pages: [] } }));
  expect(text).toContain('| error | `split-element` | x \\| y (2 elements) | `a\\|b` | 1 |');
  expect(text).toContain('```css\n@media print {}\n```');
});

describe('a patch that is not a clean win says so', () => {
  const pages = [{ paper: 'a4' as const, before: 1, after: 4 }];
  const base = { css: 'x', followUps: [], remaining: [], introduced: [], hidden: [], unreadable: [], pages };
  const introduced = [finding({ id: 'missing-thead-repeat:.t', rule: 'missing-thead-repeat', selector: '.t', fix: null })];
  const hidden = [{ paper: 'a4' as const, selector: '.total', text: 'TOTAL 900' }];

  test('new problems are counted and named', () => {
    const text = terminalReport(result([finding()], { patch: { ...base, remaining: ['missing-thead-repeat:.t'], introduced } }), { color: false });
    expect(text).not.toContain('all of them');
    expect(text).toContain('The generated patch clears 1 of 1 (A4: 1 to 4 pages). It adds 1 new problem: missing-thead-repeat on .t.');
  });

  test('hidden content is named', () => {
    const text = terminalReport(result([finding()], { patch: { ...base, hidden } }), { color: false });
    expect(text).not.toContain('all of them');
    expect(text).toContain('It also hides content that printed before: .total.');
  });

  test('text that became hard to read is named', () => {
    const text = terminalReport(result([finding()], { patch: { ...base, unreadable: hidden } }), { color: false });
    expect(text).not.toContain('all of them');
    expect(text).toContain('It also makes text or graphics hard to read: .total.');
  });

  test('markdown and HTML carry the same warning, with selectors escaped', async () => {
    const odd = [{ paper: 'a4' as const, selector: '.a\\`b', text: '' }];
    const failed = result([finding()], { patch: { ...base, introduced, remaining: ['missing-thead-repeat:.t'], hidden: odd } });
    expect(markdownReport(failed)).toContain('It adds 1 new problem: missing-thead-repeat on `.t`. It also hides content that printed before: ``.a\\`b``.');
    const html = await htmlReport(failed, { renders: [], crossPaper: [] }, {} as Session);
    expect(html).toContain('It adds 1 new problem: missing-thead-repeat on .t.');
  });
});

test('a selector that ends in a backtick keeps its code span closed', () => {
  const odd = finding({ selector: '.a\\`' });
  expect(markdownReport(result([odd]))).toContain('| `` .a\\` `` |');
});

test('text from the page cannot reorder or control a markdown report', () => {
  const hostile = 'Total\u202e900\u009b2J\u001b[31m\u2066';
  const text = markdownReport(result([finding({ message: hostile, selector: hostile })], { target: hostile }));
  expect(text).toContain('Total900');
  expect(text.replaceAll('\n', '')).not.toMatch(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u);
});

test('text from the page cannot reorder or control an HTML report', async () => {
  const hostile = 'Total\u202e900\u009b2J\u001b[31m\u0007\u2066<i>';
  const css = '@media print {\n  .a { color: red }\n}\n';
  const patch = { css, followUps: [], remaining: [], introduced: [], hidden: [], unreadable: [], pages: [] };
  const all = result([], { target: hostile, browser: hostile, patch, crossPaper: [finding({ message: hostile, selector: hostile, evidence: hostile, advice: hostile })] });
  const html = await htmlReport(all, { renders: [], crossPaper: [] }, {} as Session);
  expect(html).toContain('Total900&#60;i&#62;');
  expect(html.replaceAll('\n', '')).not.toMatch(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u);
  expect(html).toContain('@media print {\n  .a { color: red }\n}');
});
