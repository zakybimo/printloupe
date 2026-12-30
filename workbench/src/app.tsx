import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Preview, View, WorkbenchState } from '../../src/core/api.js';
import { PAPERS } from '../../src/core/paper.js';
import type { MarginName, Orientation, PaperName } from '../../src/core/types.js';
import { fetchPreview, fetchState, fetchView, pdfUrl, refresh, toQuery, type Choices } from './api.js';
import { mergeFindings } from './findings.js';
import { FindingsPanel } from './findings-panel.js';
import { PatchPanel, type Proof } from './patch-panel.js';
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
  const [proof, setProof] = useState<Proof>('original');
  /** CSS written by hand that was applied, and an edit that was not. */
  const [custom, setCustom] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(true);
  const [revision, setRevision] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [backgrounds, setBackgrounds] = useState(true);
  const [grayscale, setGrayscale] = useState(false);
  const [markers, setMarkers] = useState(true);
  const [loupe, setLoupe] = useState(false);
  // Null follows the width of the stage.
  const [chosenZoom, setZoom] = useState<number | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [theme, setTheme] = useState(currentTheme);
  const [shortcuts, setShortcuts] = useState(shortcutsEnabled);
  const stage = useRef<HTMLElement>(null);
  const missing = useRef(new Set<string>());

  const load = () =>
    fetchState().then(
      (loaded) => {
        setState(loaded);
        setChoices((now) => (now && loaded.documents.some(({ slug }) => slug === now.doc) ? now : restoreChoices(loaded)));
        setRevision((n) => n + 1);
      },
      (reason: Error) => setError(reason.message),
    );

  useEffect(() => {
    let lost = false;
    load();
    const events = new EventSource('/api/events');
    events.addEventListener('reload', () => setRevision((n) => n + 1));
    events.addEventListener('open', () => {
      setConnected(true);
      // A new server process does not know the sheets on screen.
      if (lost) load();
      lost = false;
    });
    events.addEventListener('error', () => {
      setConnected(false);
      lost = true;
    });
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
      if (proof === 'original') {
        setView(nextView);
        setPreview(null);
        setBusy(false);
      }
      const hasFix = mergeFindings(nextView, null).some(({ fix }) => fix);
      const nextPreview = hasFix || custom !== null ? await fetchPreview(choices, custom === null ? { without: skipped } : { css: custom }, abort.signal) : null;
      setView(nextView);
      setPreview(nextPreview);
      setBusy(false);
    })().catch((reason: Error) => {
      if (abort.signal.aborted) return;
      setError(reason.message);
      setBusy(false);
    });
    return () => abort.abort();
  }, [choices, skipped, custom, revision, attempt]);

  // Without any CSS there is nothing to compare the original with.
  const patched = preview?.css.trim() ? preview : null;
  const mode: Proof = patched ? proof : 'original';
  const shown = mode === 'original' ? view : patched;
  const findings = useMemo(() => (view ? mergeFindings(view, mode === 'original' ? null : patched) : []), [view, patched, mode]);

  const select = (id: string | null) => {
    setSelected(id);
    if (id) requestAnimationFrame(() => stage.current?.querySelector('.mark[aria-pressed="true"]')?.scrollIntoView({ block: 'center', inline: 'nearest' }));
  };
  const print = (css: string | null) => {
    if (css !== custom) setBusy(true);
    setCustom(css);
    setDraft(null);
  };
  const showPatched = () => setProof((now) => (now === 'original' ? 'patched' : now));
  const change = (patch: Partial<Choices>) => {
    if (patch.doc) {
      setSkipped([]);
      setSelected(null);
      print(null);
      setProof('original');
      stage.current?.scrollTo(0, 0);
    }
    setBusy(true);
    setChoices((now) => now && { ...now, ...patch });
  };
  const openSample = (doc: string) => {
    const papersOf = (name: string) => state!.documents.find(({ slug }) => slug === name)!.papers;
    // Papers the user picked stay. Otherwise each sample opens on the ones that show its problem.
    const untouched = String(choices!.papers) === String(papersOf(choices!.doc));
    change({ doc, papers: untouched ? papersOf(doc) : choices!.papers });
  };
  /** The server only keeps recent renders. One new attempt per render, so a lasting failure does not loop. */
  const renderMissing = (viewId: string) => {
    if (!connected || missing.current.has(viewId)) return;
    missing.current.add(viewId);
    setAttempt((n) => n + 1);
  };

  // A layout effect, because a plain one runs after the repaint and fast key presses would see old state.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).matches('select')) return;
      if (event.key === 'Escape') setLoupe(false);
      if (!shortcuts || (event.target as HTMLElement).matches('textarea, input:not([type=checkbox], [type=radio])')) return;
      const step = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0;
      if (step && findings.length > 0) {
        const at = findings.findIndex(({ id }) => id === selected);
        const next = at < 0 ? 0 : (at + step + findings.length) % findings.length;
        select(findings[next]!.id);
      } else if (event.key === 'l') setLoupe((on) => !on);
      else if (event.key === 'b') setBackgrounds((on) => !on);
      else if (event.key === 'g') setGrayscale((on) => !on);
      else if (event.key === 'p' && patched) setProof((now) => (now === 'patched' ? 'original' : 'patched'));
      else if (event.key === 'c' && patched) setProof((now) => (now === 'compare' ? 'original' : 'compare'));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [findings, selected, patched, shortcuts]);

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
                <input type="radio" name="doc" checked={choices.doc === slug} onChange={() => openSample(slug)} />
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
                {choices.papers.length > 1 ? `Download ${PAPERS[paper].label} PDF` : 'Download PDF'}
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
          grayscale={grayscale}
          onGrayscale={setGrayscale}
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
        <main class={grayscale ? 'stage grayscale' : 'stage'} ref={stage} aria-busy={busy} tabIndex={0} aria-label="Printed sheets">
          {error ? (
            <div class="message" role="alert">
              <h2>This page could not be rendered</h2>
              <p>{error}</p>
              <button type="button" class="strong" onClick={load}>
                Try again
              </button>
            </div>
          ) : shown ? (
            <Sheets view={shown} before={mode === 'compare' ? view : null} findings={findings} backgrounds={backgrounds} markers={markers} loupe={loupe} zoom={zoom} selected={selected} onSelect={select} attempt={attempt} onMissing={renderMissing} />
          ) : (
            <p class="message" role="status">
              Printing the page in Chromium
            </p>
          )}
        </main>
        <aside class="panel" aria-label="Results">
          {view && !error && <FindingsPanel findings={findings} selected={selected} onSelect={select} />}
          {/* CSS written by hand may be what failed, so it has to stay within reach. */}
          {view && (!error || custom !== null) && (
            <PatchPanel
              base={view}
              preview={error ? null : preview}
              proof={mode}
              onProof={setProof}
              backgrounds={backgrounds}
              shortcuts={shortcuts}
              skipped={skipped}
              onSkipped={(ids) => {
                print(null);
                setBusy(true);
                setSkipped(ids);
                showPatched();
              }}
              draft={draft}
              onDraft={setDraft}
              custom={custom}
              onApply={(css) => {
                print(css);
                showPatched();
              }}
              onReset={() => print(null)}
            />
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
  if (!doc) return { ...initial, doc: documents[0]!.slug, papers: documents[0]!.papers };
  return {
    doc,
    papers: (query.get('papers')?.split(',') ?? initial.papers) as PaperName[],
    orientation: (query.get('orientation') ?? initial.orientation) as Orientation,
    margins: (query.get('margins') ?? initial.margins) as MarginName,
  };
}
