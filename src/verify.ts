import { leakingChrome } from './audit/fixed-chrome-leak.js';
import { contrast, hasAncestor, READABLE } from './audit/model.js';
import type { Capture } from './browser/captured.js';
import type { LostContent } from './core/types.js';
import { backdrop } from './pdf/raster.js';

/** Text that was hard to read already is not the fault of a patch, unless it got clearly worse. */
const WORSE = 0.9;

export interface Losses {
  /** Printed before the patch and gone after it. */
  hidden: LostContent[];
  /** Still printed, but in a colour too close to what is behind it. */
  unreadable: LostContent[];
}

/** What a patch cost the reader. Interface elements the audit asked to hide do not count. `inTime` throws when it takes too long. */
export function losses(before: Capture, after: Capture, inTime: () => void): Losses {
  const leaking = leakingChrome(before);
  // Both renders load the page afresh, and a script may have built it differently the second time.
  const aligned = before.elements.length === after.elements.length && before.elements.every(({ tag }, i) => tag === after.elements[i]!.tag);
  const contrastBefore = contrastIn(before);
  const contrastAfter = contrastIn(after);
  const hidden = new Map<string, LostContent>();
  const unreadable = new Map<string, LostContent>();

  before.elements.forEach((element, i) => {
    inTime();
    if (!isPrinted(before, i)) return;
    const twin = counterpart(i);
    if (twin < 0) {
      const wanted = !leaking.has(i) && !hasAncestor(before.elements, i, (up) => leaking.has(up));
      if (wanted && (aligned || element.text)) note(hidden, outermost(i));
    } else if (element.ownText) {
      const ratio = contrastAfter(twin);
      if (ratio < READABLE && ratio < contrastBefore(i) * WORSE) note(unreadable, i);
    }
  });
  before.releasePixels();
  after.releasePixels();
  return { hidden: [...hidden.values()], unreadable: [...unreadable.values()] };

  function note(list: Map<string, LostContent>, index: number): void {
    const { group, text } = before.elements[index]!;
    if (!list.has(group)) list.set(group, { paper: before.setup.paper, selector: group, text });
  }

  /** The same element in the second render, or -1 if it is not printed there. */
  function counterpart(index: number): number {
    if (aligned) return isPrinted(after, index) ? index : -1;
    const { tag, text } = before.elements[index]!;
    return after.elements.findIndex((element, i) => element.tag === tag && element.text === text && isPrinted(after, i));
  }

  function outermost(index: number): number {
    if (!aligned) return index;
    let top = index;
    for (let up = before.elements[index]!.parent; up > 1 && !after.elements[up]!.visible; up = before.elements[up]!.parent) top = up;
    return top;
  }
}

function isPrinted({ elements, fragments }: Capture, index: number): boolean {
  const { visible, ownText, replaced } = elements[index]!;
  return visible && (ownText || replaced) && fragments[index]!.length > 0;
}

/** Contrast between the text of an element and the pixels printed around it. */
function contrastIn({ elements, fragments, raster }: Capture): (index: number) => number {
  const children = elements.map((): number[] => []);
  elements.forEach(({ parent }, i) => children[parent]?.push(i));
  return (index) => {
    const [part] = fragments[index]!;
    const holes = children[index]!.flatMap((child) => fragments[child]!.filter(({ page }) => page === part!.page));
    return contrast(elements[index]!.color, [...backdrop(raster(part!.page, 'on'), part!, holes), 1]);
  };
}
