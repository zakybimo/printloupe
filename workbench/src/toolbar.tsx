import type { MarginName, PaperName } from '../../src/core/types.js';
import type { Choices } from './api.js';

const PAPERS: { label: string; papers: PaperName[]; outlines: [width: number, height: number][] }[] = [
  { label: 'A4', papers: ['a4'], outlines: [[210, 297]] },
  { label: 'US Letter', papers: ['letter'], outlines: [[215.9, 279.4]] },
  { label: 'US Legal', papers: ['legal'], outlines: [[215.9, 355.6]] },
  { label: 'Thermal 80mm', papers: ['thermal'], outlines: [[80, 200]] },
  { label: 'A4 and Letter', papers: ['a4', 'letter'], outlines: [[210, 297], [215.9, 279.4]] },
];
const MARGINS: Record<MarginName, string> = { none: 'None', narrow: 'Narrow', default: 'Default', wide: 'Wide' };

interface Props {
  choices: Choices;
  onChange(patch: Partial<Choices>): void;
  backgrounds: boolean;
  onBackgrounds(on: boolean): void;
  grayscale: boolean;
  onGrayscale(on: boolean): void;
  markers: boolean;
  onMarkers(on: boolean): void;
  loupe: boolean;
  onLoupe(on: boolean): void;
  shortcuts: boolean;
  zoom: number;
  onZoomIn: (() => void) | null;
  onZoomOut: (() => void) | null;
  fitted: boolean;
  onFit(): void;
}

export function Toolbar(props: Props) {
  const { choices, onChange } = props;
  const roll = choices.papers.includes('thermal');
  const hint = (text: string, key: string) => (props.shortcuts ? `${text} (${key})` : text);
  return (
    <section class="toolbar" aria-label="Page setup and view">
      <fieldset class="segments papers">
        <legend class="hidden">Paper</legend>
        {PAPERS.map(({ label, papers, outlines }) => (
          <label key={label}>
            <input type="radio" name="paper" checked={String(choices.papers) === String(papers)} onChange={() => onChange({ papers })} />
            <span>
              {outlines.map(([width, height]) => (
                // Drawn to scale, so the shapes tell the papers apart.
                <i key={width} class="outline" style={{ width: `${width / 18}px`, height: `${height / 18}px` }} aria-hidden="true" />
              ))}
              {label}
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset class="segments" disabled={roll}>
        <legend class="hidden">Orientation</legend>
        {(['portrait', 'landscape'] as const).map((orientation) => (
          <label key={orientation}>
            <input
              type="radio"
              name="orientation"
              checked={(roll ? 'portrait' : choices.orientation) === orientation}
              onChange={() => onChange({ orientation })}
            />
            <span>{orientation === 'portrait' ? 'Portrait' : 'Landscape'}</span>
          </label>
        ))}
      </fieldset>
      <label class="field">
        Margins
        <select value={choices.margins} onChange={(event) => onChange({ margins: event.currentTarget.value as MarginName })}>
          {Object.entries(MARGINS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label class="field" title={hint('Browsers print without backgrounds by default', 'B')}>
        <input type="checkbox" checked={props.backgrounds} onChange={(event) => props.onBackgrounds(event.currentTarget.checked)} />
        Background graphics
      </label>
      <label class="field" title={hint('See it as a black and white laser printer would print it', 'G')}>
        <input type="checkbox" checked={props.grayscale} onChange={(event) => props.onGrayscale(event.currentTarget.checked)} />
        Grayscale
      </label>
      <label class="field">
        <input type="checkbox" checked={props.markers} onChange={(event) => props.onMarkers(event.currentTarget.checked)} />
        Markers
      </label>
      <button type="button" aria-pressed={props.loupe} onClick={() => props.onLoupe(!props.loupe)} title={hint('Magnify the printed page', 'L')}>
        Loupe
      </button>
      <div class="zoom">
        <button type="button" aria-label="Zoom out" disabled={!props.onZoomOut} onClick={() => props.onZoomOut?.()}>
          −
        </button>
        <output>{Math.round(props.zoom * 100)}%</output>
        <button type="button" aria-label="Zoom in" disabled={!props.onZoomIn} onClick={() => props.onZoomIn?.()}>
          +
        </button>
        <button type="button" aria-pressed={props.fitted} onClick={props.onFit}>
          Fit
        </button>
      </div>
    </section>
  );
}
