import type { Capture } from '../browser/captured.js';
import type { DrawnText, ElementFacts, Rgba } from '../browser/inpage.js';
import type { CssRule } from '../core/types.js';
import { darkRatio } from '../pdf/raster.js';
import { contrast, isDark, percent, printing, READABLE, selectorFor, uniqueSelector, WHITE, wholeSheet, type Hit } from './model.js';

const HEAVY_PAGE = 0.35;
const LARGE_SURFACE = 0.2;
const NESTED_SURFACE = 0.05;
const INK: Rgba = [17, 17, 17, 1];
const PAPER = { background: '#fff', color: '#111' };
const EVERY_LABEL = ' :is(text, tspan, textPath)';

type Declarations = CssRule['declarations'];

/** What changes in the colours of the page. */
interface Repaint {
  elements: Map<number, Declarations>;
  /** For generated content and SVG labels, by their path. Form values follow their element. */
  drawn: Map<number, Map<string, Declarations>>;
}

export function darkInkBomb(capture: Capture): { hits: Hit[]; surfaces: Set<number> } {
  const { elements, fragments, sheets } = capture;
  const surfaces = new Set<number>();
  const heavy = sheets
    .map(({ page }) => ({ page, ratio: darkRatio(capture.raster(page, 'on')) }))
    .filter(({ ratio }) => ratio >= HEAVY_PAGE);
  if (heavy.length === 0) return { hits: [], surfaces };

  const sheetArea = sheets[0]!.widthPt * sheets[0]!.heightPt;
  const coverage = (i: number) => (i < 2 ? 1 : Math.max(0, ...fragments[i]!.map((f) => f.width * f.height)) / sheetArea);
  const darkSurface = (i: number, share: number) => {
    const { visible, gradientText, surface } = elements[i]!;
    return visible && !gradientText && isDark(surface) && coverage(i) >= share;
  };

  const roots = new Map<number, number[]>();
  const rootOf = elements.map(() => -1);
  elements.forEach(({ parent }, i) => {
    rootOf[i] = rootOf[parent] ?? -1;
    if (rootOf[i] < 0 && darkSurface(i, LARGE_SURFACE)) roots.set((rootOf[i] = i), []);
    if (rootOf[i] < 0) return;
    roots.get(rootOf[i])!.push(i);
    if (rootOf[i] === i || darkSurface(i, NESTED_SURFACE)) surfaces.add(i);
  });

  const toRules = ruleWriter(capture, repaint(elements, surfaces));
  const worst = heavy.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  const hits = [...roots].map(([root, members]): Hit => ({
    element: elements[root]!,
    severity: 'warn',
    message: 'Large dark surface goes to paper',
    evidence: `${percent(worst.ratio)} of page ${worst.page} is dark ink with background graphics on.`,
    locations: root < 2 ? heavy.map(({ page }) => wholeSheet(capture, page)) : fragments[root]!,
    fix: toRules(members),
    advice: 'Print dark themes as dark text on white.',
  }));
  return { hits, surfaces };
}

/** What each element needs once the surfaces are white: a white background, dark text, or its old colour on a badge that stays. */
function repaint(elements: ElementFacts[], surfaces: Set<number>): Repaint {
  const changes = new Map<number, Declarations>();
  const colorsText = textColored(elements);
  const after: ({ paper: boolean; color: Rgba } | undefined)[] = [];
  elements.forEach((element, i) => {
    const up = after[element.parent];
    if (surfaces.has(i)) {
      changes.set(i, PAPER);
      after.push({ paper: true, color: INK });
      return;
    }
    if (!up) {
      after.push(undefined);
      return;
    }
    const ownSurface = !element.gradientText && (element.surface[3] > 0.5 || element.photo);
    const paper = up.paper && !ownSurface;
    const color = element.inheritsColor ? up.color : element.color;
    const unreadable = contrast(color, paper ? WHITE : element.surface) < READABLE || (ownSurface && element.photo);
    let wanted = color;
    if (paper && unreadable) wanted = INK;
    else if (ownSurface && unreadable) wanted = element.color;
    if (String(wanted) === String(color) || !colorsText.has(i)) {
      after.push({ paper, color });
      return;
    }
    const value = wanted === INK ? PAPER.color : toCss(wanted);
    changes.set(i, element.gradientText ? { color: value, '-webkit-text-fill-color': value } : { color: value });
    after.push({ paper, color: wanted });
  });
  const drawn = new Map(
    elements.flatMap((element, i): [number, Map<string, Declarations>][] => {
      const host = after[i];
      const recolored = host ? element.drawn.flatMap((text) => recolor(text, host)) : [];
      return recolored.length > 0 ? [[i, new Map(recolored)]] : [];
    }),
  );
  return { elements: changes, drawn };
}

