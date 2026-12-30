import type { Box } from '../core/types.js';
import type { Raster } from './raster.js';

/** Contrast that makes a pixel part of the drawing, and not of what is behind it. */
const DRAWN = 3;
/** Strokes up to this many points wide may be letters. Wider shapes only have to be visible. */
const STROKE = 6;
const VISIBLE = 1.3;
const FEWEST_PIXELS = 10;
const NEAR = 24;

export interface PictureTraits {
  /** The contrast that thin strokes need. */
  legible: number;
  /** The second print is the first one at another size, so its pixels can be compared one by one. */
  sameShape: boolean;
  /** Text that is checked by its colour instead. */
  labels: Box[];
  /** The part of the first print inside the margins of its sheet. The background of the page ends there. */
  printable: Box;
}

/** Whether part of a picture stood out in the first print and drowns in a new background in the second. */
export function fades(before: Raster, from: Box, after: Raster, to: Box, { legible, sameShape, labels, printable }: PictureTraits): boolean {
  const [left, top] = [Math.max(0, Math.ceil(printable.x), Math.round(from.x)), Math.max(0, Math.ceil(printable.y), Math.round(from.y))];
  const width = Math.min(before.width, Math.floor(printable.x + printable.width), Math.round(from.x + from.width)) - left;
  const height = Math.min(before.height, Math.floor(printable.y + printable.height), Math.round(from.y + from.height)) - top;
  if (width <= 0 || height <= 0 || to.width <= 0 || to.height <= 0) return false;

  const first = new Int32Array(width * height);
  const second = new Int32Array(width * height);
  const place = (value: number, start: number, size: number, newStart: number, newSize: number) => Math.floor(newStart + ((value + 0.5 - start) * newSize) / size);
  for (let y = 0; y < height; y++) {
    const newY = clamp(place(top + y, from.y, from.height, to.y, to.height), after.height);
    for (let x = 0; x < width; x++) {
      first[y * width + x] = colorAt(before, left + x, top + y);
      second[y * width + x] = colorAt(after, clamp(place(left + x, from.x, from.width, to.x, to.width), after.width), newY);
    }
  }

  const contrast = contrasts();
  const swaps = new Map<number, number>();
  const pairs = new Map<number, [old: number, now: number]>();
  for (let i = 0; i < first.length; i++) {
    if (first[i] === second[i] || contrast(first[i]!, second[i]!) < DRAWN) continue;
    const pair = first[i]! * 2 ** 24 + second[i]!;
    swaps.set(pair, (swaps.get(pair) ?? 0) + 1);
    if (!pairs.has(pair)) pairs.set(pair, [first[i]!, second[i]!]);
  }
  if (swaps.size === 0) return false;
  const [old, now] = pairs.get([...swaps].reduce((a, b) => (b[1] > a[1] ? b : a))[0])!;

  const drawn = first.map((color) => (contrast(color, old) >= DRAWN ? 1 : 0));
  const swapped = (i: number) => (sameShape ? contrast(first[i]!, second[i]!) >= DRAWN && near(second[i]!, now) : near(first[i]!, old));
  const inLabel = (x: number, y: number) => labels.some((box) => x >= box.x - 1 && x <= box.x + box.width + 1 && y >= box.y - 1 && y <= box.y + box.height + 1);
  const across = runs(drawn, width, height, 1);
  const down = runs(drawn, height, width, width);
  let lost = 0;
  for (let i = 0; i < drawn.length; i++) {
    if (!drawn[i]) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    const wide = across.end[i]! - across.start[i]!;
    const tall = down.end[i]! - down.start[i]!;
    const [run, at, size, stride] = wide <= tall ? [across, x, width, 1] : [down, y, height, width];
    // The drawing sits on the page only where the new background shows on both sides. One more point is a soft edge.
    const open = (edge: number, step: number) => [edge, edge + step].some((place) => place < 0 || place >= size || swapped(i + (place - at) * stride));
    if (!open(run.start[i]! - 1, -1) || !open(run.end[i]!, 1)) continue;
    const needed = Math.min(wide, tall) <= STROKE ? legible : VISIBLE;
    if ((sameShape ? strongest(x, y) : contrast(first[i]!, now)) >= needed || inLabel(left + x, top + y)) continue;
    if (++lost >= FEWEST_PIXELS) return true;
  }
  return false;

  /** The second print may be off by a fraction of a point, so its neighbours count as well. */
  function strongest(x: number, y: number): number {
    let most = 1;
    for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
      for (let column = Math.max(0, x - 1); column <= Math.min(width - 1, x + 1); column++) most = Math.max(most, contrast(second[row * width + column]!, now));
    }
    return most;
  }
}

/** For each marked pixel, where the unbroken line of marked pixels through it starts and ends. */
function runs(marks: Int32Array, length: number, lines: number, step: number): { start: Int32Array; end: Int32Array } {
  const start = new Int32Array(marks.length);
  const end = new Int32Array(marks.length);
  for (let line = 0; line < lines; line++) {
    const offset = line * (step === 1 ? length : 1);
    for (let from = 0; from < length; from++) {
      if (!marks[offset + from * step]) continue;
      let to = from;
      while (to < length && marks[offset + to * step]) to++;
      for (let i = from; i < to; i++) {
        start[offset + i * step] = from;
        end[offset + i * step] = to;
      }
      from = to;
    }
  }
  return { start, end };
}

/** WCAG contrast of two opaque colours, with the slow part worked out once for each channel value. */
function contrasts(): (a: number, b: number) => number {
  const channels = Float64Array.from({ length: 256 }, (_, value) => (value <= 10 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  const luminance = (color: number) => 0.2126 * channels[color >> 16]! + 0.7152 * channels[(color >> 8) & 255]! + 0.0722 * channels[color & 255]!;
  return (a, b) => {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
}

const clamp = (value: number, size: number) => Math.min(size - 1, Math.max(0, value));

function colorAt({ width, data }: Raster, x: number, y: number): number {
  const i = (y * width + x) * 4;
  return (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
}

function near(a: number, b: number): boolean {
  return [16, 8, 0].every((shift) => Math.abs(((a >> shift) & 255) - ((b >> shift) & 255)) <= NEAR);
}
