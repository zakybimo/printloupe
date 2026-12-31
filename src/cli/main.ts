import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, parse, resolve } from 'node:path';
import { errorMessage } from '../core/errors.js';
import { resolveTarget } from '../core/target.js';
import { htmlReport } from '../report/html.js';
import { markdownReport } from '../report/markdown.js';
import { printableJson, printableLines } from '../report/shared.js';
import { terminalReport } from '../report/terminal.js';
import { Session } from '../session.js';
import { VERSION } from '../version.js';
import { parseCli, type CheckCommand } from './args.js';
import { helpText } from './help.js';
import { serve } from './serve.js';

export interface Io {
  cwd: string;
  color: boolean;
  out(text: string): void;
  err(text: string): void;
  open(url: string): void;
  /** Stops a serving command. */
  signal?: AbortSignal;
}

/** Runs one command and resolves with the process exit code. */
export async function run(argv: string[], io: Io): Promise<number> {
  try {
    const command = parseCli(argv);
    switch (command.command) {
      case 'version':
        io.out(`${VERSION}\n`);
        return 0;
      case 'help':
        io.out(helpText(command.topic));
        return 0;
      case 'check':
        return await check(command, io);
      case 'inspect':
      case 'demo':
        await serve(command, io);
        return 0;
      case 'mcp': {
        // Loaded here, because no other command needs the protocol libraries.
        const { serveMcp } = await import('../mcp/serve.js');
        await serveMcp(command, io);
        return 0;
      }
    }
  } catch (error) {
    io.err(`printloupe: ${printableLines(errorMessage(error))}\n`);
    return 2;
  }
}

async function check(command: CheckCommand, io: Io): Promise<number> {
  const target = resolveTarget(command.target, io.cwd);
  const session = await Session.start(command);
  try {
    const { audit, ...result } = await session.check(target, command);

    if (command.pdf) {
      const { dir, name, ext } = parse(resolve(io.cwd, command.pdf));
      for (const { inspection, capture } of audit.renders) {
        const suffix = audit.renders.length > 1 ? `-${inspection.setup.paper}` : '';
        await save(resolve(dir, `${name}${suffix}${ext || '.pdf'}`), capture.pdf.on, io);
      }
    }
    if (command.html) await save(resolve(io.cwd, command.html), await htmlReport(result, audit, session), io);

    if (command.format === 'json') io.out(`${printableJson(result)}\n`);
    else if (command.format === 'markdown') io.out(markdownReport(result));
    else io.out(terminalReport(result, { color: io.color }));

    const { error, warn } = result.summary;
    return error > 0 || (command.failOn === 'warn' && warn > 0) ? 1 : 0;
  } finally {
    await session.close();
  }
}

async function save(path: string, content: string | Uint8Array, io: Io): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
  io.err(`Wrote ${path}\n`);
}
