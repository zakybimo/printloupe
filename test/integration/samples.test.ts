import { afterAll, beforeAll, expect, test } from 'vitest';
import { SAMPLES } from '../../src/samples.js';
import { Session } from '../../src/session.js';

let session: Session;
beforeAll(async () => {
  session = await Session.start();
});
afterAll(() => session.close());

const check = async (slug: string) => {
  const sample = SAMPLES.find((s) => s.slug === slug)!;
  const result = await session.check(sample.target, { papers: ['a4', 'letter'] });
  const [a4, letter] = result.papers;
  return { result, a4: a4!, letter: letter!, rules: [...new Set(a4!.findings.map((f) => f.rule))].sort() };
};

test('the invoice shows a ghost page, a cut row and vanishing badges, and the patch clears them', async () => {
  const { result, a4, rules } = await check('invoice');
  expect(rules).toEqual(['background-loss', 'split-element', 'trailing-blank-page']);
  expect(a4.sheets).toHaveLength(3);
  expect(a4.findings.filter((f) => f.rule === 'background-loss').map((f) => f.selector)).toEqual(['.status', '.items th']);
  expect(result.patch!.pages[0]).toEqual({ paper: 'a4', before: 3, after: 2 });
  expect(result.patch!.remaining).toEqual([]);
});

test('the resume is clean on A4 and spills on Letter', async () => {
  const { result, a4, letter, rules } = await check('resume');
  expect(rules).toEqual([]);
  expect([a4.sheets.length, letter.sheets.length]).toEqual([1, 2]);
  expect(result.crossPaper.map((f) => f.severity)).toEqual(['warn']);
  expect(result.patch!.remaining).toEqual([]);
});

test('the report shows the ink bomb, the leaked navbar and the headerless table', async () => {
  const { result, rules } = await check('report');
  expect(rules).toEqual(['background-loss', 'dark-ink-bomb', 'fixed-chrome-leak', 'horizontal-overflow', 'missing-thead-repeat', 'orphan-heading']);
  expect(result.patch!.remaining.filter((id) => !id.startsWith('missing-thead-repeat'))).toEqual([]);
});

test('the receipt loses its prices, shrinks, and is cut at the total, and the patch clears all of it', async () => {
  const sample = SAMPLES.find((s) => s.slug === 'receipt')!;
  expect([sample.title, sample.papers]).toEqual(['Receipt', ['thermal']]);
  const { papers, patch } = await session.check(sample.target, { papers: sample.papers });
  expect(papers[0]!.scale).toBeLessThan(1);
  expect(papers[0]!.findings.map(({ severity, rule, selector }) => `${severity} ${rule} ${selector}`)).toEqual([
    'error horizontal-overflow .basket',
    'error split-element .summary',
    'warn horizontal-overflow .barcode',
    'warn background-loss .banner',
  ]);
  expect(patch).toMatchObject({ followUps: [], remaining: [], introduced: [], hidden: [], unreadable: [] });
});
