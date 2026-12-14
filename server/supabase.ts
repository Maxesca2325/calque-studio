export interface SupabaseConfig { url: string; key: string }

export class SupabaseError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Minimal PostgREST client. `auth` carries the caller's credentials as headers; row-level security in the
 * database decides what they open: x-calque-key (a workspace key or OAuth token), x-studio-key (Max's old
 * studio password, opens his workspace) and x-calque-server (calls reserved to this server).
 */
export function rest(cfg: SupabaseConfig, auth: Record<string, string> = {}) {
  const headers = (extra: Record<string, string> = {}) => ({
    apikey: cfg.key,
    'content-type': 'application/json',
    ...auth,
    ...extra,
  });
  async function raw(method: string, path: string, body?: unknown, prefer?: string, okStatus?: number) {
    const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
      method,
      headers: headers(prefer ? { prefer } : {}),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    if (!res.ok && res.status !== okStatus) throw new SupabaseError(res.status, `Supabase ${res.status}: ${text.slice(0, 200)}`);
    return { res, text };
  }
  async function call<T>(method: string, path: string, body?: unknown, prefer?: string): Promise<T> {
    const { text } = await raw(method, path, body, prefer);
    return (text ? JSON.parse(text) : null) as T;
  }
  return {
    select: <T>(table: string, query: string) => call<T[]>('GET', `${table}?${query}`),
    /** One page of rows and the number of rows matching the filter (Content-Range of count=exact). */
    async selectPage<T>(table: string, query: string): Promise<{ rows: T[]; total: number }> {
      // 416: the offset is past the last row (a design was deleted meanwhile, or the search shrank the list).
      const { res, text } = await raw('GET', `${table}?${query}`, undefined, 'count=exact', 416);
      const past = res.status === 416;
      const rows = (!past && text ? JSON.parse(text) : []) as T[];
      const fromRange = /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1];
      const fromError = past ? /only (\d+) rows/.exec(text)?.[1] : undefined;
      const total = Number(fromRange ?? fromError ?? rows.length);
      return { rows, total };
    },
    insert: <T>(table: string, row: unknown) => call<T[]>('POST', table, row, 'return=representation'),
    update: <T>(table: string, query: string, patch: unknown) => call<T[]>('PATCH', `${table}?${query}`, patch, 'return=representation'),
    remove: (table: string, query: string) => call<null>('DELETE', `${table}?${query}`),
    rpc: <T>(fn: string, args: Record<string, unknown> = {}) => call<T>('POST', `rpc/${fn}`, args),
    /** Public broadcast ping: carries only the version, never design content. */
    async broadcast(topic: string, event: string, payload: Record<string, unknown>) {
      await fetch(`${cfg.url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: cfg.key, 'content-type': 'application/json' },
        body: JSON.stringify({ messages: [{ topic, event, payload, private: false }] }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined);
    },
  };
}
export type Rest = ReturnType<typeof rest>;
