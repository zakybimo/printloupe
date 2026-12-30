import { expect, test } from 'vitest';
import type { View } from '../../src/core/api.js';
import type { Finding, Inspection, PaperName } from '../../src/core/types.js';
import { mergeFindings } from '../../workbench/src/findings.js';

const finding = (id: string, severity: Finding['severity'], page: number): Finding => ({
  id, rule: 'split-element', severity, selector: id, message: `${id} on ${page}`, evidence: '', count: 1, fix: null, advice: '',
  locations: [{ page, x: 0, y: 0, width: 1, height: 1 }],
});
const paper = (name: PaperName, findings: Finding[]): Inspection => ({
  setup: { paper: name, orientation: 'portrait', margins: 'default', widthMm: 1, heightMm: 1, marginMm: 0 }, sheets: [], scale: 1, notices: [], findings,
});

test('one entry per problem, with its places on every paper', () => {
  const view: View = { id: 'v', papers: [paper('a4', [finding('a', 'warn', 1), finding('b', 'error', 2)]), paper('letter', [finding('a', 'warn', 3)])], crossPaper: [] };
  const merged = mergeFindings(view, null);
  expect(merged.map((f) => [f.id, f.cleared, f.places.map((p) => [p.paper, p.page])])).toEqual([
    ['b', false, [['a4', 2]]],
    ['a', false, [['a4', 1], ['letter', 3]]],
  ]);
});

test('a preview marks cleared problems and adds the ones it caused', () => {
  const base: View = { id: 'v', papers: [paper('a4', [finding('a', 'error', 1), finding('b', 'warn', 1)])], crossPaper: [] };
  const preview: View = { id: 'p', papers: [paper('a4', [finding('b', 'warn', 2), finding('c', 'warn', 1)])], crossPaper: [] };
  expect(mergeFindings(base, preview).map((f) => [f.id, f.cleared, f.places.map((p) => p.page)])).toEqual([
    ['a', true, []],
    ['b', false, [2]],
    ['c', false, [1]],
  ]);
});

test('a finding keeps the places it has without the patch, for the left side of a comparison', () => {
  const base: View = { id: 'v', papers: [paper('a4', [finding('a', 'error', 1), finding('b', 'warn', 1)])], crossPaper: [] };
  const preview: View = { id: 'p', papers: [paper('a4', [finding('b', 'warn', 2), finding('c', 'warn', 1)])], crossPaper: [] };
  expect(mergeFindings(base, preview).map((f) => [f.id, f.before.map((p) => p.page)])).toEqual([['a', [1]], ['b', [1]], ['c', []]]);
});
