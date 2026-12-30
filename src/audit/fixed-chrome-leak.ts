import type { Capture } from '../browser/captured.js';
import type { Box } from '../core/types.js';
import { hasAncestor, isContent, plural, selectorFor, type Hit } from './model.js';

interface Leak {
  index: number;
  covered: number[];
  /** Covers nothing and does nothing, so it may well be a running header. */
  harmless: boolean;
}

export function fixedChromeLeak(capture: Capture): Hit[] {
  const { elements, fragments, sheets } = capture;
  const leaks = findLeaks(capture);
  const leaking = harmful(leaks);
  // Hiding is only safe when nothing the reader needs matches the selector.
  const mayHide = (i: number) => leaking.has(i) || !elements[i]!.visible || fragments[i]!.length === 0 || hasAncestor(elements, i, (up) => leaking.has(up));

  return leaks.map(({ index, covered, harmless }): Hit => {
    const element = elements[index]!;
    const parts = fragments[index]!;
    const selector = harmless ? element.group : selectorFor(capture, index, mayHide);
    return {
      element,
      selector,
      severity: harmless ? 'info' : 'warn',
      message: describe(element.chrome!, parts.length, covered.length > 0),
      evidence:
        covered.length > 0
          ? `Overlaps ${plural(covered.length, 'content element')}, starting with "${elements[covered[0]!]!.text}".`
          : `Painted on ${plural(new Set(parts.map((f) => f.page)).size, 'page')}.`,
      locations: parts,
      fix: harmless ? null : [{ selector, declarations: { display: 'none' } }],
      advice: harmless
        ? 'Fine if this is a running header or footer. Otherwise hide it for print.'
        : 'Hide interface elements that do nothing on paper.',
    };
  });

  function describe(chrome: string, count: number, covers: boolean): string {
    if (chrome === 'nav') return 'Navigation is printed';
    if (chrome === 'control') return 'Button is printed';
    if (chrome === 'sticky') return 'Sticky bar is printed in the middle of the flow';
    const repeats = sheets.length > 1 && count > 1 ? `Fixed element repeats on all ${count} pages` : 'Fixed element is printed';
    return covers ? `${repeats} and covers content` : repeats;
  }
}

/** The interface elements this rule asks to hide. */
export function leakingChrome(capture: Capture): Set<number> {
  return harmful(findLeaks(capture));
}

const harmful = (leaks: Leak[]) => new Set(leaks.filter(({ harmless }) => !harmless).map(({ index }) => index));

function findLeaks(capture: Capture): Leak[] {
  const { elements, fragments } = capture;
  const reported = new Set<number>();
  return elements.flatMap((element, index): Leak[] => {
    const parts = fragments[index]!;
    if (!element.chrome || !element.visible || parts.length === 0) return [];
    if (hasAncestor(elements, index, (up) => reported.has(up))) return [];
    reported.add(index);

    const covered =
      element.chrome === 'fixed'
        ? elements.map((_, j) => j).filter((j) => isContent(capture, j) && fragments[j]!.some((f) => parts.some((bar) => bar.page === f.page && overlaps(bar, f))))
        : [];
    const interactive = elements.some((other, j) => (other.tag === 'a' || other.tag === 'nav' || other.chrome === 'control') && hasAncestor(elements, j, (up) => up === index));
    return [{ index, covered, harmless: element.chrome === 'fixed' && covered.length === 0 && !interactive }];
  });
}

function overlaps(a: Box, b: Box): boolean {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 1 && height > 1 && width * height > 4;
}
