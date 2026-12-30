import { useState } from 'preact/hooks';
import type { View } from '../../src/core/api.js';
import { inkOf } from '../../src/core/ink.js';
import { PAPERS } from '../../src/core/paper.js';
import type { Inspection, PaperName, SheetInfo } from '../../src/core/types.js';
import { imageUrl } from './api.js';
import { Curtain } from './curtain.js';
import type { ListedFinding, Place } from './findings.js';
import { labelShifts } from './labels.js';
import { Lens, type LensLayer } from './lens.js';
import { pairSheets, type Pair } from './split.js';

const PX_PER_PT = 4 / 3;
const PT_TO_MM = 25.4 / 72;
/** Pixels per point the server is asked for. A few fixed steps keep the images cacheable. */
const RESOLUTIONS = [1, 1.5, 2, 3, 4];
/** Space that the crop marks take on both sides of a sheet. */
const CROP_MARKS = 36;
/** Below this, two sheets next to each other would be too small to read. */
const PAIR_WIDTH = 700;
/** Room in pixels that the word next to the divider needs. */
const SIDE_LABEL = 52;

interface Props {
  view: View;
  /** The original, to compare the view with. */
  before: View | null;
  findings: ListedFinding[];
  backgrounds: boolean;
  markers: boolean;
  loupe: boolean;
  zoom: number;
  selected: string | null;
  onSelect(id: string | null): void;
  /** Counts how often the images were asked for again. */
  attempt: number;
  onMissing(viewId: string): void;
}

