import { expect, test } from 'vitest';
import { backdrop, changedRatio, contentExtent, darkRatio, inkPercent, type Raster } from '../../src/pdf/raster.js';

type Paint = [x: number, y: number, w: number, h: number, rgb: number];

function canvas(width: number, height: number, ...paints: Paint[]): Raster {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (const [x, y, w, h, rgb] of paints) {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) {
        data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], (row * width + col) * 4);
      }
    }
  }
  return { width, height, data };
}

test('a white page has no content', () => {
  expect(contentExtent(canvas(50, 50))).toBeNull();
});

test('a full page background colour is not content', () => {
  expect(contentExtent(canvas(50, 50, [0, 0, 50, 50, 0x101828]))).toBeNull();
});

test('content extent spans the first to last inked row', () => {
  expect(contentExtent(canvas(50, 50, [5, 10, 10, 2, 0], [5, 30, 10, 5, 0]))).toEqual({ top: 10, bottom: 35 });
});

test('ignored boxes do not count as content', () => {
  const page = canvas(50, 50, [0, 0, 50, 8, 0x333333]);
  expect(contentExtent(page, [{ x: 0, y: 0, width: 50, height: 8 }])).toBeNull();
});

test('dark ratio counts dark pixels only', () => {
  expect(darkRatio(canvas(10, 10, [0, 0, 10, 5, 0x0b1020], [0, 5, 10, 2, 0x2f7ae5]))).toBeCloseTo(0.5);
});

test('ink is how dark a page is on average, in whole percent', () => {
  expect(inkPercent(canvas(10, 10))).toBe(0);
  expect(inkPercent(canvas(10, 10, [0, 0, 10, 10, 0x000000]))).toBe(100);
  expect(inkPercent(canvas(10, 10, [0, 0, 10, 1, 0x000000], [0, 1, 1, 1, 0x000000]))).toBe(11);
  expect(inkPercent(canvas(10, 10, [0, 0, 10, 10, 0x808080]))).toBe(50);
});

test('ink weighs colours by Rec. 709 luma, as a laser printer sees them', () => {
  expect(inkPercent(canvas(4, 4, [0, 0, 4, 4, 0xff0000]))).toBe(79);
  expect(inkPercent(canvas(4, 4, [0, 0, 4, 4, 0x00ff00]))).toBe(28);
  expect(inkPercent(canvas(4, 4, [0, 0, 4, 4, 0x0000ff]))).toBe(93);
});

test('changed ratio looks only inside the box and ignores faint differences', () => {
  const on = canvas(20, 20, [0, 0, 10, 10, 0x1f6feb], [10, 10, 10, 10, 0xf6f8fa]);
  const off = canvas(20, 20);
  expect(changedRatio(on, off, { x: 0, y: 0, width: 10, height: 10 })).toBe(1);
  expect(changedRatio(on, off, { x: 0, y: 0, width: 20, height: 10 })).toBe(0.5);
  expect(changedRatio(on, off, { x: 10, y: 10, width: 10, height: 10 })).toBe(0);
  expect(changedRatio(on, off, { x: 30, y: 30, width: 10, height: 10 })).toBe(0);
});

test('the backdrop of a box is the colour that fills most of it', () => {
  const page = canvas(20, 20, [0, 0, 10, 20, 0x0a141e]);
  expect(backdrop(page, { x: 0, y: 0, width: 10, height: 20 }, [])).toEqual([10, 20, 30]);
  expect(backdrop(page, { x: 9, y: 0, width: 11, height: 20 }, [])).toEqual([255, 255, 255]);
  expect(backdrop(page, { x: -5, y: -5, width: 12, height: 40 }, [])).toEqual([10, 20, 30]);
});

test('a backdrop leaves out what other elements cover, unless they cover everything', () => {
  const page = canvas(20, 20, [0, 0, 8, 20, 0x0a141e], [2, 2, 3, 3, 0xc80000]);
  expect(backdrop(page, { x: 0, y: 0, width: 20, height: 20 }, [{ x: 8, y: 0, width: 12, height: 20 }])).toEqual([10, 20, 30]);
  expect(backdrop(page, { x: 2, y: 2, width: 3, height: 3 }, [{ x: 0, y: 0, width: 20, height: 20 }])).toEqual([200, 0, 0]);
});

test('a large box is sampled, so that deeply nested ones do not take minutes', () => {
  const page = canvas(595, 842, [0, 0, 595, 842, 0x0a141e]);
  let reads = 0;
  const data = new Proxy(page.data, { get: (bytes, key) => (reads++, Reflect.get(bytes, key)) });
  expect(backdrop({ ...page, data }, { x: 0, y: 0, width: 595, height: 842 }, [])).toEqual([10, 20, 30]);
  expect(reads).toBeLessThan(150_000);
});

test('sampling never misses the only strip that is not covered', () => {
  const page = canvas(595, 842, [0, 0, 595, 842, 0xffffff], [0, 401, 595, 1, 0x0a141e]);
  const holes = [{ x: 0, y: 0, width: 595, height: 401 }, { x: 0, y: 402, width: 595, height: 440 }];
  expect(backdrop(page, { x: 0, y: 0, width: 595, height: 842 }, holes)).toEqual([10, 20, 30]);
});

test('overlapping holes are left out, in whatever order they come', () => {
  const page = canvas(20, 20, [18, 0, 2, 20, 0x0a141e]);
  const holes = [{ x: 10, y: 0, width: 4, height: 20 }, { x: 0, y: 0, width: 18, height: 20 }, { x: 2, y: 0, width: 3, height: 20 }];
  expect(backdrop(page, { x: 0, y: 0, width: 20, height: 20 }, holes)).toEqual([10, 20, 30]);
});
