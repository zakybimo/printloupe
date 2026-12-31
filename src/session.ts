import { chromium, type Browser } from 'playwright-core';
import { audit } from './audit/index.js';
import { SEVERITIES } from './audit/model.js';
import { paperSizeParity } from './audit/paper-size-parity.js';
import { capture, DEADLINE } from './browser/capture.js';
import type { Capture } from './browser/captured.js';
import { defaultSearch, findBrowser } from './browser/detect.js';
import { UserError } from './core/errors.js';
import { resolveSetup } from './core/paper.js';
import type { Target } from './core/target.js';
import type { AuditSummary, CheckResult, CssTrial, Finding, Inspection, MarginName, Orientation, PaperName, PrintChanges } from './core/types.js';
import { buildPatch } from './patch.js';
import { PdfEngine } from './pdf/pdfium.js';
import { losses, type Losses } from './verify.js';
import { VERSION } from './version.js';

export interface SessionOptions {
  /** Path of the browser to use instead of searching for one. */
  browser?: string | undefined;
  /** False runs Chromium without its sandbox. The default is true, unless PRINTLOUPE_NO_SANDBOX is 1. */
  sandbox?: boolean | undefined;
}

export interface AuditRequest {
  papers: PaperName[];
  orientation?: Orientation;
  margins?: MarginName;
  /** Stops the audit when nobody waits for it any more. */
  signal?: AbortSignal;
}

export interface Render {
  inspection: Inspection;
  capture: Capture;
}

export interface Audit {
  renders: Render[];
  crossPaper: Finding[];
}

export interface Solution {
  css: string;
  followUps: Finding[];
  after: Audit;
}

/** Moving content can push a heading or row onto a page break, so a patch gets a few passes to settle. */
const PATCH_PASSES = 3;

/** One headless browser and PDF engine, reused for every render. */
export class Session {
  private constructor(
    private readonly browser: Browser,
    readonly engine: PdfEngine,
    readonly browserName: string,
  ) {}

  static async start({ browser: path, sandbox = process.env.PRINTLOUPE_NO_SANDBOX !== '1' }: SessionOptions = {}): Promise<Session> {
    const choice = findBrowser(defaultSearch(path));
    const engine = await PdfEngine.create();
    try {
      const browser = await chromium.launch({ executablePath: choice.path, chromiumSandbox: sandbox });
      return new Session(browser, engine, `${choice.name} (${browser.version()})`);
    } catch (error) {
      const hint = sandbox && /sandbox/i.test(String(error)) ? '\nContainers often cannot run the Chromium sandbox. If you trust the page, pass --no-sandbox.' : '';
      throw new UserError(`${choice.name} at ${choice.path} did not start.\n${String(error).split('\n').slice(0, 4).join('\n')}${hint}`);
    }
  }

  /** False once the browser was closed or crashed. */
  get connected(): boolean {
    return this.browser.isConnected();
  }

  async audit(target: Target, request: AuditRequest, patchCss = ''): Promise<Audit> {
    const { papers, orientation = 'portrait', margins = 'default', signal } = request;
    const { browser, engine } = this;
    const renders = await Promise.all(
      papers.map(async (paper): Promise<Render> => {
        const result = await capture({ browser, engine, target, setup: resolveSetup({ paper, orientation, margins }), patchCss, signal });
        const { setup, sheets, scale, notices } = result;
        return { capture: result, inspection: { setup, sheets, scale, notices, findings: audit(result) } };
      }),
    );
    const crossPaper = paperSizeParity(renders.map((render) => render.capture));
    for (const { capture: result } of renders) result.releasePixels();
    return { renders, crossPaper };
  }

  /** Audits the page, then renders it again with the generated patch to see what the patch really fixes. */
  async check(target: Target, request: AuditRequest): Promise<CheckResult & { audit: Audit }> {
    const before = await this.audit(target, request);
    const findings = allFindings(before);
    const solution = await this.solve(target, request, findings);
    let patch: CheckResult['patch'] = null;
    if (solution) {
      const { css, followUps, after } = solution;
      patch = {
        css,
        followUps,
        remaining: [...new Set(allFindings(after).map(({ id }) => id))],
        ...changesBetween(before, after),
      };
    }
    return {
      tool: 'printloupe',
      version: VERSION,
      ...this.summary(target, before),
      patch,
      audit: before,
    };
  }

  /** Prints the page as it is and with the given CSS, and compares the two. */
  async tryCss(target: Target, request: AuditRequest, css: string): Promise<CssTrial> {
    const [before, after] = await Promise.all([this.audit(target, request), this.audit(target, request, css)]);
    const remaining = new Set(allFindings(after).map(({ id }) => id));
    return {
      ...this.summary(target, after),
      cleared: allFindings(before).filter(({ id }) => !remaining.has(id)),
      ...changesBetween(before, after),
    };
  }

  private summary(target: Target, audit: Audit): AuditSummary {
    return {
      target: target.shown,
      browser: this.browserName,
      papers: audit.renders.map(({ inspection }) => inspection),
      crossPaper: audit.crossPaper,
      summary: summarize(allFindings(audit)),
    };
  }

  /** Builds a patch, renders it, and extends it with fixes for anything the render newly breaks. */
  async solve(target: Target, request: AuditRequest, findings: Finding[]): Promise<Solution | null> {
    const followUps: Finding[] = [];
    let css = buildPatch(findings);
    if (!css) return null;
    let after = await this.audit(target, request, css);
    for (let pass = 1; pass < PATCH_PASSES; pass++) {
      const known = new Set([...findings, ...followUps].map(({ id }) => id));
      const fresh = allFindings(after).filter(({ id, fix }) => fix && !known.has(id));
      if (fresh.length === 0) break;
      followUps.push(...fresh);
      css = buildPatch([...findings, ...followUps]);
      after = await this.audit(target, request, css);
    }
    return { css, followUps, after };
  }

  close(): Promise<void> {
    return this.browser.close();
  }
}

export function allFindings({ renders, crossPaper }: Audit): Finding[] {
  return [...renders.flatMap(({ inspection }) => inspection.findings), ...crossPaper];
}

/** What the second audit no longer shows, or no longer shows readably, on any paper. */
export function lossesBetween(before: Audit, after: Audit, deadline = DEADLINE): Losses {
  const end = performance.now() + deadline;
  const inTime = () => {
    if (performance.now() >= end) throw new UserError(`The patch was not checked after ${deadline / 1000} seconds. The page may nest too many elements.`);
  };
  const all = before.renders.map(({ capture: original }, i) => losses(original, after.renders[i]!.capture, inTime));
  return { hidden: all.flatMap(({ hidden }) => hidden), unreadable: all.flatMap(({ unreadable }) => unreadable) };
}

function changesBetween(before: Audit, after: Audit): PrintChanges {
  return {
    introduced: introducedBy(allFindings(before), after),
    ...lossesBetween(before, after),
    pages: before.renders.map(({ inspection }, i) => ({
      paper: inspection.setup.paper,
      before: inspection.sheets.length,
      after: after.renders[i]!.inspection.sheets.length,
    })),
  };
}

function introducedBy(findings: Finding[], after: Audit): Finding[] {
  const known = new Set(findings.map(({ id }) => id));
  return allFindings(after).filter(({ id }) => !known.has(id) && known.add(id));
}

function summarize(findings: Finding[]): CheckResult['summary'] {
  const count = (severity: Finding['severity']) => findings.filter((finding) => finding.severity === severity).length;
  const [error, warn, info] = SEVERITIES.map(count) as [number, number, number];
  return { error, warn, info };
}
