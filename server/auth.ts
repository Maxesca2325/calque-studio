import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Accounts } from './accounts';
import type { GoogleConfig } from './runtime';

/**
 * How someone connects without signing up:
 * - an AI (Claude, ChatGPT, Cursor…) goes through standard OAuth 2.1 (dynamic client registration + PKCE).
 *   The consent page asks for one click: it uses the workspace this browser already has, or makes a new one.
 * - the editor gets a workspace key the first time it opens (POST /api/workspace).
 * - "Garder mes projets" links the workspace to a Google account, to find it again on another device.
 */

export interface AuthDeps { accounts: Accounts; publicUrl: string; google?: GoogleConfig }

const BROWSER_KEY = 'calque.token';

class OAuthError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function clientIp(req: IncomingMessage) {
  return String(req.headers['x-real-ip'] ?? req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
}

function sendJson(res: ServerResponse, status: number, data: unknown, extra: Record<string, string> = {}) {
  res.writeHead(status, {
    'content-type': 'application/json', 'cache-control': 'no-store',
    'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
    ...extra,
  });
  res.end(JSON.stringify(data));
}

function sendPage(res: ServerResponse, status: number, title: string, body: string, script = '') {
  const nonce = randomBytes(12).toString('base64');
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`,
  });
  res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;background:#f4f2ee;color:#1d1b18;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{background:#fff;border-radius:16px;padding:28px;max-width:420px;width:calc(100% - 32px);box-shadow:0 2px 24px rgba(0,0,0,.06)}
h1{font-size:22px;margin:0 0 8px}p{margin:8px 0;color:#4a463f}.small{font-size:14px;color:#77716a}
button,.btn{display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:13px;border-radius:10px;border:1px solid #d8d3cb;background:#fff;font:inherit;font-weight:600;cursor:pointer;text-align:center;color:#1d1b18;text-decoration:none}
button.primary{background:#1d1b18;color:#fff;border-color:#1d1b18}[hidden]{display:none!important}
</style></head><body><main>${body}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`);
}

