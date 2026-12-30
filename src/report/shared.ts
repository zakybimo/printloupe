import { PAPERS } from '../core/paper.js';
import type { CheckResult, Finding, Inspection } from '../core/types.js';

export const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const countSuffix = ({ count }: Finding): string => (count > 1 ? ` (${count} elements)` : '');

export function describeSetup({ setup, sheets }: Inspection): string {
  return `${PAPERS[setup.paper].label} ${setup.orientation}, ${setup.margins} margins: ${plural(sheets.length, 'page')}`;
}

export function everyFinding(result: CheckResult): Finding[] {
  return [...result.papers.flatMap(({ findings }) => findings), ...result.crossPaper];
}

export function describePatch(result: CheckResult): string | null {
  const { patch } = result;
  if (!patch) return null;
  const ids = [...new Set(everyFinding(result).map(({ id }) => id))];
  const cleared = ids.filter((id) => !patch.remaining.includes(id)).length;
  const changes = patch.pages
    .filter(({ before, after }) => before !== after)
    .map(({ paper, before, after }) => `${PAPERS[paper].label}: ${before} to ${plural(after, 'page')}`);
  const amount = cleared === ids.length ? 'all of them' : `${cleared} of ${ids.length}`;
  return `The generated patch clears ${amount}${changes.length > 0 ? ` (${changes.join(', ')})` : ''}.`;
}
