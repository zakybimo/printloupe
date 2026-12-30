import { leakingChrome } from './audit/fixed-chrome-leak.js';
import { contrast, hasAncestor, READABLE } from './audit/model.js';
import type { Capture } from './browser/captured.js';
import type { DrawnText, Rgba } from './browser/inpage.js';
import type { Box, Fragment, LostContent } from './core/types.js';
import { fades } from './pdf/fade.js';
import { backdrop } from './pdf/raster.js';

/** Text that was hard to read already is not the fault of a patch, unless it got clearly worse. */
const WORSE = 0.9;
/** Their content is pixels to us, so those are compared. */
const PICTURES = new Set(['svg', 'canvas', 'img', 'video', 'object', 'embed', 'iframe']);
/** The labels of an SVG are checked by their colour, which leaves lines. Elsewhere a thin stroke may be a letter. */
const LEGIBLE_LINE = 1.6;
const LEGIBLE_STROKE = 2.5;

export interface Losses {
  /** Printed before the patch and gone after it. */
  hidden: LostContent[];
  /** Text or graphics still printed, but in a colour too close to what is behind it. */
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

  const faded = (was: number, is: number) => is < READABLE && is < was * WORSE;

  before.elements.forEach((element, i) => {
    inTime();
    const printed = isPrinted(before, i);
    const twin = printed ? counterpart(i) : aligned ? i : -1;
    if (twin < 0) {
      const wanted = printed && !leaking.has(i) && !hasAncestor(before.elements, i, (up) => leaking.has(up));
      if (wanted && (aligned || element.text)) note(hidden, outermost(i), element.drawn[0]?.text);
      return;
    }
    if (printed && element.ownText && faded(contrastBefore.own(i), contrastAfter.own(twin))) note(unreadable, i);
    for (const text of element.drawn) {
      inTime();
      const now = after.elements[twin]!.drawn.find(({ path }) => path === text.path);
      if (now && faded(contrastBefore.drawn(i, text), contrastAfter.drawn(twin, now))) note(unreadable, i, text.text);
    }
    if (printed && PICTURES.has(element.tag) && pictureFades(i, twin)) note(unreadable, i);
  });
  before.releasePixels();
  after.releasePixels();
  return { hidden: [...hidden.values()], unreadable: [...unreadable.values()] };

  function note(list: Map<string, LostContent>, index: number, drawn = ''): void {
    const { group, text } = before.elements[index]!;
    if (!list.has(group)) list.set(group, { paper: before.setup.paper, selector: group, text: drawn || text });
  }

  function pictureFades(index: number, twin: number): boolean {
    const { tag, rect, drawn } = before.elements[index]!;
    const now = after.elements[twin]!.rect;
    const parts = before.fragments[index]!;
    const traits = {
      legible: tag === 'svg' ? LEGIBLE_LINE : LEGIBLE_STROKE,
      // An SVG may keep the size of its drawing when its box changes. Other pictures are stretched.
      sameShape: tag === 'svg' ? near(rect.width, now.width) && near(rect.height, now.height) : near(rect.width * now.height, now.width * rect.height, 0.02),
      labels: drawn.flatMap(({ area }) => (area && within(parts, area)) ?? []),
    };
    return parts.some((part, k) => {
      const twinPart = after.fragments[twin]![k];
      const labels = traits.labels.filter(({ page }) => page === part.page);
      return twinPart !== undefined && fades(before.raster(part.page, 'on'), part, after.raster(twinPart.page, 'on'), twinPart, { ...traits, labels, printable: before.sheets[part.page - 1]!.printable });
    });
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

/** Equal but for rounding, as a share of the larger one. */
const near = (a: number, b: number, share = 0.01) => Math.abs(a - b) <= Math.max(a, b) * share;

function isPrinted({ elements, fragments }: Capture, index: number): boolean {
  const { visible, ownText, replaced, drawn } = elements[index]!;
  return visible && (ownText || replaced || drawn.length > 0) && fragments[index]!.length > 0;
}

/** Contrast between text and the pixels printed around it. */
function contrastIn({ elements, fragments, raster }: Capture) {
  const children = elements.map((): number[] => []);
  elements.forEach(({ parent }, i) => children[parent]?.push(i));
  const behind = (index: number): Rgba => {
    const [part] = fragments[index]!;
    const holes = children[index]!.flatMap((child) => fragments[child]!.filter(({ page }) => page === part!.page));
    return [...backdrop(raster(part!.page, 'on'), part!, holes), 1];
  };
  return {
    own: (index: number) => contrast(elements[index]!.color, behind(index)),
    drawn(index: number, { color, surface, area }: DrawnText): number {
      if (surface[3] > 0.5) return contrast(color, surface);
      const part = area && within(fragments[index]!, area);
      if (part) return contrast(color, [...backdrop(raster(part.page, 'on'), part, []), 1]);
      // Generated content can stick out of an element that has no box of its own.
      let host = index;
      while (host >= 0 && fragments[host]!.length === 0) host = elements[host]!.parent;
      return host < 0 ? 1 : contrast(color, behind(host));
    },
  };
}

/** Finds a label on the sheets, from its place in an element that may be cut between them. */
function within(parts: Fragment[], area: Box): Fragment | null {
  let y = area.y * parts.reduce((sum, { height }) => sum + height, 0);
  for (const part of parts) {
    if (y < part.height) {
      const height = Math.min(area.height * parts.reduce((sum, other) => sum + other.height, 0), part.height - y);
      return { page: part.page, x: part.x + area.x * part.width, y: part.y + y, width: area.width * part.width, height };
    }
    y -= part.height;
  }
  return null;
}
