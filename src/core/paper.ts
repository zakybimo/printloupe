import { UserError } from './errors.js';
import type { MarginName, PageSetup, PaperName, SetupRequest } from './types.js';

export const PAPERS: Record<PaperName, { label: string; widthMm: number; heightMm: number }> = {
  a4: { label: 'A4', widthMm: 210, heightMm: 297 },
  letter: { label: 'US Letter', widthMm: 215.9, heightMm: 279.4 },
  legal: { label: 'US Legal', widthMm: 215.9, heightMm: 355.6 },
  thermal: { label: 'Thermal 80mm', widthMm: 80, heightMm: 200 },
};

export const PAPER_NAMES = Object.keys(PAPERS) as PaperName[];

const SHEET_MARGINS: Record<MarginName, number> = { none: 0, narrow: 5, default: 10, wide: 25 };
const ROLL_MARGINS: Record<MarginName, number> = { none: 0, narrow: 2, default: 4, wide: 8 };

export const MARGIN_NAMES = Object.keys(SHEET_MARGINS) as MarginName[];

export function resolveSetup(request: SetupRequest): PageSetup {
  const { paper, margins = 'default' } = request;
  const { widthMm, heightMm } = PAPERS[paper];
  const roll = paper === 'thermal';
  const orientation = roll ? 'portrait' : (request.orientation ?? 'portrait');
  const marginMm = (roll ? ROLL_MARGINS : SHEET_MARGINS)[margins];
  return orientation === 'landscape'
    ? { paper, orientation, margins, widthMm: heightMm, heightMm: widthMm, marginMm }
    : { paper, orientation, margins, widthMm, heightMm, marginMm };
}

export function parsePapers(input: string): PaperName[] {
  const names = input
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) throw new UserError('Name at least one paper, for example --paper a4,letter.');
  const unknown = names.find((name) => !Object.hasOwn(PAPERS, name));
  if (unknown) throw new UserError(`Unknown paper "${unknown}". Use a4, letter, legal or thermal.`);
  return [...new Set(names)] as PaperName[];
}

export function parseMargins(input: string): MarginName {
  const name = input.trim().toLowerCase();
  if (!Object.hasOwn(SHEET_MARGINS, name)) {
    throw new UserError(`Unknown margins "${input}". Use none, narrow, default or wide.`);
  }
  return name as MarginName;
}
