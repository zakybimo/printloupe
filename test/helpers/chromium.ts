import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll } from 'vitest';
import { capture } from '../../src/browser/capture.js';
import { uniqueSelector } from '../../src/audit/model.js';
import type { Capture } from '../../src/browser/captured.js';
import { defaultSearch, findBrowser } from '../../src/browser/detect.js';
import { resolveSetup } from '../../src/core/paper.js';
import type { SetupRequest } from '../../src/core/types.js';
import { PdfEngine } from '../../src/pdf/pdfium.js';

/** One browser per test file, with helpers that turn an HTML string into a capture. */
export function useChromium() {
  let browser: Browser;
  let engine: PdfEngine;

  beforeAll(async () => {
    [browser, engine] = await Promise.all([
      chromium.launch({ executablePath: findBrowser(defaultSearch()).path }),
      PdfEngine.create(),
    ]);
  });
  afterAll(() => browser.close());

  const captureHtml = (html: string, setup: Partial<SetupRequest> = {}, patchCss = ''): Promise<Capture> => {
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Test</title></head><body>${html}</body></html>`;
    const target = { url: `data:text/html;charset=utf-8,${encodeURIComponent(page)}`, label: 'test', shown: 'test', file: null };
    return capture({ browser, engine, target, setup: resolveSetup({ paper: 'a4', ...setup }), patchCss });
  };
  return { captureHtml, browser: () => browser, engine: () => engine };
}

export function elementIn(result: Capture, selector: string) {
  const selectors = result.elements.map((_, i) => uniqueSelector(result.elements, i));
  const index = selectors.indexOf(selector);
  if (index < 0) throw new Error(`No element ${selector} in ${selectors.join(', ')}`);
  return { ...result.elements[index]!, fragments: result.fragments[index]! };
}
