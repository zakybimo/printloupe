import type { Capture } from '../browser/captured.js';
import { hasAncestor, points, type Hit } from './model.js';

const NAMES = { row: 'Table row', figure: 'Figure', block: 'Summary block', card: 'Card' };
/** Anything that fills most of a page is layout. Moving it would leave a large gap. */
const LARGEST_UNIT = 0.6;

export function splitElement({ elements, fragments, sheets }: Capture): Hit[] {
  const pageHeight = sheets[0]!.printable.height;
  const hits: Hit[] = [];
  const cards = new Set<number>();
  const units = new Set<number>();

  elements.forEach((element, i) => {
    const { role } = element;
    if (!role || role === 'heading' || !element.visible || element.fixedRoot >= 0) return;
    const parts = fragments[i]!.filter((f) => f.height > 1);
    if (parts.length < 2) return;
    const height = parts.reduce((sum, f) => sum + f.height, 0);
    if (height > pageHeight * LARGEST_UNIT) return;
    // A card and its figure are cut as one. A row or signature in it keeps its own, more severe finding.
    const alreadySaid = role === 'card' || role === 'figure' ? (up: number) => cards.has(up) || units.has(up) : (up: number) => units.has(up);
    if (hasAncestor(elements, i, alreadySaid)) return;
    (role === 'card' ? cards : units).add(i);

    const alreadyAvoids = element.breakInside.startsWith('avoid');
    hits.push({
      element,
      severity: role === 'card' ? 'warn' : 'error',
      message: `${NAMES[role]} is cut between pages ${parts[0]!.page} and ${parts[1]!.page}`,
      evidence: `${points(parts[0]!.height)} of its ${points(height)} height is on page ${parts[0]!.page}.`,
      locations: parts,
      fix: alreadyAvoids ? null : [{ selector: element.group, declarations: { 'break-inside': 'avoid' } }],
      advice: alreadyAvoids
        ? 'break-inside: avoid is set but had no effect. Check for a fixed height on a parent.'
        : 'Move the whole element to the next page when it does not fit.',
    });
  });
  return hits;
}
