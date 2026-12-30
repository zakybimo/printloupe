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

export interface Preview extends View {
  css: string;
  /** Everything the patch can include, with follow-ups the patch itself made necessary. */
  fixes: Finding[];
  enabled: string[];
  /** Content that prints without the patch and is missing with it. */
  hidden: LostContent[];
  /** Text and graphics that are hard to read with it. */
  unreadable: LostContent[];
}
