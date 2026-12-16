import { handleReview, PRIVATE_EXPORT } from './review';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Operation, OpError } from '../core/ops';
import { Background } from '../core/schema';
import { CANVAS_PRESETS, TEXT_STYLE_PRESETS, PALETTES } from '../core/presets';
import { ConflictError, NotFoundError } from './store';
import { buildMcpServer } from './mcp';
import { FONT_CATALOGUE } from './fonts';
import { MAX_ASSET_BYTES } from './assets';
import { analyze, useAssets } from './renderer';
import { FONTS_DIR, WEB_DIST, safeJoin } from './paths';
import { SupabaseError } from './supabase';
import type { Runtime } from './runtime';
import { createAuth, clientIp } from './auth';
import { AccountError } from './accounts';
import { isHoneypotFilled, parseContextSubmission } from './contextSubmissions';
import { isAdminProbe } from './ownerMetrics';
import { StakError, toStak } from '../core/stak';
import { searchStockPhotos, STOCK_PROVIDERS, StockError } from './stock';
import { IconError, iconSvg, searchIcons, sizedSvg } from './icons';
import { parseIconSrc } from '../core/icons';
import { BRAND_PREFIX, BrandStore } from './brands';
import { createFromTemplate, duplicateProject, importStak, templateCatalogue } from './stak';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

/** Widths a light copy of a picture may be asked at (a fixed list, so the CDN keeps few copies). */
const THUMB_WIDTHS = [320, 640];

/** A smaller WebP of a photo (transparency kept), or null when it is already small or not a photo. */
async function shrink(data: Buffer, mime: string, width: number): Promise<{ data: Buffer; mime: string } | null> {
  if (!/^image\/(png|jpeg|webp)$/.test(mime)) return null;
  try {
    const img = await loadImage(data);
    if (img.width <= width * 1.25) return null;
    const h = Math.max(1, Math.round((img.height * width) / img.width));
    const c = createCanvas(width, h);
    c.getContext('2d').drawImage(img, 0, 0, width, h);
    const small = await c.encode('webp', 78);
    return small.length < data.length ? { data: small, mime: 'image/webp' } : null;
  } catch {
    return null;
  }
}

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new HttpError(413, 'Body too large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage) {
  const buf = await readBody(req, 4 * 1024 * 1024);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function serveFile(res: ServerResponse, root: string, rel: string, cache: string) {
  const file = safeJoin(root, rel);
  if (!file) return false;
  try {
    const s = await stat(file);
    if (!s.isFile()) return false;
    res.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': s.size, 'cache-control': cache, 'x-content-type-options': 'nosniff',
    });
    createReadStream(file).pipe(res);
    return true;
  } catch { return false; }
}

const CreateBody = z.object({
  name: z.string().max(120).optional(),
  preset: z.string().optional(),
  width: z.number().int().min(16).max(8000).optional(),
  height: z.number().int().min(16).max(8000).optional(),
  background: Background.optional(),
});
const OpsBody = z.object({ ops: z.array(Operation).min(1).max(200), baseVersion: z.number().int().optional() });

