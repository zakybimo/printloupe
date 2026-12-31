import { styleText } from 'node:util';
import type { AuditSummary, CheckResult, Finding } from '../core/types.js';
import { countSuffix, describeInk, describePatch, describeSetup, everyFinding, plural, printable } from './shared.js';

const COLORS = { error: 'red', warn: 'yellow', info: 'cyan', note: 'dim' } as const;

export function terminalReport(result: CheckResult, options: { color: boolean }): string {
  const lines = overview(result, options);
  const patch = everyFinding(result).length > 0 ? describePatch(result) : null;
  if (patch) lines.push(`${printable(patch)} See it with "printloupe inspect", or get the CSS from --markdown or --json.`);
  return `${lines.join('\n')}\n`;
}

/** The pages, the findings with what was measured, and the totals. */
export function overview(result: AuditSummary, { color } = { color: false }): string[] {
  const paint = (format: Parameters<typeof styleText>[0], text: string) => (color ? styleText(format, printable(text), { validateStream: false }) : printable(text));
  const label = (kind: keyof typeof COLORS) => paint(COLORS[kind], kind.padEnd(5));
  const describe = (finding: Finding) => [
    `  ${label(finding.severity)}  ${paint('bold', finding.rule)}  ${printable(finding.message)}${countSuffix(finding)}`,
    `         ${printable(finding.selector)}  ${paint('dim', finding.evidence)}`,
    ...(finding.fix ? [] : [`         ${paint('dim', finding.advice)}`]),
  ];

  const lines = [paint('bold', result.target), paint('dim', result.browser), ''];
  for (const inspection of result.papers) {
    lines.push(describeSetup(inspection), `  ${paint('dim', describeInk(inspection))}`);
    for (const notice of inspection.notices) lines.push(`  ${label('note')}  ${printable(notice)}`);
    lines.push(...inspection.findings.flatMap(describe), '');
  }
  if (result.crossPaper.length > 0) lines.push('Across papers', ...result.crossPaper.flatMap(describe), '');

  if (everyFinding(result).length === 0) {
    lines.push(paint('green', 'No print problems found.'));
  } else {
    const { error, warn, info } = result.summary;
    lines.push(`${plural(error, 'error')}, ${plural(warn, 'warning')}${info > 0 ? `, ${info} for information` : ''}`);
  }
  return lines;
}
