export interface SupabaseConfig { url: string; key: string; studioKey: string }

export class SupabaseError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Minimal PostgREST client. Rows are guarded by RLS checking the x-studio-key header. */
export function rest(cfg: SupabaseConfig) {
  const headers = (extra: Record<string, string> = {}) => ({
    apikey: cfg.key,
    'x-studio-key': cfg.studioKey,
    'content-type': 'application/json',
    ...extra,
  });
  async function call<T>(method: string, path: string, body?: unknown, prefer?: string): Promise<T> {
    const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
      method,
      headers: headers(prefer ? { prefer } : {}),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    if (!res.ok) {
      const hint = res.status === 401 || res.status === 403 ? ' (STUDIO_TOKEN ne correspond pas au mot de passe enregistré dans la base)' : '';
      throw new SupabaseError(res.status, `Supabase ${res.status}${hint}: ${text.slice(0, 200)}`);
    }
    return (text ? JSON.parse(text) : null) as T;
  }
  return {
    select: <T>(table: string, query: string) => call<T[]>('GET', `${table}?${query}`),
    insert: <T>(table: string, row: unknown) => call<T[]>('POST', table, row, 'return=representation'),
    update: <T>(table: string, query: string, patch: unknown) => call<T[]>('PATCH', `${table}?${query}`, patch, 'return=representation'),
    remove: (table: string, query: string) => call<null>('DELETE', `${table}?${query}`),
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
