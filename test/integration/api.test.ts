import { expect, test } from 'vitest';
import { check, resolveTarget, Session, UserError, type CssTrial } from '../../src/index.js';

test('check audits a file on A4 by default and returns a verified patch', async () => {
  const result = await check('samples/invoice.html');
  expect(result.papers.map(({ setup }) => setup.paper)).toEqual(['a4']);
  expect(result.summary).toEqual({ error: 2, warn: 2, info: 0 });
  expect(result.patch?.css).toContain('@media print');
});

test('check explains a missing file', async () => {
  await expect(check('samples/nope.html')).rejects.toThrow(UserError);
});

test('Session.tryCss compares a page with and without CSS', async () => {
  const session = await Session.start();
  const trial: CssTrial = await session.tryCss(resolveTarget('samples/invoice.html'), { papers: ['a4'] }, '.items tr{break-inside:avoid}');
  await session.close();
  expect(trial.cleared.map(({ rule }) => rule)).toEqual(['split-element']);
  expect(trial.pages).toEqual([{ paper: 'a4', before: 3, after: 3 }]);
  expect(trial.introduced).toEqual([]);
});