/** The new colour of drawn text, if following its element does not give it the right one. */
function recolor({ path, color, property, follows, backed }: DrawnText, host: { paper: boolean; color: Rgba }): [path: string, Declarations][] {
  if (!path) return [];
  const now = follows ? host.color : color;
  const wanted = backed ? color : host.paper && contrast(now, WHITE) < READABLE ? INK : now;
  if (String(wanted) === String(now)) return [];
  return [[path, { [property]: wanted === INK ? PAPER.color : toCss(wanted) }]];
}

/** Elements whose colour is seen in their own text, or in text below that inherits it. */
function textColored(elements: ElementFacts[]): Set<number> {
  const found = new Set<number>();
  for (let i = elements.length - 1; i >= 0; i--) {
    const { visible, ownText, drawn, inheritsColor, parent } = elements[i]!;
    if (visible && (ownText || drawn.some(({ follows, backed }) => follows && !backed))) found.add(i);
    if (found.has(i) && inheritsColor) found.add(parent);
  }
  return found;
}

/** Writes the changes as rules that reach no printed element with other needs. */
function ruleWriter(capture: Capture, { elements: changes, drawn }: Repaint): (members: number[]) => CssRule[] {
  const onPaper = printing(capture);
  const bodies = new Map([...changes].map(([i, declarations]) => [i, JSON.stringify(declarations)]));
  return (members) => {
    const rules = new Map<string, CssRule>();
    for (const i of members) {
      for (const rule of drawnRules(i)) rules.set(JSON.stringify(rule), rule);
      const declarations = changes.get(i);
      const { group } = capture.elements[i]!;
      if (!declarations || rules.has(group + bodies.get(i))) continue;
      const selector = selectorFor(capture, i, (match) => bodies.get(match) === bodies.get(i) || !onPaper.has(match));
      rules.set(selector + bodies.get(i), { selector, declarations });
    }
    return [...rules.values()];
  };

  function drawnRules(i: number): CssRule[] {
    const texts = drawn.get(i);
    if (!texts) return [];
    if (allInk(i)) {
      return [{ selector: selectorFor(capture, i, (match) => allInk(match) || !onPaper.has(match)) + EVERY_LABEL, declarations: { fill: PAPER.color } }];
    }
    return [...texts].map(([path, declarations]) => {
      const same = (match: number) => {
        const other = drawn.get(match)?.get(path);
        return other ? JSON.stringify(other) === JSON.stringify(declarations) : !onPaper.has(match) || !capture.elements[match]!.drawn.some((text) => text.path === path);
      };
      const selector = path.startsWith('::') ? selectorFor(capture, i, same) : uniqueSelector(capture.elements, i);
      return { selector: selector + path, declarations };
    });
  }

  /** Every label of an SVG is SVG text and ends up dark, so one rule can say so. */
  function allInk(i: number): boolean {
    const { tag, drawn: labels } = capture.elements[i]!;
    return tag === 'svg' && labels.length > 0 && labels.every(({ path, property, follows, backed }) => drawn.get(i)?.get(path)?.fill === PAPER.color || (property === 'fill' && follows && !backed && drawn.has(i)));
  }
}

const toCss = ([r, g, b, a]: Rgba): string => (a === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a.toFixed(2)})`);
