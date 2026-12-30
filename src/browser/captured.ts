import type { Fragment, PageSetup, SheetInfo } from '../core/types.js';
import type { Raster } from '../pdf/raster.js';
import type { ElementFacts } from './inpage.js';

/** Everything the rules know about one page on one paper. */
export interface Capture {
  setup: PageSetup;
  /** The documents a user would get, with background graphics on and off. */
  pdf: { on: Uint8Array; off: Uint8Array };
  sheets: SheetInfo[];
  scale: number;
  /** Chromium shrank the document because its content was too wide. */
  shrunk: boolean;
  elements: ElementFacts[];
  /** For each group with several matches, the indexes of all of them. -1 stands for an element that was not audited. */
  shared: Map<string, number[]>;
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
