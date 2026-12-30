import { expect, test } from 'vitest';
import { contrast, isForcedBreak } from '../../src/audit/model.js';

test('avoiding a page break is not forcing one', () => {
  for (const value of ['page', 'left', 'right', 'recto', 'verso', 'always', 'all']) expect([value, isForcedBreak(value)]).toEqual([value, true]);
  for (const value of ['auto', 'avoid', 'avoid-page', 'avoid-column', 'column']) expect([value, isForcedBreak(value)]).toEqual([value, false]);
});

test('contrast follows WCAG, and see-through text takes on its background', () => {
  expect(contrast([0, 0, 0, 1], [255, 255, 255, 1])).toBeCloseTo(21, 5);
  expect(contrast([118, 118, 118, 1], [255, 255, 255, 1])).toBeCloseTo(4.54, 2);
  expect(contrast([255, 60, 0, 1], [255, 255, 255, 1])).toBeCloseTo(3.56, 2);
  expect(contrast([0, 0, 0, 0], [255, 255, 255, 1])).toBe(1);
});
