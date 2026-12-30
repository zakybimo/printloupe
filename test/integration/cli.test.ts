import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { run } from '../../src/cli/main.js';
import type { CheckResult } from '../../src/core/types.js';

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'printloupe cli '));
  await writeFile(join(folder, 'clean.html'), '<!doctype html><title>t</title><p>Fine</p>');
  await writeFile(join(folder, 'warn.html'), '<!doctype html><title>t</title><nav>Menu</nav><p>x</p>');
  await writeFile(join(folder, 'error.html'), '<!doctype html><title><b>&</title><main id="a&b" style="min-height:100vh;border:1px solid">&lt;script&gt;</main>');
});

const cli = async (...argv: string[]) => {
  let out = '';
  let err = '';
  const code = await run(argv, { cwd: folder, color: false, out: (text) => (out += text), err: (text) => (err += text) });
  return { code, out, err };
};

test.concurrent('exit 0 for a clean page', async () => {
  const { code, out } = await cli('check', 'clean.html');
  expect(code).toBe(0);
  expect(out).toContain('No print problems found.');
});

test.concurrent('warnings pass by default and fail with --fail-on warn', async () => {
  expect((await cli('check', 'warn.html')).code).toBe(0);
  expect((await cli('check', 'warn.html', '--fail-on', 'warn')).code).toBe(1);
});

test.concurrent('--json prints one parseable document', async () => {
  const { code, out } = await cli('check', 'error.html', '--json', '--paper', 'a4,letter');
  expect(code).toBe(1);
  const result = JSON.parse(out) as CheckResult & { audit?: unknown };
  expect(result.audit).toBeUndefined();
  expect(result.papers.map((p) => [p.setup.paper, p.sheets.length])).toEqual([['a4', 2], ['letter', 2]]);
  expect(result.papers[0]!.findings[0]!.rule).toBe('trailing-blank-page');
  expect(result.patch!.remaining).toEqual([]);
});

test.concurrent('--pdf writes one file per paper', async () => {
  const { err } = await cli('check', 'clean.html', '--paper', 'a4,letter', '--pdf', 'out/clean.pdf');
  for (const name of ['clean-a4.pdf', 'clean-letter.pdf']) {
    expect((await readFile(join(folder, 'out', name))).subarray(0, 5).toString()).toBe('%PDF-');
    expect(err).toContain(name);
  }
});

test.concurrent('--html writes a self-contained, escaped report that prints cleanly itself', async () => {
  const { code } = await cli('check', 'error.html', '--html', 'report.html');
  expect(code).toBe(1);
  const html = await readFile(join(folder, 'report.html'), 'utf8');
  expect(html).toContain('src="data:image/png;base64,');
  expect(html).not.toMatch(/(?:src|href)="https?:/);
  expect(html).toContain('#a\\&amp;b');
  const self = await cli('check', 'report.html', '--fail-on', 'warn', '--paper', 'a4,letter');
  expect(self.out).toContain('No print problems found.');
  expect(self.code).toBe(0);
});

test.concurrent('usage and runtime failures exit 2 with one plain message', async () => {
  const missing = await cli('check', 'nope.html');
  expect(missing).toMatchObject({ code: 2, out: '' });
  expect(missing.err).toMatch(/^printloupe: No file at .*nope\.html\.\n$/);
  expect((await cli('check', 'clean.html', '--paper', 'a5')).err).toContain('Unknown paper "a5"');
  expect(await cli('check', 'clean.html', '--browser', 'gone.exe')).toMatchObject({ code: 2 });
  expect((await cli('--version')).out).toBe('0.1.0\n');
  expect((await cli('--help')).out).toContain('printloupe check');
});
