import { expect, test } from 'vitest';
import { labelShifts } from '../../workbench/src/labels.js';

test('labels that would overlap move right until each can be read', () => {
  // The three marks at the top of the last page of the dashboard sample.
  const shifts = labelShifts([{ x: 27, y: 27 }, { x: 45, y: 27 }, { x: 27, y: 27 }], 0.7);
  const lefts = [27, 45, 27].map((x, i) => x * 0.7 + shifts[i]!).sort((a, b) => a - b);
  expect(lefts[1]! - lefts[0]!).toBeGreaterThanOrEqual(19);
  expect(lefts[2]! - lefts[1]!).toBeGreaterThanOrEqual(19);
});

test('labels with room to spare stay on the corner of their mark', () => {
  expect(labelShifts([{ x: 10, y: 10 }, { x: 10, y: 100 }, { x: 200, y: 10 }], 1)).toEqual([0, 0, 0]);
});
