import type { Capture } from '../browser/captured.js';
import type { ElementFacts, Rgba } from '../browser/inpage.js';
import type { CssRule, Finding, Fragment, RuleId, Severity } from '../core/types.js';

export interface Hit {
  element: ElementFacts;
  /** What the finding is grouped by. Defaults to the element's own group. */
  selector?: string;
  severity: Severity;
  message: string;
  evidence: string;
  locations: Fragment[];
  fix: CssRule[] | null;
  advice: string;
}

export const SEVERITIES: Severity[] = ['error', 'warn', 'info'];

/** Collapses hits that share a selector into one finding, keeping the most severe wording. */
export function toFindings(rule: RuleId, hits: Hit[]): Finding[] {
  const groups = new Map<string, Hit[]>();
  for (const hit of hits) {
    const selector = hit.selector ?? hit.element.group;
    const group = groups.get(selector);
    if (group) group.push(hit);
    else groups.set(selector, [hit]);
  }
  return [...groups].map(([selector, members]) => {
    const lead = members.reduce((a, b) => (SEVERITIES.indexOf(b.severity) < SEVERITIES.indexOf(a.severity) ? b : a));
    const rules = new Map(members.flatMap((hit) => hit.fix ?? []).map((rule) => [JSON.stringify(rule), rule]));
    const fix = [...rules.values()].filter(({ selector }) => !selector.includes('>>>'));
    const walledOff = fix.length < rules.size;
    return {
      id: `${rule}:${selector}`,
      rule,
      severity: lead.severity,
      selector,
      message: lead.message,
      evidence: lead.evidence,
      count: members.length,
      locations: joinNeighbours(members.flatMap((hit) => hit.locations)),
      fix: fix.length > 0 ? fix : null,
      advice: walledOff ? `${lead.advice} A patch cannot reach into a shadow root, so this rule belongs in the component's own styles.` : lead.advice,
    };
  });
}

/** Cells of one table row are separate elements, but a reader sees one strip. */
function joinNeighbours(locations: Fragment[]): Fragment[] {
  const joined: Fragment[] = [];
  for (const next of locations) {
    const last = joined.at(-1);
    const sameStrip = last?.page === next.page && Math.abs(last.y - next.y) < 1 && Math.abs(last.height - next.height) < 1;
    if (sameStrip && Math.abs(last.x + last.width - next.x) < 3) last.width = next.x + next.width - last.x;
    else joined.push({ ...next });
  }
  return joined;
}

export function hasAncestor(elements: ElementFacts[], index: number, test: (ancestor: number) => boolean): boolean {
  for (let up = elements[index]!.parent; up >= 0; up = elements[up]!.parent) {
    if (test(up)) return true;
  }
  return false;
}

/** The broadest selector for an element whose every match passes the test, so a fix never reaches anything else. */
export function selectorFor({ elements, shared }: Pick<Capture, 'elements' | 'shared'>, index: number, fits: (match: number) => boolean): string {
  const { group, tag, step } = elements[index]!;
  const matches = shared.get(group);
  if (!matches || matches.every((i) => i >= 0 && fits(i))) return group;
  const sameTag = /^\.\S+$/.test(group) && matches.every((i) => i >= 0 && (elements[i]!.tag !== tag || fits(i)));
  return sameTag ? `${step.replace(/:nth-of-type\(\d+\)$/, '')}${group}` : uniqueSelector(elements, index);
}

/** Matches this element only. */
export function uniqueSelector(elements: ElementFacts[], index: number): string {
  const { group, alone, step, parent } = elements[index]!;
  return alone || parent < 0 ? group : `${uniqueSelector(elements, parent)} > ${step}`;
}

/** Elements that leave something on paper, by themselves or through what they contain. */
export function printing({ elements, fragments }: Pick<Capture, 'elements' | 'fragments'>): Set<number> {
  const found = new Set<number>();
  elements.forEach((element, i) => {
    if (!element.visible || fragments[i]!.length === 0) return;
    for (let up = i; up >= 0 && !found.has(up); up = elements[up]!.parent) found.add(up);
  });
  return found;
}

/** The value makes the page end there. Values such as `avoid-page` and `column` do not. */
export const isForcedBreak = (value: string): boolean => /^(?:page|left|right|recto|verso|always|all)$/.test(value);

/** Something a reader would see, in the normal flow of the document. */
export function isContent({ elements, fragments }: Capture, index: number): boolean {
  const element = elements[index]!;
  return element.visible && (element.ownText || element.replaced) && element.fixedRoot < 0 && fragments[index]!.length > 0;
}

export function wholeSheet({ sheets }: Capture, page: number): Fragment {
  return { page, ...sheets[page - 1]!.printable };
}

export const luma = ([r, g, b]: Rgba): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const isDark = (color: Rgba): boolean => color[3] > 0.5 && luma(color) < 70;

export const WHITE: Rgba = [255, 255, 255, 1];
/** WCAG AA for text of normal size. */
export const READABLE = 4.5;

/** WCAG contrast ratio of a text colour on an opaque background. */
export function contrast(text: Rgba, background: Rgba): number {
  const seen = text.map((channel, i) => channel * text[3] + background[i]! * (1 - text[3]));
  const [a, b] = [luminance(seen), luminance(background)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function luminance(color: number[]): number {
  const [r, g, b] = color.map((channel) => (channel <= 10.31475 ? channel / 3294.6 : ((channel / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const percent = (ratio: number): string => `${Math.round(ratio * 100)}%`;
export const points = (value: number): string => `${Math.round(value)}pt`;
export const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;