async function readForm(req: IncomingMessage): Promise<Record<string, string>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > 64 * 1024) throw new OAuthError(413, 'invalid_request', 'Body too large'); chunks.push(c as Buffer); }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (String(req.headers['content-type'] ?? '').includes('application/json')) {
    try { const j = JSON.parse(raw || '{}'); return typeof j === 'object' && j ? j : {}; } catch { throw new OAuthError(400, 'invalid_request', 'Invalid JSON'); }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

/** Where an AI may send the person back: https, a local address, or an app's own scheme (cursor://…). */
export function allowedRedirect(uri: string) {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:', 'about:'].includes(u.protocol);
}

const samePath = (then: unknown) => typeof then === 'string' && /^\/(?![/\\])/.test(then) && then.length < 2000 ? then : '/';

export function createAuth({ accounts, publicUrl, google }: AuthDeps) {
  const resource = `${publicUrl}/mcp`;
  const db = accounts.server;

  const protectedResource = {
    resource, authorization_servers: [publicUrl], scopes_supported: ['calque'], bearer_methods_supported: ['header'],
    resource_name: 'Calque Studio',
  };
  const authServer = {
    issuer: publicUrl,
    authorization_endpoint: `${publicUrl}/oauth/authorize`,
    token_endpoint: `${publicUrl}/oauth/token`,
    registration_endpoint: `${publicUrl}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['calque'],
  };

  /** Header that tells an AI where to sign in when it calls /mcp without a valid token. */
  const challenge = `Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource/mcp"`;

  // ------------------------------------------------------------ OAuth

  async function register(req: IncomingMessage, res: ServerResponse) {
    const body = z.object({
      client_name: z.string().max(200).optional(),
      redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
    }).safeParse(await readForm(req));
    if (!body.success) throw new OAuthError(400, 'invalid_client_metadata', 'redirect_uris is required');
    const bad = body.data.redirect_uris.find((u) => !allowedRedirect(u));
    if (bad) throw new OAuthError(400, 'invalid_redirect_uri', `Redirect URI not allowed: ${bad}`);
    const name = body.data.client_name?.trim() || 'Une IA';
    const clientId = await db.rpc<string>('calque_oauth_register', { p_name: name, p_redirect_uris: body.data.redirect_uris });
    sendJson(res, 201, {
      client_id: clientId, client_name: name, redirect_uris: body.data.redirect_uris, client_id_issued_at: Math.floor(Date.now() / 1000),
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    });
  }

  const AuthorizeQuery = z.object({
    response_type: z.literal('code'),
    client_id: z.string().max(100),
    redirect_uri: z.string().max(2000),
    code_challenge: z.string().regex(/^[\w-]{43,128}$/),
    code_challenge_method: z.literal('S256'),
    state: z.string().max(2000).optional(),
    scope: z.string().max(200).optional(),
    resource: z.string().max(2000).optional(),
  });

  async function client(id: string) {
    return db.rpc<{ client_id: string; client_name: string; redirect_uris: string[] } | null>('calque_oauth_client', { p_client: id });
  }

  function errorPage(res: ServerResponse, message: string) {
    sendPage(res, 400, 'Calque Studio', `<h1>Connexion impossible</h1><p>${esc(message)}</p><p class="small">Retourne dans ton IA et ajoute à nouveau Calque Studio.</p>`);
  }

  async function authorizePage(res: ServerResponse, url: URL) {
    const q = AuthorizeQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return errorPage(res, 'La demande de ton IA est incomplète (code_challenge S256 requis).');
    const c = await client(q.data.client_id);
    if (!c || !c.redirect_uris.includes(q.data.redirect_uri)) return errorPage(res, 'Cette IA n’est pas enregistrée chez Calque, ou l’adresse de retour ne correspond pas.');
    if (q.data.resource && q.data.resource.replace(/\/$/, '') !== resource) return errorPage(res, 'Cette demande vise un autre serveur que Calque Studio.');
    const back = new URL(q.data.redirect_uri);
    const hidden = (['client_id', 'redirect_uri', 'code_challenge', 'state'] as const)
      .map((k) => q.data[k] === undefined ? '' : `<input type="hidden" name="${k}" value="${esc(q.data[k]!)}">`).join('');
    const then = url.pathname + url.search;
    sendPage(res, 200, 'Brancher Calque Studio', `
<h1>${esc(c.client_name)} veut utiliser Calque Studio</h1>
<form method="post" action="/oauth/authorize">${hidden}<input type="hidden" name="key" id="key">
<p id="has" hidden>Il travaillera dans ton espace Calque de cet appareil. Tes designs restent privés : seuls toi et les IA que tu branches les voient.</p>
<p id="none">Calque te crée un espace privé, sans inscription. Tes designs ne seront visibles que par toi et les IA que tu branches.</p>
<button class="primary" type="submit" name="decision" value="allow">Continuer</button>
<button type="submit" name="decision" value="fresh" id="fresh" hidden>Utiliser un nouvel espace vide</button>
${google ? '<button type="button" id="google">Retrouver mes projets avec Google</button>' : ''}
<button type="submit" name="decision" value="deny">Refuser</button>
</form>
<p class="small">Tu reviendras ensuite sur ${esc(back.protocol === 'https:' ? back.host : back.protocol + '//' + back.host)}.</p>`, `
var k=null;try{k=localStorage.getItem(${JSON.stringify(BROWSER_KEY)})}catch(e){}
if(k){document.getElementById('key').value=k;document.getElementById('has').hidden=false;document.getElementById('none').hidden=true;document.getElementById('fresh').hidden=false}
document.getElementById('fresh').addEventListener('click',function(){document.getElementById('key').value=''});
var g=document.getElementById('google');if(g)g.addEventListener('click',function(){
fetch('/api/google/start',{method:'POST',headers:Object.assign({'content-type':'application/json'},k?{authorization:'Bearer '+k}:{}),body:JSON.stringify({then:${JSON.stringify(then)}})})
.then(function(r){return r.json()}).then(function(j){if(j.url)location.href=j.url})});`);
  }

  async function authorizeSubmit(req: IncomingMessage, res: ServerResponse) {
    const f = await readForm(req);
    const c = typeof f.client_id === 'string' ? await client(f.client_id) : null;
    if (!c || typeof f.redirect_uri !== 'string' || !c.redirect_uris.includes(f.redirect_uri)) return errorPage(res, 'Demande invalide.');
    const back = new URL(f.redirect_uri);
    if (f.state) back.searchParams.set('state', f.state);
    back.searchParams.set('iss', publicUrl);
    if (f.decision !== 'allow' && f.decision !== 'fresh') {
      back.searchParams.set('error', 'access_denied');
    } else {
      if (!/^[\w-]{43,128}$/.test(f.code_challenge ?? '')) return errorPage(res, 'Demande invalide.');
      const key = f.decision === 'allow' && f.key ? f.key : null;
      // The browser's key may be Max's old studio password: the database does not take it here,
      // so look up the workspace it opens and hand over a real key of that workspace.
      let wsKey = key;
      if (key && accounts.headers(key)['x-studio-key']) {
        wsKey = await accounts.db(key).rpc<string>('calque_new_key', { p_label: c.client_name });
      }
      try {
        const code = await db.rpc<string>('calque_oauth_code', {
          p_client: c.client_id, p_redirect: f.redirect_uri, p_challenge: f.code_challenge, p_key: wsKey, p_ip: clientIp(req),
        });
        back.searchParams.set('code', code);
      } catch (e) {
        if (/rate_limited/.test((e as Error).message)) return errorPage(res, 'Trop de nouveaux espaces créés depuis cette connexion. Réessaie dans une heure.');
        if (/invalid_key/.test((e as Error).message)) return errorPage(res, 'L’espace enregistré sur cet appareil n’existe plus. Choisis « Utiliser un nouvel espace vide ».');
        throw e;
      }
    }
    res.writeHead(302, { location: back.toString(), 'cache-control': 'no-store' });
    res.end();
  }

  async function token(req: IncomingMessage, res: ServerResponse) {
    const f = await readForm(req);
    let out: unknown = null;
    if (f.grant_type === 'authorization_code') {
      out = await db.rpc('calque_oauth_token', { p_code: f.code ?? '', p_client: f.client_id ?? '', p_redirect: f.redirect_uri ?? '', p_verifier: f.code_verifier ?? '' });
    } else if (f.grant_type === 'refresh_token') {
      out = await db.rpc('calque_oauth_refresh', { p_refresh: f.refresh_token ?? '', p_client: f.client_id ?? '' });
    } else {
      throw new OAuthError(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
    }
    if (!out) throw new OAuthError(400, 'invalid_grant', 'Code or refresh token invalid, expired or already used');
    sendJson(res, 200, out);
  }

  // ------------------------------------------------------------ Google ("Garder mes projets")

  const googleRedirect = `${publicUrl}/auth/google/callback`;
  const cookieOf = (state: string) => createHash('sha256').update(state).digest('base64url');

  async function googleCallback(req: IncomingMessage, res: ServerResponse, url: URL) {
    const fail = (m: string) => sendPage(res, 400, 'Calque Studio', `<h1>Google n’a pas pu relier ton espace</h1><p>${esc(m)}</p><a class="btn" href="/">Revenir à Calque</a>`);
    if (!google) return fail('La connexion Google n’est pas activée.');
    const state = url.searchParams.get('state') ?? '';
    const code = url.searchParams.get('code');
    const cookie = /(?:^|;\s*)calque_gs=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    if (!code || !cookie || cookie !== cookieOf(state)) return fail('La demande a expiré ou ne vient pas de cet appareil. Recommence depuis Calque.');
    const [stateToken, thenB64] = state.split('.');
    const then = samePath(Buffer.from(thenB64 ?? '', 'base64url').toString('utf8'));
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: google.clientId, client_secret: google.clientSecret, redirect_uri: googleRedirect, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(15000),
    });
    const tok = await r.json().catch(() => ({})) as { id_token?: string };
    // The ID token comes straight from Google's token endpoint over TLS, so its claims can be trusted
    // without checking the signature (OpenID Connect Core 3.1.3.7); the audience and expiry are still checked.
    const claims = tok.id_token ? JSON.parse(Buffer.from(tok.id_token.split('.')[1] ?? '', 'base64url').toString('utf8') || '{}') : {};
    if (!r.ok || claims.aud !== google.clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)
        || !(claims.exp * 1000 > Date.now()) || !claims.sub || claims.email_verified === false) {
      return fail('Google n’a pas confirmé ton compte.');
    }
    const key = await accounts.server.rpc<string | null>('calque_google_link', { p_state: stateToken, p_sub: String(claims.sub), p_email: String(claims.email ?? '') });
    if (!key) return fail('La demande a expiré. Recommence depuis Calque.');
    res.setHeader('set-cookie', 'calque_gs=; Path=/auth/google; Max-Age=0');
    sendPage(res, 200, 'Calque Studio', '<h1>C’est fait</h1><p>Tes projets sont gardés avec ton compte Google.</p>',
      `try{localStorage.setItem(${JSON.stringify(BROWSER_KEY)},${JSON.stringify(key)})}catch(e){}location.replace(${JSON.stringify(then)});`);
  }

  /**
   * Handles the auth routes. Returns false when the path is not one of them.
   * secret: the caller's key when they sent one (for "Garder mes projets" from an existing workspace).
   */
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL, secret: string | null): Promise<boolean> {
    const p = url.pathname;
    const m = req.method;
    try {
      if (m === 'OPTIONS' && (p.startsWith('/.well-known/') || p.startsWith('/oauth/') || p === '/mcp')) {
        res.writeHead(204, {
          'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version', 'access-control-max-age': '86400',
        });
        res.end();
        return true;
      }
      if (m === 'GET' && (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp')) { sendJson(res, 200, protectedResource); return true; }
      if (m === 'GET' && (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/oauth-authorization-server/mcp' || p === '/.well-known/openid-configuration')) { sendJson(res, 200, authServer); return true; }
      if (p === '/oauth/register' && m === 'POST') { await register(req, res); return true; }
      if (p === '/oauth/authorize' && m === 'GET') { await authorizePage(res, url); return true; }
      if (p === '/oauth/authorize' && m === 'POST') { await authorizeSubmit(req, res); return true; }
      if (p === '/oauth/token' && m === 'POST') { await token(req, res); return true; }
      if (p === '/api/google/start' && m === 'POST') {
        // The state remembers the caller's workspace: pass their key to the database with the server's.
        await googleStart(secret ? accounts.serverWith(secret) : accounts.server, req, res);
        return true;
      }
      if (p === '/auth/google/callback' && m === 'GET') { await googleCallback(req, res, url); return true; }
      return false;
    } catch (e) {
      if (e instanceof OAuthError) { sendJson(res, e.status, { error: e.code, error_description: e.message }); return true; }
      throw e;
    }
  }

  async function googleStart(server: typeof accounts.server, req: IncomingMessage, res: ServerResponse) {
    if (!google) throw new OAuthError(404, 'not_enabled', 'La connexion Google n’est pas encore activée sur ce Calque.');
    const { then } = await readForm(req);
    const state = await server.rpc<string>('calque_google_state', {});
    const full = `${state}.${Buffer.from(samePath(then)).toString('base64url')}`;
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.search = new URLSearchParams({
      client_id: google.clientId, redirect_uri: googleRedirect, response_type: 'code', scope: 'openid email', state: full, prompt: 'select_account',
    }).toString();
    sendJson(res, 200, { url: u.toString() }, {
      'set-cookie': `calque_gs=${cookieOf(full)}; Path=/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=900`,
    });
  }

  return { handle, challenge, googleEnabled: !!google };
}
