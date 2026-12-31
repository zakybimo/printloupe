import { plural } from '../audit/model.js';
import { PAPERS } from '../core/paper.js';
import type { AuditSummary, CheckResult, CssTrial, Finding } from '../core/types.js';
import { describeHarm, describePatch, everyFinding, printableLines, some } from '../report/shared.js';
import { overview } from '../report/terminal.js';

/** Findings in one result, shared by its papers. A model works through a few at a time, and every line costs it context. */
const LISTED = 40;
const LONGEST_LINE = 600;
const LARGEST_PATCH = 16 * 1024;

export function checkText(result: CheckResult): string {
  const lines = shortOverview(result);
  if (result.patch && everyFinding(result).length > 0) {
    const { css } = result.patch;
    lines.push(clip(describePatch(result)!));
    if (css.length <= LARGEST_PATCH) lines.push('', '```css', css.trimEnd(), '```');
    else lines.push(`The patch is ${Math.ceil(css.length / 1024)} KB, which is too long to show here. Fix some problems and check again, or run "printloupe check --markdown" on the page.`);
  }
  return printableLines(lines.join('\n'));
}

export function trialText(trial: CssTrial): string {
  const cleared = [...new Set(trial.cleared.map(({ rule, selector }) => `${rule} on ${selector}`))];
  const pages = trial.pages.map(({ paper, before, after }) => `${PAPERS[paper].label} ${before} to ${after}`);
  const lines = [
    'Compared with the page without this CSS:',
    `Pages: ${pages.join(', ')}.`,
    `The CSS clears ${cleared.length > 0 ? some(cleared) : 'nothing'}.`,
    ...describeHarm(trial),
  ];
  return printableLines([...shortOverview(trial), '', ...lines.map(clip)].join('\n'));
}

/** Names come from the page, and nothing limits their length there. */
export function clip(text: string): string {
  return text.length > LONGEST_LINE ? `${text.slice(0, LONGEST_LINE)}...` : text;
}

function shortOverview(result: AuditSummary): string[] {
  const each = Math.floor(LISTED / result.papers.length);
  const papers = result.papers.map((paper) => ({ ...paper, findings: pick(paper.findings, each) }));
  const lines = overview({ ...result, papers }).map(clip);
  const listed = new Set(papers.flatMap(({ findings }) => findings));
  const left = result.papers.flatMap(({ findings }) => findings.filter((finding) => !listed.has(finding)));
  if (left.length > 0) {
    const rules = [...new Set(left.map(({ rule }) => rule))].map((rule) => `${left.filter((finding) => finding.rule === rule).length} ${rule}`);
    lines.push(`${plural(left.length, 'more finding')} ${left.length === 1 ? 'is' : 'are'} not listed: ${rules.join(', ')}.`);
  }
  return lines;
}

/** Takes findings from every rule in turn, so that one common problem does not hide the others. */
function pick(findings: Finding[], limit: number): Finding[] {
  const counts = new Map<string, number>();
  const turns = findings.map((finding) => {
    const turn = counts.get(finding.rule) ?? 0;
    counts.set(finding.rule, turn + 1);
    return { finding, turn };
  });
  const picked = new Set(turns.sort((a, b) => a.turn - b.turn).slice(0, limit).map(({ finding }) => finding));
  return findings.filter((finding) => picked.has(finding));
}
