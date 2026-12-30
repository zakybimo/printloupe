import type { Capture } from '../browser/captured.js';
import type { ElementFacts } from '../browser/inpage.js';
import type { CssRule } from '../core/types.js';
import { hasAncestor, percent, points, selectorFor, type Hit } from './model.js';

export function horizontalOverflow(capture: Capture): Hit[] {
  const { elements, fragments, sheets, scale, shrunk } = capture;
  const { printable } = sheets[0]!;
  const sheetWidth = printable.width / 0.75;
  const edge = printable.x + printable.width;
  const hits: Hit[] = [];
  const reported = new Set<number>();
  const report = (index: number, hit: Omit<Hit, 'element' | 'locations'>, locations = fragments[index]!) => {
    reported.add(index);
    hits.push({ element: elements[index]!, locations, ...hit });
  };

  const offSheet = (i: number) => {
    const { ownText, replaced, rect, visible } = elements[i]!;
    return visible && fragments[i]!.length === 0 && (ownText || replaced) && rect.left * scale >= sheetWidth - 1;
  };
  const boxless = (i: number) => elements[i]!.rect.width === 0 && elements[i]!.rect.height === 0;
  /** Undoes the positioning of this element, and of others in its group only if they are off the sheet too. */
  const backInFlow = (index: number): CssRule[] => [
    { selector: selectorFor(capture, index, (i) => offSheet(i) || boxless(i)), declarations: { position: 'static' } },
  ];

  elements.forEach((element, i) => {
    if (!element.visible || i < 2) return;
    if (element.scrollCut > 1) {
      report(i, {
        severity: 'error',
        message: 'Paper cannot scroll, so part of this is cut off',
        evidence: `${Math.round(element.scrollCut)}px of content is hidden inside this scroll container.`,
        fix: unscroll(elements, i, selectorFor(capture, i, (match) => elements[match]!.scrollCut > 1 || boxless(match))),
        advice: 'Let the container show its full width when printing, and let its content wrap.',
      });
      return;
    }
    if (element.clipped || hasAncestor(elements, i, (up) => reported.has(up))) return;

    const past = Math.max(0, ...fragments[i]!.map((f) => f.x + f.width - edge));
    if (past > 1.5) {
      report(i, {
        severity: 'error',
        message: 'Wider than the sheet can hold, so its right side is cut off',
        evidence: `Extends ${points(past)} past the printable edge, after Chromium already shrank the page to ${percent(scale)}.`,
        fix: contain(element),
        advice: 'Cap the width when printing.',
      });
    } else if (offSheet(i)) {
      const place = { page: 1, x: edge - 6, y: printable.y, width: 6, height: printable.height };
      report(
        i,
        {
          severity: 'error',
          message: 'Never reaches the paper',
          evidence: `Starts ${Math.round(element.rect.left)}px from the left of a ${Math.round(sheetWidth)}px wide sheet.`,
          fix: element.position === 'absolute' ? backInFlow(i) : contain(element),
          advice: 'Bring the element back into the flow when printing.',
        },
        [place],
      );
    }
  });
  if (!shrunk) return hits;

  const tooWide = (i: number) => elements[i]!.rect.right > sheetWidth + 1 && i >= 2;
  const textSpills = (i: number) => {
    const { ownText, spill, rect } = elements[i]!;
    return ownText && spill > 1 && rect.left + rect.width + spill > sheetWidth + 1;
  };
  elements.forEach((element, i) => {
    if (!element.visible || element.clipped || reported.has(i)) return;
    if (!tooWide(i) && !textSpills(i)) return;
    if (hasAncestor(elements, i, (up) => reported.has(up) || (tooWide(up) && elements[up]!.visible))) return;
    const width = tooWide(i) ? element.rect.right : element.rect.left + element.rect.width + element.spill;
    report(i, {
      severity: 'warn',
      message: `Too wide, so Chromium prints the whole page at ${percent(scale)}`,
      evidence: `Reaches ${Math.round(width)}px on a sheet that is ${Math.round(sheetWidth)}px wide.`,
      fix: contain(element),
      advice: 'Cap the width when printing, or every font on the page comes out smaller.',
    });
  });
  return hits;
}

function contain(element: ElementFacts): CssRule[] {
  if (element.tag === 'table') {
    return [
      { selector: element.group, declarations: { width: '100%', 'min-width': '0' } },
      { selector: `${element.group} :is(th, td)`, declarations: { 'white-space': 'normal', 'overflow-wrap': 'break-word' } },
    ];
  }
  const declarations: Record<string, string> = { 'max-width': '100%', 'min-width': '0' };
  if (element.nowrap || element.spill > 1) Object.assign(declarations, { 'white-space': 'normal', 'overflow-wrap': 'break-word' });
  return [{ selector: element.group, declarations }];
}

function unscroll(elements: ElementFacts[], index: number, selector: string): CssRule[] {
  const container = elements[index]!;
  const rules: CssRule[] = [{ selector, declarations: { overflow: 'visible' } }];
  if (container.nowrap) Object.assign(rules[0]!.declarations, { 'white-space': 'normal', 'overflow-wrap': 'break-word' });
  const wide = elements.find((element, i) => element.rect.width > container.rect.width + 1 && hasAncestor(elements, i, (up) => up === index));
  return wide ? [...rules, ...contain(wide)] : rules;
}
