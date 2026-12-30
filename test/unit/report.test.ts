import { expect, test } from 'vitest';
import type { CheckResult, Finding } from '../../src/core/types.js';
import { markdownReport } from '../../src/report/markdown.js';
import { terminalReport } from '../../src/report/terminal.js';

const finding = (extra: Partial<Finding> = {}): Finding => ({
  id: 'split-element:.items tr', rule: 'split-element', severity: 'error', selector: '.items tr', message: 'Table row is cut between pages 1 and 2',
  evidence: '32pt of its 56pt height is on page 1.', count: 2, locations: [{ page: 1, x: 0, y: 0, width: 1, height: 1 }],
  fix: [{ selector: '.items tr', declarations: { 'break-inside': 'avoid' } }], advice: 'Move it.', ...extra,
});
const result = (findings: Finding[], extra: Partial<CheckResult> = {}): CheckResult => ({
  tool: 'printloupe', version: '0.1.0', target: 'file:///x/invoice.html', browser: 'Chrome (160)',
  papers: [{ setup: { paper: 'a4', orientation: 'portrait', margins: 'default', widthMm: 210, heightMm: 297, marginMm: 10 }, sheets: [1, 2].map((page) => ({ page, widthPt: 595, heightPt: 842, printable: { x: 0, y: 0, width: 1, height: 1 } })), scale: 1, findings, notices: ['A notice.'] }],
  crossPaper: [], summary: { error: findings.length, warn: 0, info: 0 }, patch: null, ...extra,
});

test('terminal output leads with the page count and ends with a verdict', () => {
  const text = terminalReport(result([finding()], { patch: { css: 'x', followUps: [], remaining: [], pages: [{ paper: 'a4', before: 3, after: 2 }] } }), { color: false });
  expect(text).toContain('A4 portrait, default margins: 2 pages');
  expect(text).toContain('error  split-element  Table row is cut between pages 1 and 2 (2 elements)');
  expect(text).toContain('.items tr');
  expect(text).toContain('note   A notice.');
  expect(text).toContain('1 error, 0 warnings');
  expect(text).toContain('The generated patch clears all of them (A4: 3 to 2 pages).');
});

test('terminal output for a clean page', () => {
  expect(terminalReport(result([]), { color: false })).toContain('No print problems found.');
});

test('a partial patch says what is left', () => {
  const patch = { css: 'x', followUps: [], remaining: ['b'], pages: [{ paper: 'a4' as const, before: 2, after: 2 }] };
  const text = terminalReport(result([finding(), finding({ id: 'b' })], { patch }), { color: false });
  expect(text).toContain('The generated patch clears 1 of 2.');
});

test('markdown escapes table syntax and includes the patch', () => {
  const css = '@media print {}\n';
  const text = markdownReport(result([finding({ selector: 'a|b', message: 'x | y' })], { patch: { css, followUps: [], remaining: [], pages: [] } }));
  expect(text).toContain('| error | `split-element` | x \\| y (2 elements) | `a\\|b` | 1 |');
  expect(text).toContain('```css\n@media print {}\n```');
});
