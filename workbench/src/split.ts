import type { SheetInfo } from '../../src/core/types.js';

export interface Pair {
  page: number;
  before?: SheetInfo;
  after?: SheetInfo;
}

/** The same page number in both prints. One side is missing where the patch adds or removes a page. */
export function pairSheets(before: SheetInfo[], after: SheetInfo[]): Pair[] {
  return Array.from({ length: Math.max(before.length, after.length) }, (_, i) => ({ page: i + 1, before: before[i], after: after[i] }));
}

/** Where a key moves the divider, in percent from the left, or null if the key is not for it. */
export function steppedSplit(split: number, key: string, large: boolean): number | null {
  if (key === 'Home') return 0;
  if (key === 'End') return 100;
  const direction = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  return direction === 0 ? null : within(Math.round(split) + direction * (large ? 10 : 1));
}

/** Keeps the divider on the sheet. */
export const within = (percent: number) => Math.min(100, Math.max(0, percent));
