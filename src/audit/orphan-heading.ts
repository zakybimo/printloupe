import type { Capture } from '../browser/captured.js';
import type { ElementFacts } from '../browser/inpage.js';
import { hasAncestor, isContent, isForcedBreak, points, type Hit } from './model.js';

export function orphanHeading(capture: Capture): Hit[] {
  const { elements, fragments, sheets } = capture;
  return elements.flatMap((element, i): Hit[] => {
    if (element.role !== 'heading' || !element.visible || element.fixedRoot >= 0) return [];
    const foot = fragments[i]!.at(-1);
    const next = elements.findIndex((_, j) => j > i && isContent(capture, j) && !hasAncestor(elements, j, (up) => up === i));
    if (!foot || next < 0 || fragments[next]![0]!.page <= foot.page) return [];
    if (forcedBreakBetween(elements, i, next)) return [];

    const { printable } = sheets[foot.page - 1]!;
    const alreadyAvoids = element.breakAfter.startsWith('avoid');
    return [
      {
        element,
        severity: 'warn',
        message: `Heading on page ${foot.page}, its content on page ${fragments[next]![0]!.page}`,
        evidence: `"${element.text}" ends ${points(printable.y + printable.height - foot.y - foot.height)} above the bottom margin.`,
        locations: [foot],
        fix: alreadyAvoids ? null : [{ selector: element.group, declarations: { 'break-after': 'avoid' } }],
        advice: alreadyAvoids
          ? 'break-after: avoid is set but had no effect here. Put the heading and the start of its content in one element with break-inside: avoid.'
          : 'Keep the heading on the same page as what follows it.',
      },
    ];
  });
}

/** The author ended the page between a heading and what follows it, as after a cover. */
function forcedBreakBetween(elements: ElementFacts[], heading: number, next: number): boolean {
  if (elements[heading]!.pageName !== elements[next]!.pageName) return true;
  return elements.some(({ breakBefore, breakAfter, rect }, k) => {
    if (k > next || rect.width === 0) return false;
    if (k > heading && isForcedBreak(breakBefore)) return true;
    const endsBetween = k === heading || (k > heading ? k < next : hasAncestor(elements, heading, (up) => up === k));
    return endsBetween && isForcedBreak(breakAfter) && !hasAncestor(elements, next, (up) => up === k);
  });
}
