import type { Finding, Inspection, LostContent, MarginName, Orientation, PaperName } from './types.js';

/** What the workbench page and the local server say to each other. */

export interface DocumentInfo {
  slug: string;
  title: string;
  summary: string;
  /** The papers it opens on. */
  papers: PaperName[];
}

export interface WorkbenchState {
  version: string;
  browser: string;
  watching: boolean;
  documents: DocumentInfo[];
  initial: { papers: PaperName[]; orientation: Orientation; margins: MarginName };
}

export interface View {
  /** Names this render in image and PDF URLs. */
  id: string;
  papers: Inspection[];
  crossPaper: Finding[];
}

/** What to print the page with: every fix but these, or CSS written by hand, which takes the place of the fixes. */
export interface PreviewRequest {
  without?: string[];
  css?: string;
}

/** In bytes of UTF-8. */
export const LARGEST_CSS = 64 * 1024;
export const CSS_TOO_LARGE = `Print CSS can be up to ${LARGEST_CSS / 1024} KB.`;
export const isTooLarge = (css: string): boolean => new TextEncoder().encode(css).length > LARGEST_CSS;

export interface Preview extends View {
  css: string;
  /** The CSS was written by hand, not generated. */
  custom: boolean;
  /** Everything the patch can include, with follow-ups the patch itself made necessary. */
  fixes: Finding[];
  /** The fixes in `css`. None of them when it was written by hand. */
  enabled: string[];
  /** Content that prints without the patch and is missing with it. */
  hidden: LostContent[];
  /** Text and graphics that are hard to read with it. */
  unreadable: LostContent[];
}
