import { expect, test } from 'vitest';
import { buildPatch } from '../../src/patch.js';
import type { Finding } from '../../src/core/types.js';

const finding = (id: string, fix: Finding['fix']): Finding => ({
  id, rule: 'split-element', severity: 'warn', selector: '.x', message: '', evidence: '', count: 1, locations: [], fix, advice: '',
});

test('writes one print block, joining rules that share a selector or a body', () => {
  const css = buildPatch([
    finding('a', [{ selector: '.card', declarations: { 'break-inside': 'avoid' } }]),
    finding('b', [{ selector: '.items tr', declarations: { 'break-inside': 'avoid' } }]),
    finding('c', [{ selector: '.nav', declarations: { display: 'none' } }]),
    finding('d', [{ selector: '.card', declarations: { 'print-color-adjust': 'exact' } }]),
    finding('e', null),
  ]);
  expect(css).toBe(`@media print {
  .card {
    break-inside: avoid;
    print-color-adjust: exact;
  }

  .items tr {
    break-inside: avoid;
  }

  .nav {
    display: none !important;
  }
}
`);
});

test('selectors with the same declarations share a rule', () => {
  const css = buildPatch([
    finding('a', [{ selector: 'h2', declarations: { 'break-after': 'avoid' } }]),
    finding('b', [{ selector: 'h3', declarations: { 'break-after': 'avoid' } }]),
  ]);
  expect(css).toBe('@media print {\n  h2,\n  h3 {\n    break-after: avoid;\n  }\n}\n');
});

test('only the chosen findings are included', () => {
  const all = [
    finding('a', [{ selector: '.a', declarations: { display: 'none' } }]),
    finding('b', [{ selector: '.b', declarations: { display: 'none' } }]),
  ];
  expect(buildPatch(all, ['b'])).not.toContain('.a');
  expect(buildPatch(all, [])).toBe('');
});

test('a hidden element needs nothing else', () => {
  const all = [
    finding('a', [{ selector: '.nav', declarations: { display: 'none' } }]),
    finding('b', [{ selector: '.nav', declarations: { color: '#111' } }]),
  ];
  expect(buildPatch(all)).toBe('@media print {\n  .nav {\n    display: none !important;\n  }\n}\n');
  expect(buildPatch(all, ['b'])).toContain('color: #111 !important');
});
