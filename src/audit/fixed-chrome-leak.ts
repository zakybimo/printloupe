import type { Capture } from '../browser/captured.js';
import type { Box } from '../core/types.js';
import { hasAncestor, isContent, plural, type Hit } from './model.js';

export function fixedChromeLeak(capture: Capture): Hit[] {
  const { elements, fragments, sheets } = capture;
  const reported = new Set<number>();
  return elements.flatMap((element, i): Hit[] => {
    const parts = fragments[i]!;
    if (!element.chrome || !element.visible || parts.length === 0) return [];
    if (hasAncestor(elements, i, (up) => reported.has(up))) return [];
    reported.add(i);

    const covered =
      element.chrome === 'fixed'
        ? elements.filter((_, j) => isContent(capture, j) && fragments[j]!.some((f) => parts.some((bar) => bar.page === f.page && overlaps(bar, f))))
        : [];
    const interactive = elements.some((other, j) => (other.tag === 'a' || other.tag === 'nav' || other.chrome === 'control') && hasAncestor(elements, j, (up) => up === i));
    const harmless = element.chrome === 'fixed' && covered.length === 0 && !interactive;

    const evidence = covered.length > 0 ? `Overlaps ${plural(covered.length, 'content element')}, starting with "${covered[0]!.text}".` : `Painted on ${plural(new Set(parts.map((f) => f.page)).size, 'page')}.`;
    return [
      {
        element,
        severity: harmless ? 'info' : 'warn',
        message: describe(element.chrome, parts.length, covered.length > 0),
        evidence,
        locations: parts,
        fix: harmless ? null : [{ selector: element.group, declarations: { display: 'none' } }],
        advice: harmless
          ? 'Fine if this is a running header or footer. Otherwise hide it for print.'
          : 'Hide interface elements that do nothing on paper.',
      },
    ];
  });

  function describe(chrome: string, count: number, covers: boolean): string {
    if (chrome === 'nav') return 'Navigation is printed';
    if (chrome === 'control') return 'Button is printed';
    if (chrome === 'sticky') return 'Sticky bar is printed in the middle of the flow';
    const repeats = sheets.length > 1 && count > 1 ? `Fixed element repeats on all ${count} pages` : 'Fixed element is printed';
    return covers ? `${repeats} and covers content` : repeats;
  }
}

function overlaps(a: Box, b: Box): boolean {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 1 && height > 1 && width * height > 4;
}
