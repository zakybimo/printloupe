import { expect, test } from 'vitest';
import { pairSheets, steppedSplit } from '../../workbench/src/split.js';

const sheet = (page: number) => ({ page, widthPt: 1, heightPt: 1, printable: { x: 0, y: 0, width: 1, height: 1 }, inkPercent: 0, inkPercentNoBg: 0 });
const pages = (before: number, after: number) =>
  pairSheets(Array.from({ length: before }, (_, i) => sheet(i + 1)), Array.from({ length: after }, (_, i) => sheet(i + 1))).map((pair) => [pair.page, pair.before?.page, pair.after?.page]);

test('sheets are paired by number, and one side stays empty where the patch adds or removes a page', () => {
  expect(pages(3, 2)).toEqual([[1, 1, 1], [2, 2, 2], [3, 3, undefined]]);
  expect(pages(1, 2)).toEqual([[1, 1, 1], [2, undefined, 2]]);
});

test('arrow keys move the divider by 1, or by 10 with Shift, and stop at the edges', () => {
  expect(steppedSplit(50, 'ArrowRight', false)).toBe(51);
  expect(steppedSplit(50, 'ArrowLeft', true)).toBe(40);
  expect(steppedSplit(3, 'ArrowLeft', true)).toBe(0);
  expect(steppedSplit(97, 'ArrowRight', true)).toBe(100);
  expect(steppedSplit(33.4, 'ArrowRight', false)).toBe(34);
});

test('Home and End open one side completely, and other keys do nothing', () => {
  expect(steppedSplit(50, 'Home', false)).toBe(0);
  expect(steppedSplit(50, 'End', false)).toBe(100);
  expect(steppedSplit(50, 'j', false)).toBeNull();
});
