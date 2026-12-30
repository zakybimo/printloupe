import { fileURLToPath } from 'node:url';
import { resolveTarget, type Target } from './core/target.js';
import type { PaperName } from './core/types.js';

export interface Sample {
  slug: string;
  title: string;
  summary: string;
  /** The papers that show what goes wrong. */
  papers: PaperName[];
  target: Target;
}

const sample = (slug: string, title: string, papers: PaperName[], summary: string): Sample => ({
  slug,
  title,
  summary,
  papers,
  target: resolveTarget(fileURLToPath(new URL(`../samples/${slug}.html`, import.meta.url))),
});

export const SAMPLES: Sample[] = [
  sample('invoice', 'Invoice', ['a4'], 'A ghost last page, a line item cut in half, and badges that vanish.'),
  sample('resume', 'Resume', ['a4', 'letter'], 'One page on A4, two on US Letter.'),
  sample('report', 'Analytics report', ['a4'], 'A dark theme, a fixed navbar, and a table that loses its headers.'),
  sample('receipt', 'Receipt', ['thermal'], 'Prices cut off, a total cut in half, and a barcode that shrinks the whole roll.'),
];
