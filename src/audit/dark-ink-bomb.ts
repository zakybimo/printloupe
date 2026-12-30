import type { Capture } from '../browser/captured.js';
import type { ElementFacts, Rgba } from '../browser/inpage.js';
import type { CssRule } from '../core/types.js';
import { darkRatio } from '../pdf/raster.js';
import { contrast, isDark, percent, printing, READABLE, selectorFor, WHITE, wholeSheet, type Hit } from './model.js';

const HEAVY_PAGE = 0.35;
const LARGE_SURFACE = 0.2;
const NESTED_SURFACE = 0.05;
const INK: Rgba = [17, 17, 17, 1];
const PAPER = { background: '#fff', color: '#111' };

type Declarations = CssRule['declarations'];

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

  const changes = repaint(elements, surfaces);
  const toRules = ruleWriter(capture, changes);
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
function repaint(elements: ElementFacts[], surfaces: Set<number>): Map<number, Declarations> {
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
  return changes;
}

/** Elements whose colour is seen in their own text, or in text below that inherits it. */
function textColored(elements: ElementFacts[]): Set<number> {
  const found = new Set<number>();
  for (let i = elements.length - 1; i >= 0; i--) {
    const { visible, ownText, inheritsColor, parent } = elements[i]!;
    if (visible && ownText) found.add(i);
    if (found.has(i) && inheritsColor) found.add(parent);
  }
  return found;
}

/** Writes the changes as rules that reach no printed element with other needs. */
function ruleWriter(capture: Capture, changes: Map<number, Declarations>): (members: number[]) => CssRule[] {
  const onPaper = printing(capture);
  const bodies = new Map([...changes].map(([i, declarations]) => [i, JSON.stringify(declarations)]));
  return (members) => {
    const rules = new Map<string, CssRule>();
    for (const i of members) {
      const declarations = changes.get(i);
      const { group } = capture.elements[i]!;
      if (!declarations || rules.has(group + bodies.get(i))) continue;
      const selector = selectorFor(capture, i, (match) => bodies.get(match) === bodies.get(i) || !onPaper.has(match));
      rules.set(selector + bodies.get(i), { selector, declarations });
    }
    return [...rules.values()];
  };
}

const toCss = ([r, g, b, a]: Rgba): string => (a === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a.toFixed(2)})`);
