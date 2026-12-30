import type { Browser, Page } from 'playwright-core';
import { UserError } from '../core/errors.js';
import type { Target } from '../core/target.js';
import type { Box, Fragment, PageSetup, SheetInfo } from '../core/types.js';
import type { PdfEngine } from '../pdf/pdfium.js';
import type { Raster } from '../pdf/raster.js';
import { addSentinels, applyPatch, collectFacts, paintProbe, removeSentinels, type ElementFacts } from './inpage.js';

export interface CaptureRequest {
  browser: Browser;
  engine: PdfEngine;
  target: Target;
  setup: PageSetup;
  patchCss: string;
}

export interface Capture {
  setup: PageSetup;
  /** The documents a user would get, with background graphics on and off. */
  pdf: { on: Uint8Array; off: Uint8Array };
  sheets: SheetInfo[];
  scale: number;
  /** Chromium shrank the document because its content was too wide. */
  shrunk: boolean;
  elements: ElementFacts[];
  /** Painted fragments, indexed like `elements`. */
  fragments: Fragment[][];
  /** Low resolution pixels, one per point. */
  raster(page: number, backgrounds: 'on' | 'off'): Raster;
  /** Frees the pixels once the rules have run. */
  releasePixels(): void;
  notices: string[];
  /** Local files the page loaded, for watching. */
  files: string[];
}

const VIEWPORT = { width: 1280, height: 900 };
const LOAD_TIMEOUT = 30_000;
const ELEMENT_LIMIT = 20_000;
const BOX_COLOR = 0xfe01fd;
const RULER_COLOR = 0xfd02fe;
const PX_TO_PT = 0.75;

export async function capture({ browser, engine, target, setup, patchCss }: CaptureRequest): Promise<Capture> {
  const context = await browser.newContext({ viewport: VIEWPORT, bypassCSP: true });
  try {
    const page = await context.newPage();
    const files = new Set<string>();
    page.on('request', (request) => {
      if (request.url().startsWith('file:')) files.add(request.url());
    });
    await load(page, target);
    if (patchCss) await page.evaluate(applyPatch, patchCss);
    await page.emulateMedia({ media: 'print' });

    const print = (printBackground: boolean) => printPdf(page, setup, printBackground);
    const on = await print(true);
    const off = await print(false);
    const { sheets, scale } = await measureSheets(page, engine, print, on);

    const [first] = sheets;
    await page.setViewportSize({
      width: Math.max(1, Math.round(first!.printable.width / PX_TO_PT)),
      height: Math.max(1, Math.round(first!.printable.height / PX_TO_PT)),
    });
    const { elements, overflow, total } = await page.evaluate(collectFacts, ELEMENT_LIMIT);
    await page.setViewportSize(VIEWPORT);
    await page.evaluate(paintProbe);
    const probe = engine.fills(await print(true));

    const shrunk = scale < 0.995 && overflow > 1;
    const notices: string[] = [];
    if (probe.length !== sheets.length) {
      notices.push('A script on the page changed its layout while it was being measured, so finding positions are approximate.');
    }
    if (Math.abs(first!.printable.x - setup.marginMm * (72 / 25.4)) > 3) {
      notices.push('The page sets its own @page margin, so the margins option has no effect.');
    }
    if (scale < 0.995 && !shrunk) {
      notices.push('The page sets its own @page size, so Chromium scaled it to fit the chosen sheet.');
    }
    if (total > ELEMENT_LIMIT) {
      notices.push(`The page has ${total} elements. Only the first ${ELEMENT_LIMIT} were audited.`);
    }

    return {
      setup,
      pdf: { on, off },
      sheets,
      scale: shrunk ? scale : 1,
      shrunk,
      elements,
      fragments: toFragments(probe, elements.length),
      ...rasterCache(engine, { on, off }),
      notices,
      files: [...files],
    };
  } finally {
    await context.close();
  }
}

async function load(page: Page, target: Target): Promise<void> {
  let response;
  try {
    response = await page.goto(target.url, { waitUntil: 'load', timeout: LOAD_TIMEOUT });
  } catch (error) {
    const reason = String(error).match(/net::(\w+)|Timeout \d+ms exceeded/)?.[0] ?? String(error);
    throw new UserError(`Could not load ${target.url}: ${reason.replace('net::', '')}.`);
  }
  if (response && response.status() >= 400) {
    throw new UserError(`${target.url} answered ${response.status()}. Nothing was audited.`);
  }
  if (/^https?:/.test(target.url)) {
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  }
  await page.evaluate(() => document.fonts.ready.then(() => {}));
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
  const sheets = engine.pageSizes(original).map(({ width, height }, index): SheetInfo => {
    const box = (fills[index] ?? fills[0])?.find(({ color }) => color === BOX_COLOR);
    const printable: Box = box ? { x: box.x, y: box.y, width: box.width, height: box.height } : { x: 0, y: 0, width, height };
    return { page: index + 1, widthPt: width, heightPt: height, printable };
  });
  const ruler = fills[0]?.find(({ color }) => color === RULER_COLOR);
  const scale = ruler ? ruler.width / (100 * PX_TO_PT) : 1;
  return { sheets, scale: scale > 0.995 ? 1 : scale };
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
