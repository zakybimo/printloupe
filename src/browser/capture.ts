import type { Browser, BrowserContext, Page } from 'playwright-core';
import { UserError } from '../core/errors.js';
import type { Target } from '../core/target.js';
import type { Box, Fragment, PageSetup, SheetInfo } from '../core/types.js';
import type { PdfEngine } from '../pdf/pdfium.js';
import { inkPercent, type Raster } from '../pdf/raster.js';
import type { Capture } from './captured.js';
import { addSentinels, applyCss, collectFacts, paintProbe, PROBE_CSS, removeSentinels, settleAnimations, STILL_CSS } from './inpage.js';

export interface CaptureRequest {
  browser: Browser;
  engine: PdfEngine;
  target: Target;
  setup: PageSetup;
  patchCss: string;
  /** Milliseconds for the whole capture. */
  deadline?: number;
}

/** A sheet before its ink is measured. */
type Outline = Omit<SheetInfo, 'inkPercent' | 'inkPercentNoBg'>;

const VIEWPORT = { width: 1280, height: 900 };
const LOAD_TIMEOUT = 30_000;
/** Long enough for a book, and an end for pages that never finish. */
export const DEADLINE = 120_000;
const ELEMENT_LIMIT = 20_000;
const BOX_COLOR = 0xfe01fd;
const RULER_COLOR = 0xfd02fe;
const PX_TO_PT = 0.75;
const MM_TO_PT = 72 / 25.4;

export async function capture(request: CaptureRequest): Promise<Capture> {
  const { browser, target, deadline = DEADLINE } = request;
  const context = await browser.newContext({ viewport: VIEWPORT, bypassCSP: true });
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, fail) => {
    const message = `${target.shown} was not done after ${deadline / 1000} seconds. A script on the page may never stop.`;
    timer = setTimeout(() => fail(new UserError(message)), deadline);
  });
  try {
    return await Promise.race([measure(context, request), late]);
  } catch (error) {
    if (!/(?:page|target) crashed/i.test(String(error))) throw error;
    throw new UserError(`Chromium crashed while printing ${target.shown}. The page may need more memory than it can get.`);
  } finally {
    clearTimeout(timer);
    await context.close();
  }
}

async function measure(context: BrowserContext, { engine, target, setup, patchCss }: CaptureRequest): Promise<Capture> {
  const page = await context.newPage();
  const files = new Set<string>();
  page.on('request', (request) => {
    if (request.url().startsWith('file:')) files.add(request.url());
  });
  const limits = await limit(page, target);
  await load(page, target);
  limits.check();
  await page.evaluate(applyCss, STILL_CSS);
  if (patchCss) await page.evaluate(applyCss, patchCss);
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(settleAnimations);

  const print = (printBackground: boolean) => printPdf(page, setup, printBackground);
  const on = await print(true);
  const off = await print(false);
  const { outlines, scale } = await measureSheets(page, engine, print, on);

  const [first] = outlines;
  // A page of another size is scaled or centred on the sheet, which moves the margins as well.
  const movedMargins = marginsDiffer(first!, setup);
  const ownSize = movedMargins && (await setsPageSize(page, engine, first!));
  await page.setViewportSize({
    width: Math.max(1, Math.round(first!.printable.width / PX_TO_PT)),
    height: Math.max(1, Math.round(first!.printable.height / PX_TO_PT)),
  });
  const { elements, shared, overflow, total } = await page.evaluate(collectFacts, ELEMENT_LIMIT);
  await page.setViewportSize(VIEWPORT);
  await page.evaluate(applyCss, PROBE_CSS);
  await page.evaluate(paintProbe);
  const probe = engine.fills(await print(true));

  limits.check();

  const shrunk = scale < 0.995 && overflow > 1;
  const notices: string[] = [];
  if (limits.refused.size > 0) {
    const [files, were] = limits.refused.size === 1 ? ['file', 'was'] : ['files', 'were'];
    notices.push(`${limits.refused.size} local ${files} outside the allowed folder ${were} not loaded, so the page may look different.`);
  }
  if (probe.length !== outlines.length) {
    notices.push('A script on the page changed its layout while it was being measured, so finding positions are approximate.');
  }
  if (Math.abs(first!.widthPt - setup.widthMm * MM_TO_PT) > 3) {
    notices.push('The page sets its own @page orientation, so the chosen one has no effect.');
  }
  if (ownSize) {
    notices.push('The page sets its own @page size, so Chromium fitted that page onto the chosen sheet.');
  } else if (movedMargins) {
    notices.push('The page sets its own @page margin, so the margins option has no effect.');
  }
  if (total > ELEMENT_LIMIT) {
    notices.push(`The page has ${total} elements. Only the first ${ELEMENT_LIMIT} were audited.`);
  }

  const pixels = rasterCache(engine, { on, off });
  return {
    setup,
    pdf: { on, off },
    sheets: outlines.map((outline) => ({
      ...outline,
      inkPercent: inkPercent(pixels.raster(outline.page, 'on')),
      inkPercentNoBg: inkPercent(pixels.raster(outline.page, 'off')),
    })),
    scale: shrunk ? scale : 1,
    shrunk,
    elements,
    shared: new Map(shared),
    fragments: toFragments(probe, elements.length),
    ...pixels,
    notices,
    files: [...files],
  };
}

