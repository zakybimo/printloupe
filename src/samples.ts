import { fileURLToPath } from 'node:url';
import { resolveTarget, type Target } from './core/target.js';

export interface Sample {
  slug: string;
  title: string;
  summary: string;
  target: Target;
}

const sample = (slug: string, title: string, summary: string): Sample => ({
  slug,
  title,
  summary,
  target: resolveTarget(fileURLToPath(new URL(`../samples/${slug}.html`, import.meta.url))),
});

export const SAMPLES: Sample[] = [
  sample('invoice', 'Invoice', 'A ghost last page, a line item cut in half, and badges that vanish.'),
  sample('resume', 'Resume', 'One page on A4, two on US Letter.'),
  sample('report', 'Analytics report', 'A dark theme, a fixed navbar, and a table that loses its headers.'),
];
