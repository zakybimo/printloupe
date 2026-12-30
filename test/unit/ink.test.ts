import { expect, test } from 'vitest';
import { averageInk } from '../../src/core/ink.js';

const sheet = (page: number, inkPercent: number, inkPercentNoBg: number) => ({ page, widthPt: 1, heightPt: 1, printable: { x: 0, y: 0, width: 1, height: 1 }, inkPercent, inkPercentNoBg });

test('average ink follows the background graphics', () => {
  const sheets = [sheet(1, 40, 10), sheet(2, 21, 5)];
  expect(averageInk(sheets, true)).toBe(31);
  expect(averageInk(sheets, false)).toBe(8);
});

test('no sheets need no ink', () => {
  expect(averageInk([], true)).toBe(0);
});
