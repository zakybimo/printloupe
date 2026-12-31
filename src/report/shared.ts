import { stripVTControlCharacters } from 'node:util';
import { plural } from '../audit/model.js';
import { averageInk, inkOf } from '../core/ink.js';
import { PAPERS } from '../core/paper.js';
import type { AuditSummary, CheckResult, Finding, Inspection, LostContent, PrintChanges } from '../core/types.js';

export { plural };

/** Drops control codes and text direction overrides, so a page cannot restyle or reorder a report. */
export const printable = (text: string): string => stripVTControlCharacters(text).replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '');

/** The same for text of several lines, such as CSS. */
export const printableLines = (text: string): string => text.split('\n').map(printable).join('\n');

/** JSON that keeps such characters, written as escapes. */
export const printableJson = (value: unknown): string =>
  JSON.stringify(value, null, 2).replace(/[\u0080-\u009f\u202a-\u202e\u2066-\u2069]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);

export const countSuffix = ({ count }: Finding): string => (count > 1 ? ` (${count} elements)` : '');

export function describeSetup({ setup, sheets }: Inspection): string {
  return `${PAPERS[setup.paper].label} ${setup.orientation}, ${setup.margins} margins: ${plural(sheets.length, 'page')}`;
}

/** Longer documents get an average, because nobody reads a list of a hundred numbers. */
const LISTED_SHEETS = 8;

export function describeInk({ sheets }: Inspection): string {
  const heaviest = sheets.reduce((a, b) => (b.inkPercent > a.inkPercent ? b : a));
  const each = (backgrounds: boolean) => sheets.map((sheet) => `${inkOf(sheet, backgrounds)}%`).join(', ');
  const average = (backgrounds: boolean) => `${averageInk(sheets, backgrounds)}% on average`;
  const [on, off] = sheets.length > LISTED_SHEETS ? [`${average(true)}, at most ${heaviest.inkPercent}% (page ${heaviest.page})`, average(false)] : [each(true), each(false)];
  return `Ink per page: ${on}. Without background graphics: ${off}.`;
}

export function everyFinding(result: AuditSummary): Finding[] {
  return [...result.papers.flatMap(({ findings }) => findings), ...result.crossPaper];
}

/** Says what the patch achieved when it was printed. `code` formats selectors for the report at hand. */
export function describePatch(result: CheckResult, code = (selector: string) => selector): string | null {
  const { patch } = result;
  if (!patch) return null;
  const ids = [...new Set(everyFinding(result).map(({ id }) => id))];
  const cleared = ids.filter((id) => !patch.remaining.includes(id)).length;
  const changes = patch.pages
    .filter(({ before, after }) => before !== after)
    .map(({ paper, before, after }) => `${PAPERS[paper].label}: ${before} to ${plural(after, 'page')}`);
  const harm = describeHarm(patch, code);
  const clean = cleared === ids.length && harm.length === 0;
  return [`The generated patch clears ${clean ? 'all of them' : `${cleared} of ${ids.length}`}${changes.length > 0 ? ` (${changes.join(', ')})` : ''}.`, ...harm].join(' ');
}

/** A sentence for each way in which the CSS makes the print worse. */
export function describeHarm({ introduced, hidden, unreadable }: PrintChanges, code = (selector: string) => selector, most = 4): string[] {
  const sentences: string[] = [];
  if (introduced.length > 0) {
    sentences.push(`It adds ${plural(introduced.length, 'new problem')}: ${shortList(introduced.map(({ rule, selector }) => `${rule} on ${code(selector)}`), most)}.`);
  }
  const places = (content: LostContent[]) => shortList([...new Set(content.map(({ selector }) => code(selector)))], most);
  if (hidden.length > 0) sentences.push(`It also hides content that printed before: ${places(hidden)}.`);
  if (unreadable.length > 0) sentences.push(`It also makes text or graphics hard to read: ${places(unreadable)}.`);
  return sentences;
}

export const shortList = (names: string[], most: number): string => (names.length > most ? [...names.slice(0, most - 1), `${names.length - most + 1} more`] : names).join(', ');
