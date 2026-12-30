import type { Finding } from './core/types.js';

/** Hints that add something the page never set. Everything else has to beat the page's own rules. */
const isHint = (property: string, value: string) => value === 'avoid' || property === 'zoom' || property.endsWith('print-color-adjust');

/** Builds the print stylesheet for all findings, or only for the ids given. */
export function buildPatch(findings: Finding[], ids?: string[]): string {
  const bySelector = new Map<string, Map<string, string>>();
  for (const finding of findings) {
    if (ids && !ids.includes(finding.id)) continue;
    for (const { selector, declarations } of finding.fix ?? []) {
      const merged = bySelector.get(selector) ?? new Map<string, string>();
      for (const [property, value] of Object.entries(declarations)) merged.set(property, value);
      bySelector.set(selector, merged);
    }
  }

  const byBody = new Map<string, string[]>();
  for (const [selector, declarations] of bySelector) {
    const needed = [...declarations].filter(([property]) => property === 'display' || declarations.get('display') !== 'none');
    const body = needed
      .map(([property, value]) => `    ${property}: ${value}${isHint(property, value) ? '' : ' !important'};`)
      .join('\n');
    byBody.set(body, [...(byBody.get(body) ?? []), selector]);
  }
  if (byBody.size === 0) return '';
  const rules = [...byBody].map(([body, selectors]) => `  ${selectors.join(',\n  ')} {\n${body}\n  }`);
  return `@media print {\n${rules.join('\n\n')}\n}\n`;
}
