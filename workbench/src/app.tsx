import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Preview, View, WorkbenchState } from '../../src/core/api.js';
import type { MarginName, Orientation, PaperName } from '../../src/core/types.js';
import { fetchPreview, fetchState, fetchView, pdfUrl, refresh, toQuery, type Choices } from './api.js';
import { mergeFindings } from './findings.js';
import { FindingsPanel } from './findings-panel.js';
import { PatchPanel } from './patch-panel.js';
import { fitZoom, Sheets } from './sheets.js';
import { ShortcutsPanel, shortcutsEnabled, storeShortcuts } from './shortcuts.js';
import { chooseTheme, currentTheme } from './theme.js';
import { Toolbar } from './toolbar.js';

const ZOOMS = [0.25, 0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.6, 2];

export function App() {
  const [state, setState] = useState<WorkbenchState | null>(null);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(true);
  const [revision, setRevision] = useState(0);
  const [backgrounds, setBackgrounds] = useState(true);
  const [markers, setMarkers] = useState(true);
  const [loupe, setLoupe] = useState(false);
  // Null follows the width of the stage.
  const [chosenZoom, setZoom] = useState<number | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [theme, setTheme] = useState(currentTheme);
  const [shortcuts, setShortcuts] = useState(shortcutsEnabled);
  const stage = useRef<HTMLElement>(null);

  useEffect(() => {
    fetchState().then(
      (loaded) => {
        setState(loaded);
        setChoices(restoreChoices(loaded));
      },
      (reason: Error) => setError(reason.message),
    );
    const events = new EventSource('/api/events');
    events.addEventListener('reload', () => setRevision((n) => n + 1));
    events.addEventListener('open', () => setConnected(true));
    events.addEventListener('error', () => setConnected(false));
    return () => events.close();
  }, []);

  useEffect(() => {
    if (!choices) return;
    history.replaceState(null, '', `?${toQuery(choices)}`);
    const abort = new AbortController();
    setBusy(true);
    setError(null);
    (async () => {
      const nextView = await fetchView(choices, abort.signal);
      if (!previewing) {
        setView(nextView);
        setPreview(null);
        setBusy(false);
      }
      const hasFix = mergeFindings(nextView, null).some(({ fix }) => fix);
      let nextPreview = hasFix ? await fetchPreview(choices, null, abort.signal) : null;
      if (nextPreview && skipped.length > 0) {
        const only = nextPreview.fixes.map(({ id }) => id).filter((id) => !skipped.includes(id));
        nextPreview = await fetchPreview(choices, only, abort.signal);
      }
      setView(nextView);
      setPreview(nextPreview);
      setBusy(false);
    })().catch((reason: Error) => {
      if (abort.signal.aborted) return;
      setError(reason.message);
      setBusy(false);
    });
    return () => abort.abort();
  }, [choices, skipped, revision]);

  const shown = previewing && preview ? preview : view;
  const findings = useMemo(() => (view ? mergeFindings(view, previewing ? preview : null) : []), [view, preview, previewing]);

  const select = (id: string | null) => {
    setSelected(id);
    if (id) requestAnimationFrame(() => stage.current?.querySelector('.mark[aria-pressed="true"]')?.scrollIntoView({ block: 'center', inline: 'nearest' }));
  };
  const change = (patch: Partial<Choices>) => {
    if (patch.doc) {
      setSkipped([]);
      setSelected(null);
      setPreviewing(false);
      stage.current?.scrollTo(0, 0);
    }
    setBusy(true);
    setChoices((now) => now && { ...now, ...patch });
  };

  // A layout effect, because a plain one runs after the repaint and fast key presses would see old state.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).matches('select, input:not([type=checkbox], [type=radio])')) return;
      if (event.key === 'Escape') setLoupe(false);
      if (!shortcuts) return;
      const step = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0;
      if (step && findings.length > 0) {
        const at = findings.findIndex(({ id }) => id === selected);
        const next = at < 0 ? 0 : (at + step + findings.length) % findings.length;
        select(findings[next]!.id);
      } else if (event.key === 'l') setLoupe((on) => !on);
      else if (event.key === 'b') setBackgrounds((on) => !on);
      else if (event.key === 'p' && preview) setPreviewing((on) => !on);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [findings, selected, preview, shortcuts]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setStageWidth(entry!.contentRect.width));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);

  const zoom = chosenZoom ?? (shown && stageWidth > 0 ? fitZoom(shown, stageWidth) : 0.6);
  const larger = ZOOMS.find((step) => step > zoom + 0.01);
  const smaller = ZOOMS.findLast((step) => step < zoom - 0.01);
  const title = state?.documents.find(({ slug }) => slug === choices?.doc)?.title;
  useEffect(() => {
    if (title) document.title = `${title}, printloupe`;
  }, [title]);

  const nextTheme = theme === 'dark' ? 'light' : 'dark';
  const single = state?.documents.length === 1 ? state.documents[0] : undefined;

  return (
    <>
      <header class="masthead">
        <h1>printloupe</h1>
        {single && <p class="document">{single.title}</p>}
        {state && choices && state.documents.length > 1 && (
          <fieldset class="tabs">
            <legend class="hidden">Sample document</legend>
            {state.documents.map(({ slug, title, summary }) => (
              <label key={slug} title={summary}>
                <input type="radio" name="doc" checked={choices.doc === slug} onChange={() => change({ doc: slug })} />
                <span>{title}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div class="actions">
          <button type="button" class="plain" onClick={() => refresh()} disabled={!connected}>
            Render again
          </button>
          {shown && choices ? (
            choices.papers.map((paper) => (
              <a key={paper} class="plain" href={pdfUrl(shown.id, paper, backgrounds)} download>
                {choices.papers.length > 1 ? `Download ${paper === 'a4' ? 'A4' : 'Letter'} PDF` : 'Download PDF'}
              </a>
            ))
          ) : null}
          <button
            type="button"
            class="plain"
            onClick={() => {
              chooseTheme(nextTheme);
              setTheme(nextTheme);
            }}
          >
            Use {nextTheme} theme
          </button>
        </div>
      </header>
      {!connected && (
        <p class="banner" role="alert">
          printloupe has stopped. Start it again in the terminal and this page will reconnect.
        </p>
      )}
      {choices && (
        <Toolbar
          choices={choices}
          onChange={change}
          backgrounds={backgrounds}
          onBackgrounds={setBackgrounds}
          markers={markers}
          onMarkers={setMarkers}
          loupe={loupe}
          onLoupe={setLoupe}
          shortcuts={shortcuts}
          zoom={zoom}
          onZoomIn={larger ? () => setZoom(larger) : null}
          onZoomOut={smaller ? () => setZoom(smaller) : null}
          fitted={chosenZoom === null}
          onFit={() => setZoom(null)}
        />
      )}
      <div class="bench">
        <main class="stage" ref={stage} aria-busy={busy} tabIndex={0} aria-label="Printed sheets">
          {error ? (
            <div class="message" role="alert">
              <h2>This page could not be rendered</h2>
              <p>{error}</p>
              <button type="button" class="strong" onClick={() => setRevision((n) => n + 1)}>
                Try again
              </button>
            </div>
          ) : shown ? (
            <Sheets view={shown} findings={findings} backgrounds={backgrounds} markers={markers} loupe={loupe} zoom={zoom} selected={selected} onSelect={select} />
          ) : (
            <p class="message" role="status">
              Printing the page in Chromium
            </p>
          )}
        </main>
        <aside class="panel" aria-label="Results">
          {view && !error && (
            <>
              <FindingsPanel findings={findings} selected={selected} onSelect={select} />
              {!preview && findings.some(({ fix }) => fix) && <p class="patch quiet" role="status">Building a patch and printing the page with it</p>}
              {preview && preview.fixes.length > 0 && (
                <PatchPanel
                  base={view}
                  preview={preview}
                  previewing={previewing}
                  onPreviewing={setPreviewing}
                  skipped={skipped}
                  onSkipped={(ids) => {
                    setBusy(true);
                    setSkipped(ids);
                    setPreviewing(true);
                  }}
                />
              )}
            </>
          )}
          <ShortcutsPanel
            enabled={shortcuts}
            onEnabled={(on) => {
              storeShortcuts(on);
              setShortcuts(on);
            }}
          />
          {state && <p class="colophon">{state.browser}. {state.watching ? 'Watching local files for changes.' : 'Not watching for changes.'}</p>}
        </aside>
      </div>
    </>
  );
}

/** The address bar keeps the choices, so a reload or a second tab shows the same sheets. */
function restoreChoices({ documents, initial }: WorkbenchState): Choices {
  const query = new URLSearchParams(location.search);
  const doc = documents.find(({ slug }) => slug === query.get('doc'))?.slug;
  if (!doc) return { doc: documents[0]!.slug, ...initial };
  return {
    doc,
    papers: (query.get('papers')?.split(',') ?? initial.papers) as PaperName[],
    orientation: (query.get('orientation') ?? initial.orientation) as Orientation,
    margins: (query.get('margins') ?? initial.margins) as MarginName,
  };
}