/** Request handler shared by the local server and the hosted (serverless) function. */
export function createHandler(base: Runtime) {
  const { publicUrl, token, files, accounts } = base;
  // Images are read by exact name (see calque_file), so the shared renderer cache can load any of them.
  useAssets(base.assets);
  const auth = accounts ? createAuth({ accounts, publicUrl, google: base.google }) : null;

  /** The secret a request carries: Authorization: Bearer, or ?key= / ?token= for AIs that cannot send headers. */
  const secretOf = (req: IncomingMessage, url: URL) =>
    req.headers.authorization?.replace(/^Bearer\s+/i, '').trim() || url.searchParams.get('key') || url.searchParams.get('token') || null;

  // Local server: one person, optional STUDIO_TOKEN.
  const authorized = (secret: string | null) => {
    if (!token) return true;
    const a = Buffer.from(secret ?? '');
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  /**
   * The runtime of this request. Hosted: the caller's own workspace, enforced by the database
   * (null when the secret opens nothing). Local: the single shared store.
   */
  async function scoped(secret: string | null): Promise<Runtime | null> {
    if (!accounts) return authorized(secret) ? base : null;
    const who = secret ? await accounts.resolve(secret) : null;
    if (!who || !secret) return null;
    const s = accounts.scope(secret, who);
    let link: Promise<string | null> | null = null;
    const editorUrl = async (id: string) => {
      link ??= s.db.rpc<string>('calque_new_link').catch(() => null);
      const l = await link;
      return l ? `${publicUrl}/?open=${encodeURIComponent(l)}#/p/${id}` : `${publicUrl}/#/p/${id}`;
    };
    const newKey = (label: string) => s.db.rpc<string>('calque_new_key', { p_label: label });
    return { ...base, store: s.store, files: s.files, assets: s.assets, brands: new BrandStore(s.files), editorUrl, newKey };
  }

  async function handleMcp(rt: Runtime, req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' }).end();
      return;
    }
    const body = await readJson(req);
    const server = buildMcpServer(rt);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  /** Routes that work without a workspace: reading the catalogue, getting a workspace. */
  async function handlePublicApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const parts = url.pathname.split('/').filter(Boolean).slice(1);
    const m = req.method;
    if (parts[0] === 'meta' && m === 'GET') {
      send(res, 200, {
        fonts: FONT_CATALOGUE, formats: CANVAS_PRESETS, textStyles: TEXT_STYLE_PRESETS, palettes: PALETTES,
        mcpUrl: `${publicUrl}/mcp`, realtime: base.realtime,
        workspaces: !!accounts, google: !!base.google,
      });
      return true;
    }
    if (parts[0] === 'context-submissions' && m === 'POST') {
      const submission = parseContextSubmission(await readJson(req));
      // Honeypot filled: answer like a success, store nothing.
      if (isHoneypotFilled(submission)) {
        send(res, 201, { ok: true, status: 'pending' });
        return true;
      }
      if (!accounts) throw new HttpError(503, 'La collecte de contexte est disponible sur la version hébergée de Stak.');
      const saved = await accounts.submitContext(submission, clientIp(req));
      send(res, 201, { ok: true, ...saved });
      return true;
    }
    if (!accounts) return false;
    if (parts[0] === 'workspace' && !parts[1] && m === 'POST') {
      send(res, 201, { key: await accounts.newWorkspace(clientIp(req)) });
      return true;
    }
    if (parts[0] === 'open' && m === 'POST') {
      const { link } = z.object({ link: z.string().min(10).max(200) }).parse(await readJson(req));
      const key = await accounts.server.rpc<string | null>('calque_open_link', { p_link: link });
      if (!key) throw new HttpError(404, 'Ce lien a expiré (24 h). Redemande-le à ton IA.');
      send(res, 200, { key });
      return true;
    }
    return false;
  }

  /** Workspace routes (hosted): who am I, keys for AIs without OAuth, a link for another device. */
  async function handleWorkspace(secret: string, req: IncomingMessage, res: ServerResponse, parts: string[]): Promise<boolean> {
    if (!accounts) return false;
    const m = req.method;
    const db = accounts.db(secret);
    if (parts[0] === 'me' && m === 'GET') {
      send(res, 200, { ...(await accounts.resolve(secret)), googleAvailable: !!base.google });
      return true;
    }
    if (parts[0] === 'owner' && parts[1] === 'metrics' && !parts[2] && m === 'GET') {
      // Header only: an owner secret must never ride in a URL, history or logs.
      if (!req.headers.authorization?.replace(/^Bearer\s+/i, '').trim()) throw new HttpError(404, 'Not found');
      send(res, 200, await accounts.ownerMetrics(secret));
      return true;
    }
    if (parts[0] === 'keys' && m === 'POST') {
      const { label } = z.object({ label: z.string().max(80).optional() }).parse(await readJson(req));
      const key = await db.rpc<string>('calque_new_key', { p_label: label ?? 'IA' });
      send(res, 201, { key, mcpUrl: `${publicUrl}/mcp?key=${encodeURIComponent(key)}` });
      return true;
    }
    if (parts[0] === 'keys' && parts[1] === 'revoke' && m === 'POST') {
      const { label } = z.object({ label: z.string().max(80).optional() }).parse(await readJson(req));
      try {
        const revoked = await db.rpc<number>('calque_revoke_keys', { p_label: label ?? 'IA' });
        send(res, 200, { ok: true, revoked });
      } catch (e) {
        if (e instanceof SupabaseError && /calque_revoke_keys|PGRST202|404/.test(e.message)) {
          throw new HttpError(503, 'La révocation des clés IA n’est pas encore activée côté base de données.');
        }
        throw e;
      }
      return true;
    }
    if (parts[0] === 'link' && m === 'POST') {
      const link = await db.rpc<string>('calque_new_link');
      send(res, 201, { url: `${publicUrl}/?open=${encodeURIComponent(link)}`, expiresInHours: 24 });
      return true;
    }
    if (parts[0] === 'forget' && m === 'POST') {
      await db.rpc('calque_forget_key');
      accounts.forget(secret);
      send(res, 200, { ok: true });
      return true;
    }
    return false;
  }

  async function handleApi(rt: Runtime, req: IncomingMessage, res: ServerResponse, url: URL) {
    const { store } = rt;
    const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
    const m = req.method;

    if (parts[0] === 'assets' && !parts[1] && m === 'POST') {
      return send(res, 201, await rt.assets.save(await readBody(req, MAX_ASSET_BYTES)));
    }
    if (parts[0] === 'assets' && parts[1] === 'import-url' && m === 'POST') {
      const { url } = z.object({ url: z.string().url() }).parse(await readJson(req));
      return send(res, 201, await rt.assets.importFromUrl(url));
    }
    if (parts[0] === 'stock-photos' && m === 'GET') {
      const q = z.object({
        q: z.string().min(1).max(100),
        orientation: z.enum(['landscape', 'portrait', 'square']).optional(),
        per_page: z.coerce.number().int().min(1).max(12).optional(),
        provider: z.enum(STOCK_PROVIDERS).optional(),
      }).parse(Object.fromEntries(url.searchParams));
      return send(res, 200, await searchStockPhotos(q.q, { orientation: q.orientation, count: q.per_page, provider: q.provider }));
    }
    if (parts[0] === 'icons' && parts[1] === 'search' && m === 'GET') {
      const q = z.object({ q: z.string().max(80).default(''), limit: z.coerce.number().int().min(1).max(48).default(24) }).parse(Object.fromEntries(url.searchParams));
      return send(res, 200, await searchIcons(q.q, q.limit));
    }
    if (parts[0] === 'remove-background' && m === 'POST') {
      const { src } = z.object({ src: z.string().startsWith('/assets/') }).parse(await readJson(req));
      return send(res, 201, await rt.assets.removeBackground(src));
    }
    if (parts[0] === 'templates') {
      if (!parts[1] && m === 'GET') {
        return send(res, 200, await templateCatalogue());
      }
      if (parts[1] && m === 'POST') {
        const { name } = z.object({ name: z.string().max(120).optional() }).parse(await readJson(req));
        return send(res, 201, await createFromTemplate(parts[1], rt.assets, store, 'user', name));
      }
    }
    if (parts[0] !== 'projects') throw new HttpError(404, 'Not found');

    const id = parts[1];
    const action = parts[2];
    if (id === 'import' && m === 'POST') return send(res, 201, await importStak(await readJson(req), rt.assets, store, 'user'));
    if (!id) {
      // The home screen asks a page at a time (limit), with an optional name search (q).
      if (m === 'GET' && url.searchParams.has('limit')) {
        const q = z.object({
          offset: z.coerce.number().int().min(0).max(100000).default(0),
          limit: z.coerce.number().int().min(1).max(60),
          q: z.string().max(80).optional(),
        }).parse(Object.fromEntries(url.searchParams));
        return send(res, 200, await store.page(q));
      }
      if (m === 'GET') return send(res, 200, await store.list());
      if (m === 'POST') return send(res, 201, await store.create(CreateBody.parse(await readJson(req)), 'user'));
    } else if (!action) {
      if (m === 'GET') return send(res, 200, await store.state(id));
      if (m === 'DELETE') { await store.remove(id); return send(res, 200, { ok: true }); }
    } else if (action === 'stak' && m === 'GET') {
      const doc = await store.doc(id);
      const file = `${doc.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design'}.stak`;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${file}"`, 'cache-control': 'no-store' });
      res.end(JSON.stringify(toStak(doc, publicUrl), null, 1));
      return;
    } else if (action === 'duplicate' && m === 'POST') {
      return send(res, 201, await duplicateProject(id, store, 'user'));
    } else if (action === 'ops' && m === 'POST') {
      const body = OpsBody.parse(await readJson(req));
      const r = await store.mutate(id, body.ops, 'user', body.baseVersion);
      return send(res, 200, { version: r.doc.version, created: r.created });
    } else if ((action === 'undo' || action === 'redo') && m === 'POST') {
      const r = action === 'undo' ? await store.undo(id, 'user') : await store.redo(id, 'user');
      return send(res, 200, { ok: !!r });
    } else if (action === 'issues' && m === 'GET') {
      return send(res, 200, (await analyze(await store.doc(id))).issues);
    } else if (action === 'log' && m === 'GET') {
      return send(res, 200, (await store.log(id)).slice(-50).reverse());
    } else if (action === 'events' && m === 'GET' && store.subscribe) {
      const first = await store.state(id);
      res.writeHead(200, {
        'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      const push = (ev: unknown) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
      push({ ...first, commit: null });
      const off = store.subscribe(id, push);
      const beat = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { off(); clearInterval(beat); });
      return;
    }
    throw new HttpError(404, 'Not found');
  }

  async function serveStored(res: ServerResponse, kind: 'asset' | 'export', name: string, width?: number) {
    const f = await files.get(kind, name);
    if (!f) throw new HttpError(404, 'Not found');
    const small = kind === 'asset' && width ? await shrink(f.data, f.mime, width) : null;
    const out = small ?? f;
    res.writeHead(200, {
      'content-type': out.mime, 'content-length': out.data.length, 'x-content-type-options': 'nosniff',
      // Asset names are content hashes, so they never change.
      // s-maxage: the CDN keeps them too, so a picture is read from the database once, not on every visit.
      'cache-control': kind === 'asset' ? 'public, max-age=31536000, s-maxage=31536000, immutable' : 'no-store',
    });
    res.end(out.data);
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://local');
    // Hosted rewrites pass the original path in __p.
    const rewritten = url.searchParams.get('__p');
    if (rewritten) { url.pathname = rewritten; url.searchParams.delete('__p'); }
    try {
      const p = url.pathname;
      if (isAdminProbe(p)) throw new HttpError(404, 'Not found');
      if (p === '/api/health') return send(res, 200, { ok: true });
      const secret = secretOf(req, url);
      if (auth && await auth.handle(req, res, url, secret)) return;
      if (p === '/mcp' || p.startsWith('/api/')) {
        if (p.startsWith('/api/') && await handlePublicApi(req, res, url)) return;
        const rt = await scoped(secret);
        if (!rt) {
          res.writeHead(401, {
            'content-type': 'application/json', 'cache-control': 'no-store',
            ...(auth ? { 'www-authenticate': auth.challenge, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'www-authenticate' } : {}),
          });
          res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Missing or wrong key' } }));
          return;
        }
        if (p === '/mcp') return await handleMcp(rt, req, res);
        if (secret && await handleWorkspace(secret, req, res, p.split('/').filter(Boolean).slice(1))) return;
        return await handleApi(rt, req, res, url);
      }
      // Client approval links: public, secured by their unguessable token (server/review.ts).
      // Comments are written into the owner's workspace with the key sealed in the review (hosted mode).
      if (p.startsWith('/r/') && await handleReview(req, res, url, files, accounts ? (key) => accounts.scope(key, { workspace: '', google: false, googleEmail: null, createdAt: '', owner: false }).files : undefined)) return;
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
      if (p.startsWith('/exports/') && PRIVATE_EXPORT.test(p.slice(9))) throw new HttpError(404, 'Not found');
      if (p.startsWith('/assets/')) {
        // ?w=640: a light copy for the home thumbnails, made once and then kept by the CDN like the original.
        const w = Number(url.searchParams.get('w'));
        return await serveStored(res, 'asset', p.slice(8), THUMB_WIDTHS.includes(w) ? w : undefined);
      }
      // Brand kits are stored beside the exports but are not public files.
      if (p.startsWith('/exports/') && !p.slice(9).startsWith(BRAND_PREFIX)) return await serveStored(res, 'export', p.slice(9));
      const icon = parseIconSrc(p);
      if (icon) {
        const svg = sizedSvg(await iconSvg(icon.prefix, icon.name, icon.color), 256);
        res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
        res.end(svg);
        return;
      }
      if (p.startsWith('/fonts/')) {
        if (await serveFile(res, FONTS_DIR, p.slice(7), 'public, max-age=31536000, immutable')) return;
        throw new HttpError(404, 'Not found');
      }
      if (p !== '/' && await serveFile(res, WEB_DIST, p.slice(1), 'public, max-age=3600')) return;
      if (await serveFile(res, WEB_DIST, 'index.html', 'no-store')) return;
      throw new HttpError(404, p === '/' ? 'Editor not built: run "npm run build" (or use "npm run dev")' : 'Not found');
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      const status = e instanceof HttpError ? e.status
        : e instanceof NotFoundError ? 404
        : e instanceof ConflictError ? 409
        : e instanceof StockError ? e.status
        : e instanceof IconError ? 404
        : e instanceof OpError || e instanceof z.ZodError || e instanceof StakError ? 422
        : e instanceof AccountError ? e.status
        : e instanceof SupabaseError ? 502
        : 500;
      const message = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : (e as Error).message;
      if (status >= 500) console.error(e);
      send(res, status, { error: { code: status === 422 ? 'VALIDATION_ERROR' : status === 409 ? 'CONFLICT' : 'ERROR', message: status === 500 ? 'Server error' : message } });
    }
  };
}

export const createApp = (rt: Runtime) => createServer(createHandler(rt));
