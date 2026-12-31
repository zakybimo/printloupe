import { plural } from '../audit/model.js';
import { PAPERS } from '../core/paper.js';
import type { AuditSummary, CheckResult, CssTrial, Finding, LostContent } from '../core/types.js';
import { countSuffix, describePatch, everyFinding, printableLines } from '../report/shared.js';
import { overview } from '../report/terminal.js';

/** Per paper. A model works through a few at a time, and every line costs it context. */
const LISTED = 30;

export function checkText(result: CheckResult): string {
  const lines = shortOverview(result);
  if (result.patch && everyFinding(result).length > 0) lines.push(describePatch(result)!, '', '```css', result.patch.css.trimEnd(), '```');
  return printableLines(lines.join('\n'));
}

export function trialText(trial: CssTrial): string {
  const { cleared, introduced, hidden, unreadable, pages } = trial;
  const problems = (findings: Finding[]) => findings.map((finding) => `${finding.rule} on ${finding.selector}${countSuffix(finding)}`);
  const places = (content: LostContent[]) => content.map(({ selector }) => selector);
  const lines = [
    ...shortOverview(trial),
    '',
    'Compared with the page without this CSS:',
    `Pages: ${pages.map(({ paper, before, after }) => `${PAPERS[paper].label} ${before} to ${after}`).join(', ')}.`,
    ...list('Cleared', problems(cleared)),
    ...list('New problems', problems(introduced)),
    ...list('Hides content that printed before', places(hidden)),
    ...list('Makes text or graphics hard to read', places(unreadable)),
  ];
  return printableLines(lines.join('\n'));
}

function shortOverview(result: AuditSummary): string[] {
  const papers = result.papers.map((paper) => ({ ...paper, findings: paper.findings.slice(0, LISTED) }));
  const left = result.papers.reduce((sum, { findings }) => sum + Math.max(0, findings.length - LISTED), 0);
  const lines = overview({ ...result, papers });
  if (left > 0) lines.push(`${plural(left, 'more finding')} ${left === 1 ? 'is' : 'are'} not listed. Fix these first and check again.`);
  return lines;
}

function list(label: string, items: string[]): string[] {
  const unique = [...new Set(items)];
  if (unique.length === 0) return [];
  const rest = unique.length > LISTED ? `, and ${unique.length - LISTED} more` : '';
  return [`${label}: ${unique.slice(0, LISTED).join(', ')}${rest}.`];
}