async function setsPageSize(page: Page, engine: PdfEngine, { widthPt, heightPt }: Outline): Promise<boolean> {
  const pdf = await page.pdf({ width: `${widthPt / 72}in`, height: `${heightPt / 72}in`, preferCSSPageSize: true });
  const { width, height } = engine.pageSizes(pdf)[0]!;
  return Math.abs(width - widthPt) > 3 || Math.abs(height - heightPt) > 3;
}

function marginsDiffer({ printable, widthPt, heightPt }: Outline, { marginMm }: PageSetup): boolean {
  const { x, y, width, height } = printable;
  return [x, y, widthPt - x - width, heightPt - y - height].some((margin) => Math.abs(margin - marginMm * MM_TO_PT) > 3);
}

/** Holds the page to what its target allows. A redirect cannot be stopped on the way, so `check` refuses where it ended. */
async function limit(page: Page, { allows, shown }: Target): Promise<{ refused: Set<string>; check(): void }> {
  const refused = new Set<string>();
  let strayed: string | null = null;
  if (allows) {
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && !allows(frame.url())) strayed ??= frame.url();
    });
    await page.route(
      () => true,
      (route, request) => {
        const url = request.url();
        const local = url.startsWith('file:');
        const leaves = request.isNavigationRequest() && request.frame() === page.mainFrame();
        if ((!local && !leaves) || allows(url)) return route.continue();
        if (leaves) strayed ??= url;
        else refused.add(url);
        return route.abort('accessdenied');
      },
    );
  }
  return {
    refused,
    check() {
      if (strayed) throw new UserError(`${shown} moved on to ${URL.parse(strayed)?.host || 'another page'}, which may not be opened.`);
    },
  };
}

async function load(page: Page, target: Target): Promise<void> {
  let response;
  try {
    response = await page.goto(target.url, { waitUntil: 'load', timeout: LOAD_TIMEOUT });
  } catch (error) {
    const reason = String(error).match(/net::(\w+)|Timeout \d+ms exceeded/)?.[0] ?? String(error).replaceAll(target.url, target.shown);
    throw new UserError(`Could not load ${target.shown}: ${reason.replace('net::', '')}.`);
  }
  if (response && response.status() >= 400) {
    throw new UserError(`${target.shown} answered ${response.status()}. Nothing was audited.`);
  }
  if (/^https?:/.test(target.url)) {
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  }
  // Through the prototype, because a form called "fonts" hides the document's own property.
  await page.evaluate(() => (Reflect.get(Document.prototype, 'fonts', document) as FontFaceSet).ready.then(() => {}));
}

function printPdf(page: Page, setup: PageSetup, printBackground: boolean): Promise<Buffer> {
  const margin = `${setup.marginMm}mm`;
  return page.pdf({
    width: `${setup.widthMm}mm`,
    height: `${setup.heightMm}mm`,
    margin: { top: margin, right: margin, bottom: margin, left: margin },
    printBackground,
  });
}

async function measureSheets(page: Page, engine: PdfEngine, print: (backgrounds: boolean) => Promise<Buffer>, original: Buffer) {
  const css = (color: number) => `#${color.toString(16)}`;
  await page.evaluate(addSentinels, { box: css(BOX_COLOR), ruler: css(RULER_COLOR) });
  const pdf = await print(true);
  await page.evaluate(removeSentinels);

  const fills = engine.fills(pdf);
  const outlines = engine.pageSizes(original).map(({ width, height }, index): Outline => {
    const box = (fills[index] ?? fills[0])?.find(({ color }) => color === BOX_COLOR);
    const printable: Box = box ? { x: box.x, y: box.y, width: box.width, height: box.height } : { x: 0, y: 0, width, height };
    return { page: index + 1, widthPt: width, heightPt: height, printable };
  });
  const ruler = fills[0]?.find(({ color }) => color === RULER_COLOR);
  const scale = ruler ? ruler.width / (100 * PX_TO_PT) : 1;
  return { outlines, scale: scale > 0.995 ? 1 : scale };
}

/** Joins the rectangles of one element on one page, for example the cells of a table row. */
function toFragments(pages: ReturnType<PdfEngine['fills']>, count: number): Fragment[][] {
  const fragments: Fragment[][] = Array.from({ length: count }, () => []);
  pages.forEach((fills, index) => {
    const page = index + 1;
    for (const fill of fills) {
      const list = fragments[fill.color - 1];
      if (!list) continue;
      const last = list.at(-1);
      if (last?.page !== page) {
        list.push({ page, x: fill.x, y: fill.y, width: fill.width, height: fill.height });
        continue;
      }
      const right = Math.max(last.x + last.width, fill.x + fill.width);
      const bottom = Math.max(last.y + last.height, fill.y + fill.height);
      last.x = Math.min(last.x, fill.x);
      last.y = Math.min(last.y, fill.y);
      last.width = right - last.x;
      last.height = bottom - last.y;
    }
  });
  return fragments;
}

function rasterCache(engine: PdfEngine, pdf: Capture['pdf']): Pick<Capture, 'raster' | 'releasePixels'> {
  const cache = new Map<string, Raster>();
  const raster: Capture['raster'] = (page, backgrounds) => {
    const key = `${backgrounds}${page}`;
    let pixels = cache.get(key);
    if (!pixels) {
      pixels = engine.rasterize(pdf[backgrounds], page, 1);
      if (cache.size >= 16) cache.delete(cache.keys().next().value!);
      cache.set(key, pixels);
    }
    return pixels;
  };
  return { raster, releasePixels: () => cache.clear() };
}
