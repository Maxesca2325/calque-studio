// calque-files: the only door to the public bucket calque-files, for the Calque server alone (x-calque-server).
//   POST /put      headers x-kind, x-name, x-mime; body = the file      -> stores <kind>/<name>
//   POST /remove   {"kind","name"}                                       -> deletes it
//   POST /move     {"names": [...]}                                      -> moves files still held in the
//                  database into the bucket, checks each copy, then empties their database column
// Deployed with JWT verification off: the server key decides.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { decodeHex } from 'jsr:@std/encoding@1/hex';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const BUCKET = 'calque-files';
const PRIVATE = /^(review-|reviewidx-|brandkit-)/;
const NAME = /^[\w.-]{1,120}$/;
const KINDS = new Set(['asset', 'export']);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const valid = (kind: string | null, name: string | null) =>
  !!kind && !!name && KINDS.has(kind) && NAME.test(name) && !PRIVATE.test(name);

/** Size of an object already in the bucket, or null. */
async function storedSize(path: string): Promise<number | null> {
  const res = await fetch(`${URL_}/storage/v1/object/public/${BUCKET}/${path}`, { method: 'HEAD' });
  if (!res.ok) return null;
  return Number(res.headers.get('content-length'));
}

/** The raw bytes of one file still held in the database (PostgREST gives bytea as "\\x" + hex). */
async function dbBytes(name: string): Promise<Uint8Array | null> {
  const { data, error } = await sb.from('files').select('data').eq('name', name);
  const hex = data?.[0]?.data as string | null | undefined;
  if (error || !hex || !hex.startsWith('\\x')) return null;
  return decodeHex(hex.slice(2));
}

async function move(name: string): Promise<string> {
  const { data: rows, error } = await sb.from('files').select('name,kind,mime,size,in_storage').eq('name', name);
  if (error) return `error: ${error.message}`;
  const row = rows?.[0];
  if (!row) return 'missing';
  if (row.in_storage) return 'already';
  if (!valid(row.kind, row.name)) return 'kept in database';
  const bytes = await dbBytes(name);
  if (!bytes || bytes.length === 0) return 'error: no bytes';
  if (row.size != null && Number(row.size) !== bytes.length) return `error: size ${bytes.length} vs ${row.size}`;
  const path = `${row.kind}/${name}`;
  const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: row.mime, upsert: true, cacheControl: '31536000' });
  if (up.error) return `error: upload ${up.error.message}`;
  const size = await storedSize(path);
  if (size !== bytes.length) return `error: stored ${size} of ${bytes.length}`;
  // Only once the copy is checked: the database keeps the row, not the bytes.
  const { error: e2 } = await sb.from('files').update({ in_storage: true, size: bytes.length, data: null })
    .eq('name', name).eq('in_storage', false);
  return e2 ? `error: update ${e2.message}` : 'moved';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const { data: ok } = await sb.rpc('calque_server_key_ok', { p_key: req.headers.get('x-calque-server') ?? '' });
  if (ok !== true) return json({ error: 'forbidden' }, 403);
  const action = new URL(req.url).pathname.split('/').pop();

  if (action === 'put') {
    const kind = req.headers.get('x-kind');
    const name = req.headers.get('x-name');
    const mime = req.headers.get('x-mime') ?? 'application/octet-stream';
    if (!valid(kind, name)) return json({ error: 'bad name' }, 400);
    const bytes = new Uint8Array(await req.arrayBuffer());
    const up = await sb.storage.from(BUCKET).upload(`${kind}/${name}`, bytes, { contentType: mime, upsert: true, cacheControl: '31536000' });
    return up.error ? json({ error: up.error.message }, 502) : json({ ok: true, size: bytes.length });
  }
  if (action === 'remove') {
    const { kind, name } = await req.json().catch(() => ({}));
    if (!valid(kind, name)) return json({ error: 'bad name' }, 400);
    const { error } = await sb.storage.from(BUCKET).remove([`${kind}/${name}`]);
    return error ? json({ error: error.message }, 502) : json({ ok: true });
  }
  if (action === 'move') {
    const { names } = await req.json().catch(() => ({ names: [] }));
    if (!Array.isArray(names) || names.length > 25) return json({ error: 'names' }, 400);
    const out: Record<string, string> = {};
    for (const n of names) out[String(n)] = await move(String(n));
    return json(out);
  }
  return json({ error: 'not found' }, 404);
});
