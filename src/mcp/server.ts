import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { plural } from '../audit/model.js';
import { CSS_TOO_LARGE, isTooLarge } from '../core/api.js';
import { errorMessage, UserError } from '../core/errors.js';
import { inkOf } from '../core/ink.js';
import { MARGIN_NAMES, PAPER_NAMES, PAPERS } from '../core/paper.js';
import type { MarginName, PaperName } from '../core/types.js';
import { encodePng } from '../pdf/png.js';
import { printableLines } from '../report/shared.js';
import type { AuditRequest, Session } from '../session.js';
import { VERSION } from '../version.js';
import type { Access } from './access.js';
import { checkText, clip, trialText } from './report.js';

export interface McpOptions {
  access: Access;
  /** Called for every tool call, so the browser starts with the first one. */
  session: () => Promise<Session>;
}

/** Pixels on the longer side of a sheet: small print stays readable, and models scale larger images down. */
const SHEET_SIZE = 1500;

const INSTRUCTIONS = `printloupe prints HTML pages with real Chromium and finds what breaks on paper.
Start with check_print. It returns the problems and a CSS patch that was tested by printing the page again.
Test your own version with try_css before you write it to a stylesheet, and look at the result with view_sheet.
These tools never change files. Every call prints the page as it is now.`;

const paper = z.enum(PAPER_NAMES);
const target = z.string().min(1).describe('An HTML file, relative to the folder the server was started for, or a URL such as http://localhost:3000/invoice');
const css = z.string().describe('Print CSS, added after the stylesheets of the page. Rules only for print belong in @media print. Up to 64 KB, and @import has no effect.');
const layout = {
  landscape: z.boolean().default(false).describe('Turn the sheet sideways'),
  margins: z.enum(MARGIN_NAMES).default('default'),
};
const papers = z.array(paper).min(1).default(['a4']).describe('Papers to print on. thermal is an 80 mm receipt roll');

export function createMcpServer({ access, session }: McpOptions): McpServer {
  const server = new McpServer({ name: 'printloupe', version: VERSION }, { instructions: INSTRUCTIONS });
  const annotations = { readOnlyHint: true };

  server.registerTool(
    'check_print',
    {
      title: 'Check how a page prints',
      description:
        'Prints an HTML page and reports cut table rows, blank pages, content past the paper edge, lost backgrounds and other print problems, each with its selector and measurements. Returns a CSS patch that was tested by printing the page again.',
      inputSchema: z.object({ target, papers, ...layout }),
      annotations,
    },
    (input, { mcpReq }) =>
      answer(async () => {
        const opened = access.target(input.target);
        return [text(checkText(await (await session()).check(opened, auditRequest(input.papers, input, mcpReq.signal))))];
      }),
  );

  server.registerTool(
    'try_css',
    {
      title: 'Test print CSS',
      description:
        'Prints a page with your CSS added and compares it with the page as it is: problems cleared, still there or new, page counts, and content the CSS hides or makes hard to read. Does not change any file.',
      inputSchema: z.object({ target, css, papers, ...layout }),
      annotations,
    },
    (input, { mcpReq }) =>
      answer(async () => {
        const opened = access.target(input.target);
        const checked = checkCss(input.css);
        if (!checked.trim()) throw new UserError('Send some CSS to test, or use check_print to see the page as it is.');
        return [text(trialText(await (await session()).tryCss(opened, auditRequest(input.papers, input, mcpReq.signal), checked)))];
      }),
  );

  server.registerTool(
    'view_sheet',
    {
      title: 'Look at a printed sheet',
      description: 'Returns an image of one printed page, as it comes out of Chromium. Add CSS to see the page with it.',
      inputSchema: z.object({
        target,
        page: z.number().int().min(1).default(1).describe('Page number, counting from 1'),
        paper: paper.default('a4'),
        ...layout,
        backgrounds: z.boolean().default(true).describe('False prints without background graphics, which is what browsers do by default'),
        css: css.optional(),
      }),
      annotations,
    },
    (input, { mcpReq }) =>
      answer(async () => {
        const opened = access.target(input.target);
        const active = await session();
        const audit = await active.audit(opened, auditRequest([input.paper], input, mcpReq.signal), checkCss(input.css ?? ''));
        const { inspection, capture } = audit.renders[0]!;
        const { setup, sheets, notices } = inspection;
        const sheet = sheets[input.page - 1];
        if (!sheet) throw new UserError(`There is no page ${input.page}. This print has ${plural(sheets.length, 'page')}.`);
        const pdf = input.backgrounds ? capture.pdf.on : capture.pdf.off;
        const png = await encodePng(active.engine.rasterize(pdf, input.page, SHEET_SIZE / Math.max(sheet.widthPt, sheet.heightPt)));
        const caption = `Page ${input.page} of ${sheets.length}, ${PAPERS[setup.paper].label} ${setup.orientation}, ${setup.margins} margins, ${inkOf(sheet, input.backgrounds)}% ink.`;
        return [{ type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' }, text([caption, ...notices].join('\n'))];
      }),
  );

  return server;
}

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

const text = (value: string): Content => ({ type: 'text', text: value });

/** Failures go back as a result, so the model can read them and try something else. */
async function answer(work: () => Promise<Content[]>): Promise<{ content: Content[]; isError?: boolean }> {
  try {
    return { content: await work() };
  } catch (error) {
    return { content: [text(printableLines(clip(errorMessage(error))))], isError: true };
  }
}

function auditRequest(names: PaperName[], { landscape, margins }: { landscape: boolean; margins: MarginName }, signal: AbortSignal): AuditRequest {
  return { papers: [...new Set(names)], orientation: landscape ? 'landscape' : 'portrait', margins, signal };
}

function checkCss(value: string): string {
  if (isTooLarge(value)) throw new UserError(CSS_TOO_LARGE);
  return value;
}
