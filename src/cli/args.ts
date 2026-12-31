import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { UserError } from '../core/errors.js';
import { parseMargins, parsePapers } from '../core/paper.js';
import type { MarginName, Orientation, PaperName } from '../core/types.js';

interface PageOptions {
  papers: PaperName[];
  orientation: Orientation;
  margins: MarginName;
}

interface BrowserOptions {
  browser: string | undefined;
  /** Undefined leaves the choice to PRINTLOUPE_NO_SANDBOX. */
  sandbox: false | undefined;
}

export interface InspectCommand extends PageOptions, BrowserOptions {
  command: 'inspect';
  target: string;
  watch: boolean;
  open: boolean;
  port: number | null;
}

export interface CheckCommand extends PageOptions, BrowserOptions {
  command: 'check';
  target: string;
  failOn: 'error' | 'warn';
  format: 'text' | 'json' | 'markdown';
  html: string | null;
  pdf: string | null;
}

export interface DemoCommand extends BrowserOptions {
  command: 'demo';
  open: boolean;
  port: number | null;
}

export interface McpCommand extends BrowserOptions {
  command: 'mcp';
  root: string;
  remote: boolean;
}

type Topic = 'inspect' | 'check' | 'demo' | 'mcp';
export type Command = InspectCommand | CheckCommand | DemoCommand | McpCommand | { command: 'help'; topic: Topic | null } | { command: 'version' };

const COMMON = { help: { type: 'boolean', short: 'h' }, browser: { type: 'string' }, 'no-sandbox': { type: 'boolean' } } satisfies ParseArgsOptionsConfig;
const PAGE = { paper: { type: 'string' }, landscape: { type: 'boolean' }, margins: { type: 'string' } } satisfies ParseArgsOptionsConfig;

export function parseCli(argv: string[]): Command {
  const [first] = argv;
  if (first === '-v' || first === '--version') return { command: 'version' };
  if (first === undefined || first === '-h' || first === '--help' || first === 'help') return { command: 'help', topic: null };
  if (first === 'check') return parseCheck(argv.slice(1));
  if (first === 'demo') return parseDemo(argv.slice(1));
  if (first === 'mcp') return parseMcp(argv.slice(1));
  return parseInspect(first === 'inspect' ? argv.slice(1) : argv);
}

function parseInspect(args: string[]): Command {
  const { values, positionals } = parse(args, {
    ...COMMON,
    ...PAGE,
    watch: { type: 'boolean', short: 'w' },
    open: { type: 'boolean', short: 'o' },
    port: { type: 'string', short: 'p' },
  });
  if (values.help) return { command: 'help', topic: 'inspect' };
  return {
    command: 'inspect',
    target: onlyTarget('inspect', positionals),
    ...pageOptions(values),
    ...browserOptions(values),
    watch: values.watch ?? false,
    open: values.open ?? false,
    port: parsePort(values.port),
  };
}

function parseCheck(args: string[]): Command {
  const { values, positionals } = parse(args, {
    ...COMMON,
    ...PAGE,
    'fail-on': { type: 'string' },
    json: { type: 'boolean' },
    markdown: { type: 'boolean' },
    html: { type: 'string' },
    pdf: { type: 'string' },
  });
  if (values.help) return { command: 'help', topic: 'check' };
  if (values.json && values.markdown) throw new UserError('Pick one of --json and --markdown.');
  const failOn = values['fail-on'] ?? 'error';
  if (failOn !== 'error' && failOn !== 'warn') throw new UserError(`Unknown level "${failOn}". Use --fail-on error or --fail-on warn.`);
  return {
    command: 'check',
    target: onlyTarget('check', positionals),
    ...pageOptions(values),
    ...browserOptions(values),
    failOn,
    format: values.json ? 'json' : values.markdown ? 'markdown' : 'text',
    html: values.html ?? null,
    pdf: values.pdf ?? null,
  };
}

function parseDemo(args: string[]): Command {
  const { values, positionals } = parse(args, { ...COMMON, 'no-open': { type: 'boolean' }, port: { type: 'string', short: 'p' } });
  if (values.help) return { command: 'help', topic: 'demo' };
  if (positionals.length > 0) throw new UserError('demo takes no target. Use "printloupe inspect" for your own page.');
  return { command: 'demo', open: !values['no-open'], port: parsePort(values.port), ...browserOptions(values) };
}

function parseMcp(args: string[]): Command {
  const { values, positionals } = parse(args, { ...COMMON, root: { type: 'string' }, 'allow-remote': { type: 'boolean' } });
  if (values.help) return { command: 'help', topic: 'mcp' };
  if (positionals.length > 0) throw new UserError('mcp takes no target. The client names a page in each call, and --root sets the folder it can read.');
  return { command: 'mcp', root: values.root ?? '.', remote: values['allow-remote'] ?? false, ...browserOptions(values) };
}

function parse<T extends ParseArgsOptionsConfig>(args: string[], options: T) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UserError(`${(error as Error).message.split('. To specify')[0]!.replace(/\.$/, '')}. Run printloupe --help to see every option.`);
  }
}

function browserOptions(values: { browser?: string; 'no-sandbox'?: boolean }): BrowserOptions {
  return { browser: values.browser, sandbox: values['no-sandbox'] ? false : undefined };
}

function pageOptions(values: { paper?: string; landscape?: boolean; margins?: string }): PageOptions {
  return {
    papers: parsePapers(values.paper ?? 'a4'),
    orientation: values.landscape ? 'landscape' : 'portrait',
    margins: parseMargins(values.margins ?? 'default'),
  };
}

function onlyTarget(command: string, positionals: string[]): string {
  if (positionals.length > 1) throw new UserError(`${command} reads one target at a time, got ${positionals.join(', ')}.`);
  const [target] = positionals;
  if (!target) throw new UserError(`${command} needs a URL or an HTML file, for example: printloupe ${command} invoice.html`);
  return target;
}

function parsePort(value: string | undefined): number | null {
  if (value === undefined) return null;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65535) throw new UserError('--port needs a number from 0 to 65535.');
  return port;
}
