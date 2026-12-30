import type { Capture } from '../browser/captured.js';
import type { CssRule } from '../core/types.js';
import { darkRatio } from '../pdf/raster.js';
import { hasAncestor, isDark, luma, percent, wholeSheet, type Hit } from './model.js';

const HEAVY_PAGE = 0.35;
const LARGE_SURFACE = 0.2;
const NESTED_SURFACE = 0.05;
/** Lighter than this fails 4.5:1 on white paper. */
const TOO_LIGHT = 118;

export function darkInkBomb(capture: Capture): { hits: Hit[]; surfaces: Set<number> } {
  const { elements, fragments, sheets } = capture;
  const surfaces = new Set<number>();
  const heavy = sheets
    .map(({ page }) => ({ page, ratio: darkRatio(capture.raster(page, 'on')) }))
    .filter(({ ratio }) => ratio >= HEAVY_PAGE);
  if (heavy.length === 0) return { hits: [], surfaces };

  const sheetArea = sheets[0]!.widthPt * sheets[0]!.heightPt;
  const coverage = (i: number) => (i < 2 ? 1 : Math.max(0, ...fragments[i]!.map((f) => f.width * f.height)) / sheetArea);
  const darkSurface = (i: number, share: number) => elements[i]!.visible && isDark(elements[i]!.background) && coverage(i) >= share;

  const worst = heavy.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  const hits = elements.flatMap((element, i): Hit[] => {
    if (!darkSurface(i, LARGE_SURFACE) || hasAncestor(elements, i, (up) => surfaces.has(up))) return [];
    surfaces.add(i);
    return [
      {
        element,
        severity: 'warn',
        message: 'Large dark surface goes to paper',
        evidence: `${percent(worst.ratio)} of page ${worst.page} is dark ink with background graphics on.`,
        locations: i < 2 ? heavy.map(({ page }) => wholeSheet(capture, page)) : fragments[i]!,
        fix: [{ selector: element.group, declarations: { background: '#fff', color: '#111' } }, ...recolor(i)],
        advice: 'Print dark themes as dark text on white.',
      },
    ];
  });
  return { hits, surfaces };

  function recolor(root: number): CssRule[] {
    const rules = new Map<string, CssRule>();
    elements.forEach((element, i) => {
      if (!element.visible || !hasAncestor(elements, i, (up) => up === root)) return;
      if (darkSurface(i, NESTED_SURFACE)) {
        surfaces.add(i);
        rules.set(element.group, { selector: element.group, declarations: { background: '#fff', color: '#111' } });
        return;
      }
      const inherits = String(element.color) === String(elements[element.parent]!.color);
      if (!element.ownText || inherits || luma(element.color) < TOO_LIGHT || onOwnSurface(i, root) || rules.has(element.group)) return;
      rules.set(element.group, { selector: element.group, declarations: { color: '#111' } });
    });
    return [...rules.values()];
  }

  /** Light text on a badge or button keeps its colour, because the badge keeps its background. */
  function onOwnSurface(index: number, root: number): boolean {
    for (let i = index; i !== root && i >= 0; i = elements[i]!.parent) {
      if (surfaces.has(i)) return false;
      if (elements[i]!.background[3] > 0.5 || elements[i]!.backgroundImage) return true;
    }
    return false;
  }
}
