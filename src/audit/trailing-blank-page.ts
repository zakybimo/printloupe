import type { Capture } from '../browser/captured.js';
import type { CssRule } from '../core/types.js';
import { contentExtent } from '../pdf/raster.js';
import { hasAncestor, isContent, percent, points, selectorFor, wholeSheet, type Hit } from './model.js';

const ALMOST_EMPTY = 0.05;

export function trailingBlankPage(capture: Capture): Hit[] {
  const { elements, fragments, sheets } = capture;
  const last = sheets.length;
  if (last < 2) return [];

  const repeated = elements.flatMap((element, i) => (element.position === 'fixed' ? fragments[i]!.filter((f) => f.page === last) : []));
  const ink = contentExtent(capture.raster(last, 'on'), repeated);
  const { printable } = sheets[last - 1]!;
  const used = ink ? (ink.bottom - printable.y) / printable.height : 0;
  if (used > ALMOST_EMPTY) return [];

  const causes = findCauses(capture, last);
  const element = elements[causes[0]?.index ?? 1]!;
  return [
    {
      element,
      severity: 'error',
      message: ink ? `Page ${last} is almost empty` : `Page ${last} is blank`,
      evidence: ink
        ? `Content on page ${last} uses ${percent(used)} of its height (${points(ink.bottom - printable.y)}).`
        : `The PDF has ${last} pages and nothing is printed on page ${last}.`,
      locations: [wholeSheet(capture, last)],
      fix: causes.length > 0 ? causes.map(({ rule }) => rule) : null,
      advice:
        causes.length > 0
          ? 'Let the layout end where its content ends when printing.'
          : 'Trim some spacing above, or reduce the page margins, so the last lines fit on the previous page.',
    },
  ];
}

function findCauses(capture: Capture, last: number): { index: number; rule: CssRule }[] {
  const { elements, fragments } = capture;
  const reaches = (i: number) => fragments[i]!.some((f) => f.page === last);
  // Other elements with the same class may sit on earlier pages, where the same rule would undo the layout.
  const causes = (found: number[], declarations: Record<string, string>) =>
    found.map((index) => ({ index, rule: { selector: selectorFor(capture, index, (i) => found.includes(i)), declarations } }));
  const indexes = elements.map((_, i) => i).filter((i) => elements[i]!.fixedRoot < 0);

  const stretched = indexes.filter((i) => elements[i]!.stretched && (reaches(i) || i < 2));
  if (stretched.length > 0) return causes(stretched, { height: 'auto', 'min-height': '0' });

  const forced = indexes.findLast((i) => /page|left|right|recto|verso/.test(elements[i]!.breakAfter));
  if (forced !== undefined && !contentAfter(capture, forced)) return causes([forced], { 'break-after': 'auto' });

  const spacer = indexes.find((i) => {
    const { visible, text, replaced } = elements[i]!;
    return visible && reaches(i) && !text && !replaced && !indexes.some((j) => isContent(capture, j) && hasAncestor(elements, j, (up) => up === i));
  });
  if (spacer !== undefined) return causes([spacer], { display: 'none' });

  const padded = indexes.findLast((i) => elements[i]!.paddingBottom > 0 && reaches(i));
  return padded === undefined ? [] : causes([padded], { 'padding-bottom': '0' });
}

function contentAfter(capture: Capture, index: number): boolean {
  return capture.elements.some((_, i) => i > index && isContent(capture, i) && !hasAncestor(capture.elements, i, (up) => up === index));
}
