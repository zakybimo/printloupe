import type { Capture } from '../browser/captured.js';
import { PAPERS } from '../core/paper.js';
import type { CssRule, Finding } from '../core/types.js';
import { contentExtent } from '../pdf/raster.js';
import { percent, plural, points, toFindings, wholeSheet } from './model.js';

const SMALLEST_ZOOM = 0.85;

/** Compares A4 with Letter. Legal and thermal sheets are different lengths on purpose. */
export function paperSizeParity(captures: Capture[]): Finding[] {
  const a4 = captures.find(({ setup }) => setup.paper === 'a4');
  const letter = captures.find(({ setup }) => setup.paper === 'letter');
  if (!a4 || !letter || a4.sheets.length === letter.sheets.length) return [];

  const [short, long] = a4.sheets.length < letter.sheets.length ? [a4, letter] : [letter, a4];
  const spills = short.sheets.length === 1;
  const { zoom, spill } = measureSpill(long);
  const fix: CssRule[] | null =
    spills && long.sheets.length === 2 && zoom >= SMALLEST_ZOOM ? [{ selector: 'body', declarations: { zoom: String(zoom) } }] : null;
  const name = (capture: Capture) => PAPERS[capture.setup.paper].label;

  return toFindings('paper-size-parity', [
    {
      element: long.elements[1]!,
      severity: spills ? 'warn' : 'info',
      message: `${plural(short.sheets.length, 'page')} on ${name(short)} but ${long.sheets.length} on ${name(long)}`,
      evidence: `${points(spill)} of content lands on page ${long.sheets.length} of the ${name(long)} version.`,
      locations: [wholeSheet(long, long.sheets.length)],
      fix,
      advice: fix
        ? `Printing at ${percent(zoom)} fits both sizes on one page. Trimming spacing by hand keeps the type larger.`
        : 'Check that nobody depends on page numbers being the same in both regions.',
    },
  ]);
}

function measureSpill(capture: Capture): { zoom: number; spill: number } {
  const last = capture.sheets.at(-1)!;
  const ink = contentExtent(capture.raster(last.page, 'on'));
  const spill = ink ? Math.max(0, ink.bottom - last.printable.y) : 0;
  const { height } = last.printable;
  return { spill, zoom: Math.floor((height / (height + spill)) * 100 - 1) / 100 };
}
