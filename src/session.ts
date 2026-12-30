import { chromium, type Browser } from 'playwright-core';
import { audit } from './audit/index.js';
import { SEVERITIES } from './audit/model.js';
import { paperSizeParity } from './audit/paper-size-parity.js';
import { capture, type Capture } from './browser/capture.js';
import { defaultSearch, findBrowser } from './browser/detect.js';
import { UserError } from './core/errors.js';
import { resolveSetup } from './core/paper.js';
import type { Target } from './core/target.js';
import type { CheckResult, Finding, Inspection, MarginName, Orientation, PaperName } from './core/types.js';
import { buildPatch } from './patch.js';
import { PdfEngine } from './pdf/pdfium.js';
import { VERSION } from './version.js';

export interface AuditRequest {
  papers: PaperName[];
  orientation?: Orientation;
  margins?: MarginName;
}

export interface Render {
  inspection: Inspection;
  capture: Capture;
}

export interface Audit {
  renders: Render[];
  crossPaper: Finding[];
}

/** One headless browser and PDF engine, reused for every render. */
export class Session {
  private constructor(
    private readonly browser: Browser,
    readonly engine: PdfEngine,
    readonly browserName: string,
  ) {}

  static async start(browserPath?: string): Promise<Session> {
    const choice = findBrowser(defaultSearch(browserPath));
    const engine = await PdfEngine.create();
    try {
      const browser = await chromium.launch({ executablePath: choice.path });
      return new Session(browser, engine, `${choice.name} (${browser.version()})`);
    } catch (error) {
      throw new UserError(`${choice.name} at ${choice.path} did not start.\n${String(error).split('\n').slice(0, 4).join('\n')}`);
    }
  }

  async audit(target: Target, request: AuditRequest, patchCss = ''): Promise<Audit> {
    const { papers, ...options } = request;
    const { browser, engine } = this;
    const renders = await Promise.all(
      papers.map(async (paper): Promise<Render> => {
        const result = await capture({ browser, engine, target, setup: resolveSetup({ paper, ...options }), patchCss });
        const { setup, sheets, scale, notices } = result;
        return { capture: result, inspection: { setup, sheets, scale, notices, findings: audit(result) } };
      }),
    );
    return { renders, crossPaper: paperSizeParity(renders.map((render) => render.capture)) };
  }

  /** Audits the page, then renders it again with the generated patch to see what the patch really fixes. */
  async check(target: Target, request: AuditRequest): Promise<CheckResult & { audit: Audit }> {
    const before = await this.audit(target, request);
    const findings = allFindings(before);
    const css = buildPatch(findings);
    let patch: CheckResult['patch'] = null;
    if (css) {
      const after = await this.audit(target, request, css);
      patch = {
        css,
        remaining: [...new Set(allFindings(after).map(({ id }) => id))],
        pages: before.renders.map(({ inspection }, i) => ({
          paper: inspection.setup.paper,
          before: inspection.sheets.length,
          after: after.renders[i]!.inspection.sheets.length,
        })),
      };
    }
    return {
      tool: 'printloupe',
      version: VERSION,
      target: target.url,
      browser: this.browserName,
      papers: before.renders.map(({ inspection }) => inspection),
      crossPaper: before.crossPaper,
      summary: summarize(findings),
      patch,
      audit: before,
    };
  }

  close(): Promise<void> {
    return this.browser.close();
  }
}

export function allFindings({ renders, crossPaper }: Audit): Finding[] {
  return [...renders.flatMap(({ inspection }) => inspection.findings), ...crossPaper];
}

function summarize(findings: Finding[]): CheckResult['summary'] {
  const count = (severity: Finding['severity']) => findings.filter((finding) => finding.severity === severity).length;
  const [error, warn, info] = SEVERITIES.map(count) as [number, number, number];
  return { error, warn, info };
}
