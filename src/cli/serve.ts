import { UserError } from '../core/errors.js';
import { resolveTarget } from '../core/target.js';
import { SAMPLES } from '../samples.js';
import { startWorkbench } from '../server/server.js';
import type { WorkbenchDocument } from '../server/views.js';
import { Session } from '../session.js';
import type { DemoCommand, InspectCommand } from './args.js';
import type { Io } from './main.js';

/** Runs the workbench until the signal aborts. */
export async function serve(command: InspectCommand | DemoCommand, io: Io): Promise<void> {
  const documents = command.command === 'demo' ? SAMPLES : [inspected(command, io.cwd)];
  const watch = command.command === 'inspect' && command.watch;
  const session = await Session.start(command.browser);
  try {
    const bench = await startWorkbench({
      session,
      documents,
      initial:
        command.command === 'inspect'
          ? { papers: command.papers, orientation: command.orientation, margins: command.margins }
          : { papers: ['a4'], orientation: 'portrait', margins: 'default' },
      port: command.port,
      watch,
    });
    io.out(`Workbench: ${bench.url}\nRendering with ${session.browserName}\n`);
    if (watch) io.out(`Watching ${documents[0]!.title} and the local files it loads\n`);
    io.out('Press Ctrl+C to stop.\n');
    if (command.open) io.open(bench.url);
    await stopped(io.signal);
    await bench.close();
  } finally {
    await session.close();
  }
}

function inspected({ target: input, watch }: InspectCommand, cwd: string): WorkbenchDocument {
  const target = resolveTarget(input, cwd);
  if (watch && !target.file) {
    throw new UserError('--watch follows local files. For a URL, use the "Render again" button in the workbench.');
  }
  const slug = (target.file ? target.label.replace(/\.\w+$/, '') : new URL(target.url).hostname).replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '');
  return { slug: slug || 'page', title: target.label, summary: '', target };
}

function stopped(signal: AbortSignal | undefined): Promise<void> {
  return new Promise((done) => {
    if (signal?.aborted) return done();
    signal?.addEventListener('abort', () => done(), { once: true });
  });
}
