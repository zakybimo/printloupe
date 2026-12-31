import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { run } from '../../src/cli/main.js';
import type { WorkbenchState } from '../../src/core/api.js';
import type { CheckResult } from '../../src/core/types.js';

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'printloupe cli '));
  await writeFile(join(folder, 'clean.html'), '<!doctype html><title>t</title><p>Fine</p>');
  await writeFile(join(folder, 'warn.html'), '<!doctype html><meta charset="utf-8"><title>t</title><nav>Menu</nav><p>x</p>');
  await writeFile(join(folder, 'error.html'), '<!doctype html><title><b>&</title><main id="a&b" style="min-height:100vh;border:1px solid">&lt;script&gt;</main>');
});

/** Starts a command that serves until aborted, and hands over its URL and output. */
const serve = async (argv: string[], use: (url: string, opened: string[]) => Promise<void>) => {
  const abort = new AbortController();
  const opened: string[] = [];
  const url = Promise.withResolvers<string>();
  let text = '';
  const done = run(argv, {
    cwd: folder,
    color: false,
    signal: abort.signal,
    open: (address) => opened.push(address),
    err: (message) => url.reject(new Error(message)),
    out: (chunk) => {
      text += chunk;
      const match = /http:\/\/127\.0\.0\.1:\d+\//.exec(text);
      if (match) url.resolve(match[0]);
    },
  });
  await use(await url.promise, opened);
  abort.abort();
  return { code: await done, text };
};

const cli = async (...argv: string[]) => {
  let out = '';
  let err = '';
  const code = await run(argv, { cwd: folder, color: false, open: () => {}, out: (text) => (out += text), err: (text) => (err += text) });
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

test.concurrent('--json escapes characters that could reorder or control the terminal', async () => {
  const css = '.art{position:absolute;inset:0;height:1000px;background:#111}.over{position:relative;color:#fff}';
  const text = 'Total \u202e009\u009b2J';
  await writeFile(join(folder, 'bidi.html'), `<!doctype html><meta charset="utf-8"><title>t</title><style>${css}</style><div class="art"></div><p class="over">${text}</p>`);
  const { out } = await cli('check', 'bidi.html', '--json');
  expect(out).not.toMatch(/[\u0080-\u009f\u202a-\u202e\u2066-\u2069]/);
  expect((JSON.parse(out) as CheckResult).patch!.unreadable).toMatchObject([{ selector: '.over', text }]);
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
  // One paper at a time, because the fonts of the computer decide whether it fits on one Letter page.
  for (const paper of ['a4', 'letter']) {
    const self = await cli('check', 'report.html', '--fail-on', 'warn', '--paper', paper);
    expect(self.out).toContain('No print problems found.');
    expect(self.code).toBe(0);
  }
});

test.concurrent('no report format repeats the credentials of the page', async () => {
  const site = createServer((_, response) => response.setHeader('content-type', 'text/html').end('<title>t</title><nav>Menu</nav>')).listen(0, '127.0.0.1');
  await new Promise((done) => site.once('listening', done));
  const { port } = site.address() as AddressInfo;
  const url = `http://robin:hunter2@127.0.0.1:${port}/`;
  const runs = await Promise.all([['--html', 'private.html'], ['--json'], ['--markdown']].map((format) => cli('check', url, ...format)));
  const written = [...runs.flatMap(({ out, err }) => [out, err]), await readFile(join(folder, 'private.html'), 'utf8')].join('');
  expect(written).toContain(`http://127.0.0.1:${port}/`);
  expect(written).not.toMatch(/robin|hunter2/);
  site.close();
  const refused = await cli('check', 'http://robin:hunter2@127.0.0.1:9/');
  expect(refused.err).toContain('Could not load http://127.0.0.1:9/');
  expect(refused.err).not.toContain('hunter2');
});

test.concurrent('a report about a local file does not reveal where it is stored', async () => {
  const { out } = await cli('check', join(folder, 'warn.html'), '--json');
  expect((JSON.parse(out) as CheckResult).target).toBe('warn.html');
  expect(out).not.toContain('printloupe cli');
});

test.concurrent('errors cannot send control codes to the terminal', async () => {
  expect((await cli('check', 'x\u001b[31m.html')).err).not.toContain('\u001b');
});

test.concurrent('usage and runtime failures exit 2 with one plain message', async () => {
  const missing = await cli('check', 'nope.html');
  expect(missing).toMatchObject({ code: 2, out: '' });
  expect(missing.err).toMatch(/^printloupe: No file at .*nope\.html\.\n$/);
  expect((await cli('check', 'clean.html', '--paper', 'a5')).err).toContain('Unknown paper "a5"');
  expect(await cli('check', 'clean.html', '--browser', 'gone.exe')).toMatchObject({ code: 2 });
  expect((await cli('--version')).out).toBe('0.1.0\n');
  expect((await cli('--help')).out).toContain('printloupe check');
  expect((await cli('check', '--help')).out).toContain('1: findings at the --fail-on level');
});

test.concurrent('inspect serves the target with the chosen page options until stopped', async () => {
  const { code, text } = await serve(['clean.html', '--port', '0', '--watch', '--paper', 'a4,letter', '--landscape'], async (url, opened) => {
    const state = (await (await fetch(`${url}api/state`)).json()) as WorkbenchState;
    expect(state).toMatchObject({ watching: true, documents: [{ title: 'clean.html' }], initial: { papers: ['a4', 'letter'], orientation: 'landscape' } });
    expect(opened).toEqual([]);
  });
  expect(code).toBe(0);
  expect(text).toContain('Watching clean.html');
});

test.concurrent('demo serves four samples and opens the browser', async () => {
  await serve(['demo', '--port', '0'], async (url, opened) => {
    const state = (await (await fetch(`${url}api/state`)).json()) as WorkbenchState;
    expect(state.documents.map((d) => d.slug)).toEqual(['invoice', 'resume', 'report', 'receipt']);
    expect(opened).toEqual([url]);
    // The resume only goes wrong next to US Letter.
    expect(state.documents.map((d) => d.papers)).toEqual([['a4'], ['a4', 'letter'], ['a4'], ['thermal']]);
  });
});

test.concurrent('--watch refuses a URL', async () => {
  const { code, err } = await cli('inspect', 'http://localhost:9/', '--watch');
  expect(code).toBe(2);
  expect(err).toContain('--watch follows local files');
});

test.concurrent('an error nobody foresaw is one line, without a stack trace or local folders', async () => {
  await mkdir(join(folder, 'taken'));
  const { code, err } = await cli('check', 'clean.html', '--html', 'taken');
  expect(code).toBe(2);
  expect(err).toMatch(/^printloupe: E[A-Z]+: [^\n]*'taken'\n$/);
  expect(err).not.toContain('printloupe cli ');
});
