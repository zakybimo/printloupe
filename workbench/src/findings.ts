import type { View } from '../../src/core/api.js';
import type { Finding, Fragment, PaperName } from '../../src/core/types.js';

export interface Place extends Fragment {
  paper: PaperName;
}

export interface ListedFinding extends Omit<Finding, 'locations'> {
  /** Reported without the patch and gone with it. */
  cleared: boolean;
  places: Place[];
  /** Where it is without the patch. */
  before: Place[];
}

const ORDER = { error: 0, warn: 1, info: 2 };

/** One entry per problem across all papers. With a preview, places come from the patched render. */
export function mergeFindings(base: View, preview: View | null): ListedFinding[] {
  const listed = new Map<string, ListedFinding>();
  for (const { finding, places } of placed(base)) {
    const known = listed.get(finding.id);
    const before = [...(known?.before ?? []), ...places];
    if (known) known.before = before;
    if (!known || ORDER[finding.severity] < ORDER[known.severity]) {
      const { locations: _, ...rest } = finding;
      listed.set(finding.id, { ...rest, cleared: preview !== null, places: [], before });
    }
  }
  for (const { finding, places } of placed(preview ?? base)) {
    const { locations: _, ...rest } = finding;
    const entry = listed.get(finding.id) ?? { ...rest, cleared: false, places: [], before: [] };
    entry.cleared = false;
    entry.places.push(...places);
    listed.set(finding.id, entry);
  }
  return [...listed.values()].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

function placed({ papers, crossPaper }: View): { finding: Finding; places: Place[] }[] {
  const on = (paper: PaperName) => (finding: Finding) => ({ finding, places: finding.locations.map((place) => ({ ...place, paper })) });
  const longest = papers.reduce((a, b) => (b.sheets.length > a.sheets.length ? b : a), papers[0]!);
  return [...papers.flatMap(({ setup, findings }) => findings.map(on(setup.paper))), ...crossPaper.map(on(longest.setup.paper))];
}
