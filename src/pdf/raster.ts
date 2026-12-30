import type { Box } from '../core/types.js';

export interface Raster {
  width: number;
  height: number;
  /** RGBA, four bytes per pixel. */
  data: Uint8Array;
}

const NOTICEABLE = 24;
const DARK_LUMA = 70;

/** Rows that hold anything other than the page's own background colour, or null for an empty page. */
export function contentExtent(raster: Raster, ignore: Box[] = []): { top: number; bottom: number } | null {
  const { width, height, data } = raster;
  const [r, g, b] = commonColor(raster);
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
    if (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]! < DARK_LUMA) dark++;
  }
  return dark / (width * height);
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

function distance(data: Uint8Array, i: number, r: number, g: number, b: number): number {
  return Math.max(Math.abs(data[i]! - r), Math.abs(data[i + 1]! - g), Math.abs(data[i + 2]! - b));
}

function commonColor({ data }: Raster): [number, number, number] {
  const counts = new Map<number, number>();
  let best = 0xffffff;
  let bestCount = 0;
  for (let i = 0; i < data.length; i += 16) {
    const color = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
    const count = (counts.get(color) ?? 0) + 1;
    counts.set(color, count);
    if (count > bestCount) {
      best = color;
      bestCount = count;
    }
  }
  return [best >> 16, (best >> 8) & 255, best & 255];
}
