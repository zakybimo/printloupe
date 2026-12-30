import { readFileSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { CheckResult } from '../src/core/types.js';
import { runCli, startCli } from './cli-process.js';

test('check fails on the invoice and names each problem', async () => {
  const { code, out } = await runCli(['check', 'samples/invoice.html']);
  expect(code).toBe(1);
  for (const text of ['trailing-blank-page', 'split-element', 'background-loss', 'The generated patch clears all of them (A4: 3 to 2 pages).']) {
    expect(out).toContain(text);
  }
});

test('check passes the resume on A4 and fails it once Letter is included', async () => {
  const [a4, both] = await Promise.all([
    runCli(['check', 'samples/resume.html', '--fail-on', 'warn']),
    runCli(['check', 'samples/resume.html', '--paper', 'a4,letter', '--json']),
  ]);
  expect(a4.code).toBe(0);
  expect(both.code).toBe(1);
  expect((JSON.parse(both.out) as CheckResult).crossPaper[0]!.rule).toBe('paper-size-parity');
});

test('check writes a report that opens in a browser', async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'printloupe-e2e-'));
  const report = join(folder, 'report.html');
  await runCli(['check', 'samples/report.html', '--html', report, '--pdf', join(folder, 'report.pdf')]);
  await page.setContent(await readFile(report, 'utf8'));
  await expect(page.getByRole('img', { name: 'Page 1 as printed' })).toBeVisible();
  await expect(page.locator('.mark').first()).toBeVisible();
  expect((await readFile(join(folder, 'report.pdf'))).subarray(0, 5).toString()).toBe('%PDF-');
});

test('a missing file exits 2 without a stack trace', async () => {
  const { code, out, err } = await runCli(['check', 'missing.html']);
  expect([code, out]).toEqual([2, '']);
  expect(err).toMatch(/^printloupe: No file at .+missing\.html\.\n$/);
});

test('demo starts, serves the samples and stops', async ({ request }) => {
  const demo = await startCli(['demo', '--no-open']);
  const state = (await (await request.get(`${demo.url}api/state`)).json()) as { documents: unknown[] };
  expect(state.documents).toHaveLength(3);
  await demo.stop();
});

test('the published types stand on their own', () => {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/(?:from |import\()'([^']+)'/g)) {
      if (name!.startsWith('.')) visit(join(dirname(file), name!.replace(/\.js$/, '.d.ts')));
      else packages.add(name!);
    }
  };
  visit(join('dist', 'index.d.ts'));
  expect(seen.size).toBeGreaterThan(3);
  expect([...packages]).toEqual([]);
});

test('the HTML report is accessible, fits a phone and prints cleanly itself', async ({ page }) => {
  const report = join(await mkdtemp(join(tmpdir(), 'printloupe-report-')), 'report.html');
  await runCli(['check', 'samples/report.html', '--paper', 'a4,letter', '--html', report]);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(pathToFileURL(report).href);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const own = await runCli(['check', report, '--fail-on', 'warn']);
  expect(own.out).toContain('No print problems found.');
  expect(own.code).toBe(0);
});
