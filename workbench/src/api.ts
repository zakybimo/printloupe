import type { Preview, View, WorkbenchState } from '../../src/core/api.js';
import type { MarginName, Orientation, PaperName } from '../../src/core/types.js';

export interface Choices {
  doc: string;
  papers: PaperName[];
  orientation: Orientation;
  margins: MarginName;
}

export const fetchState = () => request<WorkbenchState>('/api/state');

export const fetchView = (choices: Choices, signal: AbortSignal) => request<View>(`/api/view?${toQuery(choices)}`, { signal });

/** Renders with the patch, minus the given fixes. */
export const fetchPreview = (choices: Choices, without: string[], signal: AbortSignal) =>
  request<Preview>(`/api/preview?${toQuery(choices)}`, { method: 'POST', body: JSON.stringify({ without }), signal });

export const refresh = () => fetch('/api/refresh', { method: 'POST' });

export const imageUrl = (id: string, paper: PaperName, page: number, backgrounds: boolean, scale: number) =>
  `/api/render/${id}/${paper}/${page}.png?bg=${backgrounds ? 'on' : 'off'}&scale=${scale}`;

export const pdfUrl = (id: string, paper: PaperName, backgrounds: boolean) => `/api/render/${id}/${paper}.pdf?bg=${backgrounds ? 'on' : 'off'}`;

export function toQuery({ doc, papers, orientation, margins }: Choices): URLSearchParams {
  return new URLSearchParams({ doc, papers: papers.join(','), orientation, margins });
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}.`);
  return body;
}