export function Sheets(props: Props) {
  const { view, before, zoom } = props;
  const papers = view.papers.map((inspection, index) => ({ inspection, pairs: before && pairSheets(before.papers[index]!.sheets, inspection.sheets) }));
  const rows = Math.max(...papers.map(({ inspection, pairs }) => (pairs ?? inspection.sheets).length));
  const sideBySide = papers.length > 1;
  return (
    <div class={sideBySide ? 'papers-compared' : undefined}>
      {papers.map(({ inspection, pairs }, index) => {
        const { label } = PAPERS[inspection.setup.paper];
        const count = (pairs ?? inspection.sheets).length;
        return (
          <section key={inspection.setup.paper} class="paper">
            <h2>
              {label}, {before ? `${pages(before.papers[index]!)} before, ${inspection.sheets.length} after` : pages(inspection)}
            </h2>
            {inspection.notices.map((notice) => (
              <p key={notice} class="notice">
                {notice}
              </p>
            ))}
            <div class="sheets">
              {before && pairs
                ? pairs.map((pair) => <ComparedSheet key={pair.page} {...props} before={before} paper={inspection.setup.paper} pair={pair} of={count} />)
                : inspection.sheets.map((sheet) => <Sheet key={sheet.page} {...props} paper={inspection.setup.paper} sheet={sheet} of={count} />)}
              {sideBySide &&
                Array.from({ length: rows - count }, (_, i) => (
                  <p key={i} class="absent" style={sheetSize(inspection.sheets[0]!, zoom)}>
                    {label} has no page {count + i + 1}
                  </p>
                ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

type SheetProps = Props & { paper: PaperName; of: number };

function Sheet(props: SheetProps & { sheet: SheetInfo }) {
  const { view, sheet, of, backgrounds, loupe, zoom } = props;
  return (
    <figure class="mount">
      <div class="sheet" style={sheetSize(sheet, zoom)}>
        <Print {...props} viewId={view.id} places={({ places }) => places} />
        {loupe && <Lens page={sheet.page} layers={[lensLayer(props, view.id, sheet, sheet)]} widthMm={sheet.widthPt * PT_TO_MM} heightMm={sheet.heightPt * PT_TO_MM} />}
      </div>
      <figcaption>
        {sheet.page} of {of} - {inkOf(sheet, backgrounds)}% ink
      </figcaption>
    </figure>
  );
}

/** Both prints of one page on top of each other. The divider decides how much of each is seen. */
function ComparedSheet(props: SheetProps & { before: View; pair: Pair }) {
  const { view, before: original, pair, paper, of, backgrounds, loupe, zoom } = props;
  const { page, before, after } = pair;
  const [split, setSplit] = useState(50);
  // A patch can turn the sheet, so the two prints may differ in size.
  const sizes = [before, after].filter((sheet) => sheet !== undefined);
  const frame = { widthPt: Math.max(...sizes.map(({ widthPt }) => widthPt)), heightPt: Math.max(...sizes.map(({ heightPt }) => heightPt)) };
  const width = frame.widthPt * PX_PER_PT * zoom;
  const layer = (viewId: string, sheet: SheetInfo | undefined) => (sheet ? lensLayer(props, viewId, sheet, frame) : null);
  const ink = sizes.map((sheet) => `${inkOf(sheet, backgrounds)}%`).join(' to ');
  return (
    <figure class="mount">
      <div class="sheet compared" style={sheetSize(frame, zoom)}>
        <div class="side" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
          {before ? (
            <div class="print" style={share({ x: 0, y: 0, width: before.widthPt, height: before.heightPt }, frame)}>
              <Print {...props} viewId={original.id} sheet={before} places={(finding) => finding.before} side="before" shows={({ x }) => x / frame.widthPt < split / 100} />
            </div>
          ) : (
            <p class="ghost" style={{ paddingRight: `${100 - split}%` }}>
              Added by patch
            </p>
          )}
        </div>
        <div class="side" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
          {after ? (
            <div class="print" style={share({ x: 0, y: 0, width: after.widthPt, height: after.heightPt }, frame)}>
              <Print {...props} viewId={view.id} sheet={after} places={({ places }) => places} side="after" shows={(place) => (place.x + place.width) / frame.widthPt > split / 100} />
            </div>
          ) : (
            <p class="ghost" style={{ paddingLeft: `${split}%` }}>
              Removed by patch
            </p>
          )}
        </div>
        {/* Always in the page: an element that came or went next to the divider would end a drag. */}
        <span class="side-label" hidden={(split / 100) * width < SIDE_LABEL} style={{ right: `${100 - split}%` }}>
          Before
        </span>
        <span class="side-label" hidden={(1 - split / 100) * width < SIDE_LABEL} style={{ left: `${split}%` }}>
          After
        </span>
        <Curtain sheet={`page ${page} on ${PAPERS[paper].label}`} split={split} onSplit={setSplit} />
        {loupe && (
          <Lens page={page} layers={[layer(original.id, before), layer(view.id, after)]} split={split} widthMm={frame.widthPt * PT_TO_MM} heightMm={frame.heightPt * PT_TO_MM} />
        )}
      </div>
      <figcaption>
        {page} of {of} - {ink} ink
      </figcaption>
    </figure>
  );
}

interface PrintProps extends SheetProps {
  viewId: string;
  sheet: SheetInfo;
  places(finding: ListedFinding): Place[];
  side?: 'before' | 'after';
  /** False for a place that is behind the other print. */
  shows?(place: Place): boolean;
}

/** The raster of one sheet with its printable area and markers. */
function Print({ viewId, sheet, paper, side, places, shows = () => true, findings, backgrounds, markers, zoom, selected, onSelect, attempt, onMissing }: PrintProps) {
  const { page, printable } = sheet;
  const [loaded, setLoaded] = useState(false);
  const marks = findings
    .flatMap((finding, index) =>
      places(finding)
        .filter((place) => place.paper === paper && place.page === page && shows(place))
        .map((place, part) => ({ finding, place, part, number: index + 1 })),
    )
    // Small marks go last so that a mark for the whole page never covers them.
    .sort((a, b) => b.place.width * b.place.height - a.place.width * a.place.height);
  const shifts = labelShifts(marks.map(({ place }) => place), PX_PER_PT * zoom);
  const resolution = RESOLUTIONS.find((step) => step >= PX_PER_PT * zoom * devicePixelRatio) ?? 4;

  return (
    <>
      <img
        key={attempt}
        src={imageUrl(viewId, paper, page, backgrounds, resolution)}
        width={Math.round(sheet.widthPt)}
        height={Math.round(sheet.heightPt)}
        alt={`Page ${page} ${side ? `${side}, ` : ''}as printed on ${PAPERS[paper].label}`}
        // Chromium would drag the picture under the divider instead of the divider.
        draggable={side === undefined}
        decoding="async"
        fetchpriority={page === 1 ? 'high' : undefined}
        onLoad={() => setLoaded(true)}
        onError={() => onMissing(viewId)}
      />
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
            aria-label={`Marker ${number}: ${finding.message}, ${finding.selector}${side ? `, ${side}` : ''}`}
            onClick={() => onSelect(selected === finding.id ? null : finding.id)}
          >
            <b style={{ marginLeft: `${shifts[index]}px` }}>{number}</b>
          </button>
        ))}
    </>
  );
}

type Size = Pick<SheetInfo, 'widthPt' | 'heightPt'>;

const lensLayer = ({ paper, backgrounds }: SheetProps, viewId: string, sheet: SheetInfo, frame: Size): LensLayer => ({
  image: imageUrl(viewId, paper, sheet.page, backgrounds, 4),
  width: sheet.widthPt / frame.widthPt,
  height: sheet.heightPt / frame.heightPt,
});

const pages = ({ sheets }: Inspection) => `${sheets.length} ${sheets.length === 1 ? 'page' : 'pages'}`;

/** The zoom at which two of these sheets, or one on a narrow screen, fill the stage. */
export function fitZoom({ papers }: View, stageWidth: number): number {
  const widths = papers.map(({ sheets }) => sheets[0]!.widthPt * PX_PER_PT);
  if (stageWidth < PAIR_WIDTH) return Math.min(1, (stageWidth - CROP_MARKS) / Math.max(...widths));
  const pair = widths.length > 1 ? widths[0]! + widths[1]! : widths[0]! * 2;
  return Math.min(1, (stageWidth - 2 * CROP_MARKS - 24) / pair);
}

function sheetSize({ widthPt, heightPt }: Size, zoom: number) {
  return { width: `${widthPt * PX_PER_PT * zoom}px`, aspectRatio: `${widthPt} / ${heightPt}` };
}

/** Position on the sheet. Content that was cut off is marked up to the edge of the paper. */
function share({ x, y, width, height }: Omit<Place, 'paper' | 'page'>, { widthPt, heightPt }: Size) {
  const percent = (value: number, total: number) => `${(value / total) * 100}%`;
  return { left: percent(x, widthPt), top: percent(y, heightPt), width: percent(Math.min(width, widthPt - x), widthPt), height: percent(Math.min(height, heightPt - y), heightPt) };
}
