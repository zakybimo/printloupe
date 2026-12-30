import type { CheckResult, Finding } from '../core/types.js';
import { countSuffix, describeInk, describePatch, describeSetup, everyFinding, plural, printableLines } from './shared.js';

const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
/** A code span with a longer fence than any run of backticks inside it. */
const code = (text: string) => {
  const fence = '`'.repeat(1 + Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length)));
  const pad = /^`|`$/.test(text) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
};

export function markdownReport(result: CheckResult): string {
  const { error, warn } = result.summary;
  const lines = [`## Print check: ${plural(error, 'error')}, ${plural(warn, 'warning')}`, '', `${code(result.target)} in ${result.browser}`, ''];
  const table = (findings: Finding[]) => [
    '| Severity | Rule | Problem | Selector | Page |',
    '| --- | --- | --- | --- | --- |',
    ...findings.map((finding) => {
      const pages = [...new Set(finding.locations.map(({ page }) => page))].join(', ');
      return `| ${finding.severity} | \`${finding.rule}\` | ${cell(finding.message)}${countSuffix(finding)} | ${code(cell(finding.selector))} | ${pages} |`;
    }),
    '',
  ];
  for (const inspection of result.papers) {
    lines.push(`### ${describeSetup(inspection)}`, '', describeInk(inspection), '', ...inspection.notices.map((notice) => `> ${notice}\n`));
    lines.push(...(inspection.findings.length > 0 ? table(inspection.findings) : ['No problems found.', '']));
  }
  if (result.crossPaper.length > 0) lines.push('### Across papers', '', ...table(result.crossPaper));
  if (result.patch && everyFinding(result).length > 0) {
    lines.push(describePatch(result, code)!, '', '<details><summary>Print patch</summary>', '', '```css', result.patch.css.trimEnd(), '```', '', '</details>', '');
  }
  return printableLines(lines.join('\n'));
}
