export type PaperName = 'a4' | 'letter' | 'legal' | 'thermal';
export type Orientation = 'portrait' | 'landscape';
export type MarginName = 'none' | 'narrow' | 'default' | 'wide';
export type Severity = 'error' | 'warn' | 'info';

export type RuleId =
  | 'trailing-blank-page'
  | 'horizontal-overflow'
  | 'split-element'
  | 'orphan-heading'
  | 'missing-thead-repeat'
  | 'background-loss'
  | 'fixed-chrome-leak'
  | 'paper-size-parity'
  | 'dark-ink-bomb';

export interface SetupRequest {
  paper: PaperName;
  orientation?: Orientation;
  margins?: MarginName;
}

export interface PageSetup {
  paper: PaperName;
  orientation: Orientation;
  margins: MarginName;
  widthMm: number;
  heightMm: number;
  marginMm: number;
}

/** PDF points (1/72 inch), measured from the top left corner of the sheet. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of an element painted on one sheet. Pages count from 1. */
export interface Fragment extends Box {
  page: number;
}

export interface CssRule {
  selector: string;
  declarations: Record<string, string>;
}

export interface Finding {
  /** Rule and selector, stable between runs so a patched run can be compared with the original. */
  id: string;
  rule: RuleId;
  severity: Severity;
  selector: string;
  message: string;
  evidence: string;
  /** How many elements share this selector and problem. */
  count: number;
  locations: Fragment[];
  /** CSS for the patch, or null when only the markup can solve it. */
  fix: CssRule[] | null;
  advice: string;
}

export interface SheetInfo {
  page: number;
  widthPt: number;
  heightPt: number;
  /** Area inside the margins, as Chromium applied them. */
  printable: Box;
  /** Mean darkness of the printed sheet from 0 (white) to 100 (black), with background graphics on. */
  inkPercent: number;
  /** The same with background graphics off. */
  inkPercentNoBg: number;
}

export interface Inspection {
  setup: PageSetup;
  sheets: SheetInfo[];
  /** 1 unless Chromium shrank the document to fit. */
  scale: number;
  findings: Finding[];
  notices: string[];
}

/** Something a reader could see before the patch and cannot see, or cannot read, after it. */
export interface LostContent {
  paper: PaperName;
  selector: string;
  text: string;
}

/** How the page prints with some CSS, compared with the page as it is. */
export interface PrintChanges {
  /** Problems that only exist with the CSS. */
  introduced: Finding[];
  /** Content that printed without the CSS and is missing with it. */
  hidden: LostContent[];
  /** Text and graphics that the CSS leaves in a colour too close to their background. */
  unreadable: LostContent[];
  pages: { paper: PaperName; before: number; after: number }[];
}

export interface PatchResult extends PrintChanges {
  css: string;
  /** Problems the first version of the patch caused by moving content, already handled in `css`. */
  followUps: Finding[];
  /** Finding ids still reported after rendering with the patch. */
  remaining: string[];
}

export interface AuditSummary {
  target: string;
  browser: string;
  papers: Inspection[];
  /** Findings that compare papers and so belong to none of them. */
  crossPaper: Finding[];
  summary: Record<Severity, number>;
}

export interface CheckResult extends AuditSummary {
  tool: 'printloupe';
  version: string;
  patch: PatchResult | null;
}

/** The page printed with CSS from outside, and how that differs from the page as it is. */
export interface CssTrial extends AuditSummary, PrintChanges {
  /** Problems the CSS solves. */
  cleared: Finding[];
}
