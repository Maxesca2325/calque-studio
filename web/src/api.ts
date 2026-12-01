import type { Document, Background } from '../../core/schema';
import type { Operation } from '../../core/ops';
import type { CanvasPreset, Palette, TextStylePreset } from '../../core/presets';
import type { Issue } from '../../core/lint';

export interface FontFamily { family: string; category: string; weights: { weight: number; file: string }[] }
export interface Meta {
  fonts: FontFamily[];
  formats: CanvasPreset[];
  textStyles: TextStylePreset[];
  palettes: Palette[];
  mcpUrl: string;
}
export interface ProjectSummary {
  id: string; name: string; preset: string | null; width: number; height: number;
  layers: number; version: number; updatedAt: string;
}
export interface Commit { version: number; origin: 'user' | 'agent'; summary: string[]; changed: string[]; at: string }
export interface DocEvent { doc: Document; commit: Commit | null; canUndo: boolean; canRedo: boolean }

const TOKEN_KEY = 'calque.token';
export function getToken() {
  const fromUrl = new URLSearchParams(location.search).get('token');
  try {
    if (fromUrl) localStorage.setItem(TOKEN_KEY, fromUrl);
    return fromUrl ?? localStorage.getItem(TOKEN_KEY) ?? memoryToken;
  } catch {
    return fromUrl ?? memoryToken;
  }
}

export function setToken(token: string) {
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* private mode: token lives for this page only */ }
  memoryToken = token;
}
let memoryToken = '';

/** Connector URL to paste in Claude / ChatGPT (they can't always send headers, so the token rides in the URL). */
export const mcpConnectorUrl = (meta: { mcpUrl: string }) => {
  const t = getToken();
  return t ? `${meta.mcpUrl}?token=${encodeURIComponent(t)}` : meta.mcpUrl;
};

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body && !(init.body instanceof Blob) ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error?.message ?? `Erreur ${res.status}`);
  return data as T;
}

export const api = {
  meta: () => call<Meta>('/api/meta'),
  list: () => call<ProjectSummary[]>('/api/projects'),
  create: (body: { preset?: string; width?: number; height?: number; name?: string; background?: Background }) =>
    call<Document>('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  remove: (id: string) => call<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
  ops: (id: string, ops: Operation[]) =>
    call<{ version: number; created: string[] }>(`/api/projects/${id}/ops`, { method: 'POST', body: JSON.stringify({ ops }) }),
  undo: (id: string) => call<{ ok: boolean }>(`/api/projects/${id}/undo`, { method: 'POST' }),
  redo: (id: string) => call<{ ok: boolean }>(`/api/projects/${id}/redo`, { method: 'POST' }),
  issues: (id: string) => call<Issue[]>(`/api/projects/${id}/issues`),
  log: (id: string) => call<Commit[]>(`/api/projects/${id}/log`),
  upload: (file: Blob) => call<{ src: string; width: number; height: number }>('/api/assets', { method: 'POST', body: file }),
  events(id: string, onEvent: (e: DocEvent) => void, onStatus: (online: boolean) => void) {
    const token = getToken();
    const es = new EventSource(`/api/projects/${id}/events${token ? `?token=${encodeURIComponent(token)}` : ''}`);
    es.onmessage = (m) => onEvent(JSON.parse(m.data));
    es.onopen = () => onStatus(true);
    es.onerror = () => onStatus(false);
    return () => es.close();
  },
};
