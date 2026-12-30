import type { SheetInfo } from './types.js';

export const inkOf = (sheet: SheetInfo, backgrounds: boolean): number => (backgrounds ? sheet.inkPercent : sheet.inkPercentNoBg);

/** Mean ink of the sheets, in whole percent. */
export function averageInk(sheets: SheetInfo[], backgrounds: boolean): number {
  return Math.round(sheets.reduce((sum, sheet) => sum + inkOf(sheet, backgrounds), 0) / Math.max(1, sheets.length));
}
