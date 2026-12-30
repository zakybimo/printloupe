import type { Preview, View, WorkbenchState } from '../../src/core/api.js';
import type { MarginName, Orientation, PaperName } from '../../src/core/types.js';

export interface Choices {
  doc: string;
  papers: PaperName[];
  orientation: Orientation;
  margins: MarginName;
}

export const fetchState = () => get<WorkbenchState>('/api/state');

export const fetchView = (choices: Choices, signal: AbortSignal) => get<View>(`/api/view?${toQuery(choices)}`, signal);

/** Renders with the whole patch, or with only the given fixes. */
export function fetchPreview(choices: Choices, only: string[] | null, signal: AbortSignal) {
  const query = toQuery(choices);
  if (only) {
    query.set('only', '1');
    for (const id of only) query.append('fix', id);
  }
  return get<Preview>(`/api/preview?${query}`, signal);
}

export const refresh = () => fetch('/api/refresh', { method: 'POST' });

export const imageUrl = (id: string, paper: PaperName, page: number, backgrounds: boolean, scale: number) =>
  `/api/render/${id}/${paper}/${page}.png?bg=${backgrounds ? 'on' : 'off'}&scale=${scale}`;

export const pdfUrl = (id: string, paper: PaperName, backgrounds: boolean) => `/api/render/${id}/${paper}.pdf?bg=${backgrounds ? 'on' : 'off'}`;

export function toQuery({ doc, papers, orientation, margins }: Choices): URLSearchParams {
  return new URLSearchParams({ doc, papers: papers.join(','), orientation, margins });
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, signal ? { signal } : {});
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}.`);
  return body;
}
