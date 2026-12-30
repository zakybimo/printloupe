import type { Capture } from '../browser/captured.js';
import { changedRatio } from '../pdf/raster.js';
import { hasAncestor, percent, type Hit } from './model.js';

const VISIBLE_CHANGE = 0.3;
const SMALLEST_AREA = 60;

export function backgroundLoss(capture: Capture, inkBombs: Set<number>): Hit[] {
  const { elements, fragments } = capture;
  const lost = new Set<number>();
  return elements.flatMap((element, i): Hit[] => {
    const styled = element.background[3] > 0.1 || element.backgroundImage;
    // Navigation and fixed bars should be hidden, which is a different finding.
    if (element.chrome || hasAncestor(elements, i, (up) => elements[up]!.chrome !== null)) return [];
    if (!styled || element.keepsBackground || !element.visible || inkBombs.has(i)) return [];
    // print-color-adjust is inherited, so fixing the ancestor fixes this one too.
    if (hasAncestor(elements, i, (up) => lost.has(up))) return [];

    const parts = fragments[i]!;
    const area = parts.reduce((sum, f) => sum + f.width * f.height, 0);
    if (area < SMALLEST_AREA) return [];
    const changed = parts.reduce(
      (sum, f) => sum + changedRatio(capture.raster(f.page, 'on'), capture.raster(f.page, 'off'), f) * f.width * f.height,
      0,
    ) / area;
    if (changed < VISIBLE_CHANGE) return [];
    lost.add(i);
    return [
      {
        element,
        severity: 'warn',
        message: 'Background disappears when "Background graphics" is off',
        evidence: `${percent(changed)} of its area changes between the two PDFs.`,
        locations: parts,
        fix: [{ selector: element.group, declarations: { '-webkit-print-color-adjust': 'exact', 'print-color-adjust': 'exact' } }],
        advice: 'Browsers leave background graphics off by default. Mark the colours that carry meaning as exact.',
      },
    ];
  });
}
