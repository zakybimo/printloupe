#!/usr/bin/env node
import { run } from './cli/main.js';
import { openInBrowser } from './cli/open.js';

const abort = new AbortController();
process.once('SIGINT', () => abort.abort());
process.once('SIGTERM', () => abort.abort());

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  color: process.stdout.isTTY && !process.env.NO_COLOR,
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  open: openInBrowser,
  signal: abort.signal,
});
