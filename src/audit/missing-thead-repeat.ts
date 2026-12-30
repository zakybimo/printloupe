import type { Capture } from '../browser/captured.js';
import { plural, type Hit } from './model.js';

const FEWEST_ROWS = 4;

export function missingTheadRepeat({ elements, fragments }: Capture): Hit[] {
  return elements.flatMap((table, i): Hit[] => {
    if (table.tag !== 'table' || !table.visible || table.fixedRoot >= 0) return [];
    const own = elements.map((_, j) => j).filter((j) => elements[j]!.table === i);
    const rows = own.filter((j) => elements[j]!.tag === 'tr' && elements[j]!.section !== 'thead');
    const pages = [...new Set(rows.flatMap((j) => fragments[j]!.map((f) => f.page)))].sort((a, b) => a - b);
    if (rows.length < FEWEST_ROWS || pages.length < 2) return [];

    const head = own.filter((j) => elements[j]!.section === 'thead');
    const headed = new Set(head.flatMap((j) => fragments[j]!.map((f) => f.page)));
    const bare = pages.slice(1).filter((page) => !headed.has(page));
    if (bare.length === 0) return [];

    const thead = head.map((j) => elements[j]!).find(({ tag }) => tag === 'thead');
    const fixable = thead !== undefined && thead.display !== 'table-header-group';
    return [
      {
        element: table,
        severity: 'warn',
        message: `Column headers are missing on ${plural(bare.length, 'continuation page')}`,
        evidence: `${rows.length} rows run across pages ${pages[0]} to ${pages.at(-1)}. No header is printed on page ${bare.join(', ')}.`,
        locations: fragments[i]!.filter((f) => bare.includes(f.page)).map((f) => ({ ...f, height: Math.min(f.height, 18) })),
        fix: fixable ? [{ selector: thead.group, declarations: { display: 'table-header-group' } }] : null,
        advice: !thead
          ? 'Wrap the header row in <thead>. CSS alone cannot repeat a row from <tbody> without breaking the column widths.'
          : fixable
            ? 'Give the header group its table role back so Chromium repeats it.'
            : 'Chromium only repeats a header that takes up less than a quarter of the page. Make it shorter.',
      },
    ];
  });
}
