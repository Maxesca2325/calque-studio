// A tiny stand-in for Supabase's PostgREST, enough for Calque's server: it runs each request as the anon
// role with request.headers set, on a local Postgres, so row-level security is the real thing.
// Used by server/accounts.test.ts (set CALQUE_TEST_PG, see supabase/test/README.md).
import { createServer, type IncomingMessage } from 'node:http';
import { execFile } from 'node:child_process';
import type { AddressInfo } from 'node:net';

const PSQL = process.env.CALQUE_TEST_PSQL ?? 'psql';

function psql(db: string, sql: string, vars: Record<string, string>): Promise<string> {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', ...(process.env.CALQUE_TEST_PG ?? '').split(' ').filter(Boolean), '-d', db];
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`);
  return new Promise((resolve, reject) => {
    const p = execFile(PSQL, args, { maxBuffer: 256 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message)); else resolve(stdout.trim());
    });
    p.stdin!.end(`\\set VERBOSITY verbose\nbegin;\nset local role anon;\nselect set_config('request.headers', :'h', true) as x \\gset\n${sql};\ncommit;\n`);
  });
}

const ident = (s: string) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`bad identifier ${s}`); return s; };

function where(params: URLSearchParams, vars: Record<string, string>) {
  const out: string[] = [];
  let i = 0;
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const m = /^(eq|like|ilike)\.(.*)$/.exec(v);
    if (!m) throw new Error(`unsupported filter ${k}=${v}`);
    // PostgREST's like: "*" is the wildcard; a value may be wrapped in double quotes.
    const value = m[1] === 'eq' ? m[2] : m[2].replace(/^"(.*)"$/, '$1').replace(/\*/g, '%');
    vars[`f${i}`] = value;
    out.push(`${ident(k)}::text ${m[1] === 'eq' ? '=' : m[1]} :'f${i++}'`);
  }
  return out.length ? `where ${out.join(' and ')}` : '';
}

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8') || '{}';
}

export async function startFakePostgrest(db: string) {
  const procs = new Map<string, { args: { name: string; type: string }[]; set: boolean }>();
  async function proc(name: string) {
    if (!procs.has(name)) {
      const raw = await psql(db, `reset role; select json_build_object('set', p.proretset, 'args', coalesce((select json_agg(json_build_object('name', n, 'type', format_type(t, null)) order by o)
        from unnest((p.proargnames)[1:p.pronargs], p.proargtypes::oid[]) with ordinality u(n, t, o)), '[]')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = :'fn'`, { h: '{}', fn: name });
      if (!raw) throw new Error(`no function ${name}`);
      const j = JSON.parse(raw);
      procs.set(name, { set: j.set, args: j.args });
    }
    return procs.get(name)!;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const headers: Record<string, string> = {};
    for (const k of ['x-calque-key', 'x-studio-key', 'x-calque-server']) if (typeof req.headers[k] === 'string') headers[k] = req.headers[k] as string;
    const vars: Record<string, string> = { h: JSON.stringify(headers) };
    try {
      if (url.pathname.startsWith('/realtime/')) { res.end('{}'); return; }
      const path = url.pathname.replace(/^\/rest\/v1\//, '');
      let sql: string;
      if (path.startsWith('rpc/')) {
        const fn = ident(path.slice(4));
        const p = await proc(fn);
        vars.b = await body(req);
        const args = p.args.map((a) => a.type.endsWith('[]')
          ? `${ident(a.name)} => array(select json_array_elements_text(:'b'::json -> '${a.name}'))`
          : `${ident(a.name)} => (:'b'::json ->> '${a.name}')::${a.type}`).join(', ');
        sql = p.set ? `select coalesce(json_agg(x), '[]') from public.${fn}(${args}) x` : `select coalesce(to_json(public.${fn}(${args})), 'null')`;
      } else {
        const table = `public.${ident(path)}`;
        const w = where(url.searchParams, vars);
        if (req.method === 'GET') {
          const cols = (url.searchParams.get('select') ?? '*').split(',').map((c) => c === '*' ? '*' : ident(c)).join(', ');
          const ord = url.searchParams.get('order')?.split(',').map((o) => o.split('.'))
            .map(([c, d]) => `${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}`).join(', ');
          const order = ord ? `order by ${ord}` : '';
          const limit = url.searchParams.get('limit') ? `limit ${Number(url.searchParams.get('limit'))}` : '';
          const offset = url.searchParams.get('offset') ? `offset ${Number(url.searchParams.get('offset'))}` : '';
          sql = `select coalesce(json_agg(t), '[]') from (select ${cols} from ${table} ${w} ${order} ${limit} ${offset}) t`;
          // Prefer: count=exact answers the number of matching rows in Content-Range, like PostgREST.
          if (/count=exact/.test(String(req.headers.prefer ?? ''))) {
            const [rows, count] = await Promise.all([psql(db, sql, vars), psql(db, `select count(*) from ${table} ${w}`, vars)]);
            res.writeHead(200, { 'content-type': 'application/json', 'content-range': `*/${count}` });
            res.end(rows);
            return;
          }
        } else if (req.method === 'POST' || req.method === 'PATCH') {
          vars.b = await body(req);
          const cols = Object.keys(JSON.parse(vars.b)).map(ident);
          const list = cols.join(', ');
          sql = req.method === 'POST'
            ? `with r as (insert into ${table} (${list}) select ${list} from json_populate_record(null::${table}, :'b'::json) returning *) select coalesce(json_agg(r), '[]') from r`
            : `with r as (update ${table} set (${list}) = (select ${list} from json_populate_record(null::${table}, :'b'::json)) ${w} returning *) select coalesce(json_agg(r), '[]') from r`;
        } else if (req.method === 'DELETE') {
          sql = `delete from ${table} ${w}`;
        } else throw new Error('method');
      }
      const out = await psql(db, sql, vars);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(out || '');
    } catch (e) {
      const msg = (e as Error).message;
      const code = /ERROR:\s+([0-9A-Z]{5})/.exec(msg)?.[1] ?? 'XX000';
      res.writeHead(code === '42501' ? 401 : 400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code, message: msg.split('\n').find((l) => l.includes('ERROR')) ?? msg }));
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
