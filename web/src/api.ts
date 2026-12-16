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
  realtime: Realtime;
  /** Hosted: one private workspace per person, made automatically. */
  workspaces?: boolean;
  google?: boolean;
}
export type Realtime = { type: 'sse' } | { type: 'supabase'; url: string; key: string };
export interface ProjectSummary {
  id: string; name: string; preset: string | null; width: number; height: number;
  layers: number; version: number; updatedAt: string;
}
export interface ProjectPage { items: (ProjectSummary & { doc: Document })[]; total: number }
export interface StockPhoto {
  id: string; source: 'unsplash' | 'pixabay' | 'pexels'; alt: string; width: number; height: number; photographer: string; photographer_url: string;
  page_url: string; avg_color: string; url: string; preview_url: string;
}
export interface TemplateEntry {
  id: string; name: string; description?: string; category?: string; tags?: string[]; niche?: string; style?: string;
  format: string | null; width: number; height: number;
  document: Pick<Document, 'preset' | 'canvas' | 'layers'>;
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

export function clearToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  memoryToken = '';
}

/**
 * Connector URL to paste in Claude / ChatGPT. Hosted: the plain address, the AI signs in with OAuth and
 * gets its own access to this person's workspace. Local server: the token rides in the URL.
 */
export const mcpConnectorUrl = (meta: { mcpUrl: string; workspaces?: boolean }) => {
  const t = getToken();
  return t && !meta.workspaces ? `${meta.mcpUrl}?token=${encodeURIComponent(t)}` : meta.mcpUrl;
};

export interface ContextSubmissionInput {
  email: string;
  name?: string;
  country: string;
  city?: string;
  language: string;
  format: 'flyer' | 'affiche' | 'carrousel' | 'autre';
  sector?: string;
  context: string;
  avoid?: string;
  exampleUrl?: string;
  consent: true;
  website?: string;
}

export interface Me { workspace: string; google: boolean; googleEmail: string | null; createdAt: string; owner: boolean; googleAvailable: boolean }

