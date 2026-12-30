import { leakingChrome } from './audit/fixed-chrome-leak.js';
import type { Capture } from './browser/captured.js';
import type { HiddenContent } from './core/types.js';

/** Content that printed before the patch and is gone after it. Interface elements the audit asked to hide do not count. */
export function hiddenContent(before: Capture, after: Capture): HiddenContent[] {
  const leaking = leakingChrome(before);
  // Both renders load the page afresh, and a script may have built it differently the second time.
  const aligned = before.elements.length === after.elements.length && before.elements.every(({ tag }, i) => tag === after.elements[i]!.tag);
  const lost = before.elements.map((_, i) => i).filter((i) => isPrinted(before, i) && !within(before, i, leaking) && !survives(i));
  const hidden = new Map<string, HiddenContent>();
  for (const i of lost) {
    const { group, text } = before.elements[outermost(i)]!;
    if (!hidden.has(group)) hidden.set(group, { paper: before.setup.paper, selector: group, text });
  }
  return [...hidden.values()];

  function survives(index: number): boolean {
    if (aligned) return isPrinted(after, index);
    const { tag, text } = before.elements[index]!;
    return !text || after.elements.some((element, i) => element.tag === tag && element.text === text && isPrinted(after, i));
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

function within({ elements }: Capture, index: number, roots: Set<number>): boolean {
  for (let i = index; i >= 0; i = elements[i]!.parent) if (roots.has(i)) return true;
  return false;
}
