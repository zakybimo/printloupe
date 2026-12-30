import { expect, test } from 'vitest';
import type { Box } from '../../src/core/types.js';
import { fades } from '../../src/pdf/fade.js';
import type { Raster } from '../../src/pdf/raster.js';

type Paint = [x: number, y: number, w: number, h: number, rgb: number];
const [DARK, WHITE, INK, CYAN] = [0x0f172a, 0xffffff, 0x111111, 0x38bdf8];
const sheet: Box = { x: 0, y: 0, width: 60, height: 40 };

function print(background: number, ...paints: Paint[]): Raster {
  const data = new Uint8Array(60 * 40 * 4);
  for (const [x, y, w, h, rgb] of [[0, 0, 60, 40, background] as Paint, ...paints]) {
    for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], (row * 60 + col) * 4);
  }
  return { width: 60, height: 40, data };
}
const lost = (before: Raster, after: Raster, traits = {}) => fades(before, sheet, after, sheet, { legible: 2.5, sameShape: true, labels: [], printable: sheet, ...traits });
const line = (rgb: number): Paint => [5, 10, 30, 2, rgb];

test('a light line is lost on white, and one that turned dark is not', () => {
  expect(lost(print(DARK, line(WHITE)), print(WHITE, line(WHITE)))).toBe(true);
  expect(lost(print(DARK, line(WHITE)), print(WHITE, line(INK)))).toBe(false);
  expect(lost(print(DARK, line(WHITE)), print(DARK, line(WHITE)))).toBe(false);
});

test('a line has to be legible, a wide shape only visible', () => {
  expect(lost(print(DARK, line(CYAN)), print(WHITE, line(CYAN)))).toBe(true);
  expect(lost(print(DARK, line(CYAN)), print(WHITE, line(CYAN)), { legible: 1.6 })).toBe(false);
  expect(lost(print(DARK, [5, 5, 20, 20, CYAN]), print(WHITE, [5, 5, 20, 20, CYAN]))).toBe(false);
  expect(lost(print(DARK, [5, 5, 20, 20, WHITE]), print(WHITE, [5, 5, 20, 20, WHITE]))).toBe(true);
});

test('labels and the margin of the sheet are left out', () => {
  expect(lost(print(DARK, line(WHITE)), print(WHITE), { labels: [{ x: 5, y: 10, width: 30, height: 2 }] })).toBe(false);
  expect(lost(print(DARK, [50, 0, 10, 40, WHITE]), print(WHITE), { printable: { ...sheet, width: 50 } })).toBe(false);
});

test('a drawing that did not shrink with its box is judged by its old colours', () => {
  expect(lost(print(DARK, line(WHITE)), print(WHITE, [40, 30, 10, 2, WHITE]), { sameShape: false })).toBe(true);
  expect(lost(print(DARK, line(0x15803d)), print(WHITE), { sameShape: false })).toBe(false);
});
