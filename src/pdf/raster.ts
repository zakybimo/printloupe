import type { Box } from '../core/types.js';

export interface Raster {
  width: number;
  height: number;
  /** RGBA, four bytes per pixel. */
  data: Uint8Array;
}

const NOTICEABLE = 24;
const DARK_LUMA = 70;
/** A sample of this size settles which colour is the most common. */
const ENOUGH_PIXELS = 20_000;

/** Rows that hold anything other than the page's own background colour, or null for an empty page. */
export function contentExtent(raster: Raster, ignore: Box[] = []): { top: number; bottom: number } | null {
  const { width, height, data } = raster;
  const colors = tally();
  for (let i = 0; i < data.length; i += 16) colors.add(data, i);
  const [r, g, b] = colors.commonest() ?? [255, 255, 255];
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const skipped = ignore.filter((box) => y >= Math.floor(box.y) && y < Math.ceil(box.y + box.height));
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (distance(data, i, r, g, b) <= NOTICEABLE) continue;
      if (skipped.some((box) => x >= Math.floor(box.x) && x < Math.ceil(box.x + box.width))) continue;
      if (top < 0) top = y;
      bottom = y + 1;
      break;
    }
  }
  return top < 0 ? null : { top, bottom };
}

export function darkRatio({ width, height, data }: Raster): number {
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (luma(data, i) < DARK_LUMA) dark++;
  }
  return dark / (width * height);
}

/** Mean darkness of a page in whole percent: 0 is blank paper, 100 is solid black. */
export function inkPercent({ width, height, data }: Raster): number {
  let darkness = 0;
  for (let i = 0; i < data.length; i += 4) darkness += 255 - luma(data, i);
  return Math.round((darkness / (width * height * 255)) * 100);
}

/** Share of pixels inside the box that visibly differ between two renders of the same page. */
export function changedRatio(a: Raster, b: Raster, box: Box): number {
  const left = Math.max(0, Math.round(box.x));
  const top = Math.max(0, Math.round(box.y));
  const right = Math.min(a.width, b.width, Math.round(box.x + box.width));
  const bottom = Math.min(a.height, b.height, Math.round(box.y + box.height));
  if (right <= left || bottom <= top) return 0;
  let changed = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const j = (y * b.width + x) * 4;
      if (distance(a.data, (y * a.width + x) * 4, b.data[j]!, b.data[j + 1]!, b.data[j + 2]!) > NOTICEABLE) changed++;
    }
  }
  return changed / ((right - left) * (bottom - top));
}

/** The colour behind an element: the most common one in its box, without the holes unless they cover all of it. */
export function backdrop(raster: Raster, box: Box, holes: Box[]): [number, number, number] {
  const step = Math.max(1, Math.floor(Math.sqrt((box.width * box.height) / ENOUGH_PIXELS)));
  const sampled = commonestAround(raster, box, holes, step) ?? (step > 1 ? commonestAround(raster, box, holes, 1) : null);
  return sampled ?? commonestAround(raster, box, [], step) ?? [255, 255, 255];
}

/** Looks at every pixel, or at one in so many rows and columns. Null when the holes cover all of them. */
function commonestAround({ width, height, data }: Raster, box: Box, holes: Box[], step: number): [number, number, number] | null {
  const colors = tally();
  const right = Math.min(width, Math.ceil(box.x + box.width));
  for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(height, Math.ceil(box.y + box.height)); y += step) {
    const covered = holes.filter((hole) => y >= Math.floor(hole.y) && y < Math.ceil(hole.y + hole.height)).sort((a, b) => a.x - b.x);
    let next = 0;
    for (let x = Math.max(0, Math.floor(box.x)); x < right; x += step) {
      while (next < covered.length && x >= Math.ceil(covered[next]!.x + covered[next]!.width)) next++;
      if (next === covered.length || x < Math.floor(covered[next]!.x)) colors.add(data, (y * width + x) * 4);
    }
  }
  return colors.commonest();
}

/** Rec. 709 luma, from 0 to 255. */
function luma(data: Uint8Array, i: number): number {
  return 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
}

function distance(data: Uint8Array, i: number, r: number, g: number, b: number): number {
  return Math.max(Math.abs(data[i]! - r), Math.abs(data[i + 1]! - g), Math.abs(data[i + 2]! - b));
}

/** Counts pixels by colour. */
function tally() {
  const counts = new Map<number, number>();
  let best: number | null = null;
  let bestCount = 0;
  return {
    add(data: Uint8Array, i: number) {
      const color = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      const count = (counts.get(color) ?? 0) + 1;
      counts.set(color, count);
      if (count > bestCount) {
        best = color;
        bestCount = count;
      }
    },
    commonest: (): [number, number, number] | null => (best === null ? null : [best >> 16, (best >> 8) & 255, best & 255]),
  };
}