export interface OwnerMetrics {
  generatedAt: string;
  visitors: { totalWorkspaces: number; new24h: number; new7d: number; new30d: number; active24h: number; active7d: number; active30d: number; googleLinked: number };
  usage: { workspacesWithProjects: number; workspacesWithExports: number; workspacesWithAi: number; projects: number; projectsActive7d: number; projectsActive30d: number; exports: number; assets: number; storageBytes: number };
  ai: { keys: number; oauthTokens: number; oauthClients: number; workspaces: number };
  context: { available: boolean; total: number; pending: number; reviewed: number; integrated: number; rejected: number; new7d: number; countries: number; languages: number; formats: { flyer: number; affiche: number; carrousel: number; autre: number } };
  series: { day: string; newWorkspaces: number; projectsUpdated: number }[];
}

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
  newWorkspace: () => call<{ key: string }>('/api/workspace', { method: 'POST' }),
  openLink: (link: string) => call<{ key: string }>('/api/open', { method: 'POST', body: JSON.stringify({ link }) }),
  me: () => call<Me>('/api/me'),
  ownerMetrics: () => call<OwnerMetrics>('/api/owner/metrics'),
  submitContext: (body: ContextSubmissionInput) =>
    call<{ ok: boolean; id?: string; status: string }>('/api/context-submissions', { method: 'POST', body: JSON.stringify(body) }),
  newKey: (label: string) => call<{ key: string; mcpUrl: string }>('/api/keys', { method: 'POST', body: JSON.stringify({ label }) }),
  revokeKeys: (label = 'IA') => call<{ ok: boolean; revoked: number }>('/api/keys/revoke', { method: 'POST', body: JSON.stringify({ label }) }),
  deviceLink: () => call<{ url: string; expiresInHours: number }>('/api/link', { method: 'POST' }),
  googleStart: (then = '/') => call<{ url: string }>('/api/google/start', { method: 'POST', body: JSON.stringify({ then }) }),
  list: () => call<ProjectSummary[]>('/api/projects'),
  page: (offset: number, limit: number, q = '') =>
    call<ProjectPage>(`/api/projects?offset=${offset}&limit=${limit}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`),
  create: (body: { preset?: string; width?: number; height?: number; name?: string; background?: Background }) =>
    call<Document>('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  remove: (id: string) => call<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
  ops: (id: string, ops: Operation[]) =>
    call<{ version: number; created: string[] }>(`/api/projects/${id}/ops`, { method: 'POST', body: JSON.stringify({ ops }) }),
  undo: (id: string) => call<{ ok: boolean }>(`/api/projects/${id}/undo`, { method: 'POST' }),
  redo: (id: string) => call<{ ok: boolean }>(`/api/projects/${id}/redo`, { method: 'POST' }),
  issues: (id: string) => call<Issue[]>(`/api/projects/${id}/issues`),
  log: (id: string) => call<Commit[]>(`/api/projects/${id}/log`),
  stockPhotos: (q: string, orientation?: string) =>
    call<StockPhoto[]>(`/api/stock-photos?q=${encodeURIComponent(q)}&per_page=12${orientation ? `&orientation=${orientation}` : ''}`),
  icons: (q: string) => call<string[]>(`/api/icons/search?q=${encodeURIComponent(q)}&limit=36`),
  importUrl: (url: string) => call<{ src: string; width: number; height: number }>('/api/assets/import-url', { method: 'POST', body: JSON.stringify({ url }) }),
  templates: () => call<TemplateEntry[]>('/api/templates'),
  fromTemplate: (id: string) => call<Document>(`/api/templates/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({}) }),
  importStak: (stak: unknown) => call<Document>('/api/projects/import', { method: 'POST', body: JSON.stringify(stak) }),
  duplicate: (id: string) => call<Document>(`/api/projects/${id}/duplicate`, { method: 'POST' }),
  async downloadStak(id: string) {
    const token = getToken();
    const res = await fetch(`/api/projects/${id}/stak`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new ApiError(res.status, `Erreur ${res.status}`);
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'design.stak';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  removeBackground: (src: string) =>
    call<{ src: string; width: number; height: number; frac?: { x: number; y: number; width: number; height: number } }>('/api/remove-background', { method: 'POST', body: JSON.stringify({ src }) }),
  upload: async (file: Blob) => call<{ src: string; width: number; height: number }>('/api/assets', { method: 'POST', body: await shrinkForUpload(file) }),
  events(id: string, realtime: Realtime, onEvent: (e: DocEvent) => void, onStatus: (online: boolean) => void) {
    if (realtime.type === 'sse') {
      const token = getToken();
      const es = new EventSource(`/api/projects/${id}/events${token ? `?token=${encodeURIComponent(token)}` : ''}`);
      es.onmessage = (m) => onEvent(JSON.parse(m.data));
      es.onopen = () => onStatus(true);
      es.onerror = () => onStatus(false);
      return () => es.close();
    }
    return hostedEvents(id, realtime, onEvent, onStatus);
  },
};

/**
 * Hosted mode: the server can't hold connections open, so it pings a public Supabase
 * broadcast channel (version only) and the editor fetches the protected state. A slow
 * poll covers dropped sockets.
 */
function hostedEvents(id: string, rt: { url: string; key: string }, onEvent: (e: DocEvent) => void, onStatus: (online: boolean) => void) {
  let last = -1;
  let stopped = false;
  let running: Promise<void> | null = null;
  let again = false;
  const pull = async () => {
    try {
      const ev = await call<DocEvent>(`/api/projects/${id}`);
      onStatus(true);
      if (ev.doc.version > last) {
        const first = last < 0;
        last = ev.doc.version;
        onEvent(first ? { ...ev, commit: null } : ev);
      }
    } catch { onStatus(false); }
  };
  const trigger = () => {
    if (stopped) return;
    if (running) { again = true; return; }
    running = pull().finally(() => { running = null; if (again) { again = false; trigger(); } });
  };

  let ws: WebSocket | null = null;
  let beat = 0;
  let ref = 1;
  const connect = () => {
    if (stopped) return;
    ws = new WebSocket(`${rt.url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(rt.key)}&vsn=1.0.0`);
    ws.onopen = () => {
      ws!.send(JSON.stringify({ topic: `realtime:calque:${id}`, event: 'phx_join', payload: { config: { broadcast: { self: false } } }, ref: String(ref++) }));
      beat = window.setInterval(() => ws?.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref++) })), 25000);
      trigger();
    };
    ws.onmessage = (m) => { if (JSON.parse(m.data).event === 'broadcast') trigger(); };
    ws.onclose = () => { window.clearInterval(beat); if (!stopped) window.setTimeout(connect, 2000); };
  };
  connect();
  trigger();
  const poll = window.setInterval(() => { if (document.visibilityState === 'visible') trigger(); }, 5000);
  const onVisible = () => { if (document.visibilityState === 'visible') trigger(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    window.clearInterval(poll);
    window.clearInterval(beat);
    document.removeEventListener('visibilitychange', onVisible);
    ws?.close();
  };
}

const MAX_UPLOAD = 3.5 * 1024 * 1024;
const MAX_SIDE = 2560;

/** Phone photos often exceed what hosted functions accept: downscale big ones before upload. */
async function shrinkForUpload(file: Blob): Promise<Blob> {
  if (file.size <= MAX_UPLOAD || file.type === 'image/gif') return file;
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  return new Promise((resolve) => c.toBlob((b) => resolve(b ?? file), type, 0.9));
}
