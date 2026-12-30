import { useState } from 'preact/hooks';
import type { View } from '../../src/core/api.js';
import type { Inspection, SheetInfo } from '../../src/core/types.js';
import { imageUrl } from './api.js';
import type { ListedFinding, Place } from './findings.js';
import { Lens } from './lens.js';

const NAMES = { a4: 'A4', letter: 'US Letter', legal: 'US Legal', thermal: 'Thermal 80mm' };
const PX_PER_PT = 4 / 3;
/** Pixels per point the server is asked for. A few fixed steps keep the images cacheable. */
const RESOLUTIONS = [1, 1.5, 2, 3, 4];
/** Space that crop marks and gaps take around two sheets standing side by side. */
const PAIR_GUTTER = 2 * 36 + 24;

interface Props {
  view: View;
  findings: ListedFinding[];
  backgrounds: boolean;
  markers: boolean;
  loupe: boolean;
  zoom: number;
  selected: string | null;
  onSelect(id: string | null): void;
}

export function Sheets(props: Props) {
  const { papers } = props.view;
  const rows = Math.max(...papers.map(({ sheets }) => sheets.length));
  const compare = papers.length > 1;
  return (
    <div class={compare ? 'papers-compared' : undefined}>
      {papers.map((inspection) => (
        <section key={inspection.setup.paper} class="paper">
          <h2>
            {NAMES[inspection.setup.paper]}, {inspection.sheets.length} {inspection.sheets.length === 1 ? 'page' : 'pages'}
          </h2>
          {inspection.notices.map((notice) => (
            <p key={notice} class="notice">
              {notice}
            </p>
          ))}
          <div class="sheets">
            {inspection.sheets.map((sheet) => (
              <Sheet key={sheet.page} {...props} inspection={inspection} sheet={sheet} />
            ))}
            {compare &&
              Array.from({ length: rows - inspection.sheets.length }, (_, i) => (
                <p key={i} class="absent" style={sheetSize(inspection.sheets[0]!, props.zoom)}>
                  {NAMES[inspection.setup.paper]} has no page {inspection.sheets.length + i + 1}
                </p>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Sheet({ view, inspection, sheet, findings, backgrounds, markers, loupe, zoom, selected, onSelect }: Props & { inspection: Inspection; sheet: SheetInfo }) {
  const { page, printable } = sheet;
  const { paper } = inspection.setup;
  const url = (scale: number) => imageUrl(view.id, paper, page, backgrounds, scale);
  const [loaded, setLoaded] = useState(false);
  const marks = findings
    .flatMap((finding, index) =>
      finding.places.filter((place) => place.paper === paper && place.page === page).map((place, part) => ({ finding, place, part, number: index + 1 })),
    )
    // Small marks go last so that a mark for the whole page never covers them.
    .sort((a, b) => b.place.width * b.place.height - a.place.width * a.place.height);
  const sameCorner = (a: Place, b: Place) => Math.abs(a.x - b.x) < 8 && Math.abs(a.y - b.y) < 8;
  const resolution = RESOLUTIONS.find((step) => step >= PX_PER_PT * zoom * devicePixelRatio) ?? 4;

  return (
    <figure class="mount">
      <div class="sheet" style={sheetSize(sheet, zoom)}>
        <img src={url(resolution)} width={Math.round(sheet.widthPt)} height={Math.round(sheet.heightPt)} alt={`Page ${page} as printed on ${NAMES[paper]}`} decoding="async" onLoad={() => setLoaded(true)} />
        {!loaded && <p class="drawing">Drawing page {page}</p>}
        {markers && <span class="printable" style={share(printable, sheet)} />}
        {markers &&
          marks.map(({ finding, place, part, number }, index) => (
            <button
              key={`${finding.id}-${part}`}
              type="button"
              class={`mark ${finding.severity}`}
              style={share(place, sheet)}
              aria-pressed={selected === finding.id}
              aria-label={`Marker ${number}: ${finding.message}, ${finding.selector}`}
              onClick={() => onSelect(selected === finding.id ? null : finding.id)}
            >
              <b style={{ marginLeft: `${marks.slice(0, index).filter((mark) => sameCorner(mark.place, place)).length * 21}px` }}>{number}</b>
            </button>
          ))}
        {loupe && <Lens page={page} image={url(4)} widthMm={sheet.widthPt * (25.4 / 72)} heightMm={sheet.heightPt * (25.4 / 72)} />}
      </div>
      <figcaption>
        {page} of {inspection.sheets.length}
      </figcaption>
    </figure>
  );
}

/** The zoom at which two of these sheets, or one on a narrow screen, fill the stage. */
export function fitZoom({ papers }: View, stageWidth: number): number {
  const widths = papers.map(({ sheets }) => sheets[0]!.widthPt * PX_PER_PT);
  const pair = widths.length > 1 ? widths[0]! + widths[1]! : widths[0]! * 2;
  return Math.min(1, (stageWidth - PAIR_GUTTER) / pair);
}

function sheetSize({ widthPt, heightPt }: SheetInfo, zoom: number) {
  return { width: `${widthPt * PX_PER_PT * zoom}px`, aspectRatio: `${widthPt} / ${heightPt}` };
}

/** Position on the sheet. Content that was cut off is marked up to the edge of the paper. */
function share({ x, y, width, height }: Omit<Place, 'paper' | 'page'>, { widthPt, heightPt }: SheetInfo) {
  const percent = (value: number, total: number) => `${(value / total) * 100}%`;
  return { left: percent(x, widthPt), top: percent(y, heightPt), width: percent(Math.min(width, widthPt - x), widthPt), height: percent(Math.min(height, heightPt - y), heightPt) };
}
