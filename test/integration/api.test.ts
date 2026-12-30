import { expect, test } from 'vitest';
import { check, UserError } from '../../src/index.js';

test('check audits a file on A4 by default and returns a verified patch', async () => {
  const result = await check('samples/invoice.html');
  expect(result.papers.map(({ setup }) => setup.paper)).toEqual(['a4']);
  expect(result.summary).toEqual({ error: 2, warn: 2, info: 0 });
  expect(result.patch?.css).toContain('@media print');
});

test('check explains a missing file', async () => {
  await expect(check('samples/nope.html')).rejects.toThrow(UserError);
});
