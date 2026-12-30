import { expect, test } from 'vitest';
import { isForcedBreak } from '../../src/audit/model.js';

test('avoiding a page break is not forcing one', () => {
  for (const value of ['page', 'left', 'right', 'recto', 'verso', 'always', 'all']) expect([value, isForcedBreak(value)]).toEqual([value, true]);
  for (const value of ['auto', 'avoid', 'avoid-page', 'avoid-column', 'column']) expect([value, isForcedBreak(value)]).toEqual([value, false]);
});
