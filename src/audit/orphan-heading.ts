import type { Capture } from '../browser/captured.js';
import { hasAncestor, isContent, isForcedBreak, points, type Hit } from './model.js';

export function orphanHeading(capture: Capture): Hit[] {
  const { elements, fragments, sheets } = capture;
  return elements.flatMap((element, i): Hit[] => {
    if (element.role !== 'heading' || !element.visible || element.fixedRoot >= 0) return [];
    const foot = fragments[i]!.at(-1);
    const next = elements.findIndex((_, j) => j > i && isContent(capture, j) && !hasAncestor(elements, j, (up) => up === i));
    if (!foot || next < 0 || fragments[next]![0]!.page <= foot.page) return [];
    const intended = (index: number) => index > i && isForcedBreak(elements[index]!.breakBefore);
    if (intended(next) || hasAncestor(elements, next, intended)) return [];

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
