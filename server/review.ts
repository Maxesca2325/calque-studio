/**
 * Client approval link (Canva "share for review", Figma comments, Frame.io approvals).
 * share_for_review renders the design and adds it as a new version on a secret link. The client opens /r/<token>
 * without any account, sees every version, leaves comments and clicks "Valider" or "Demander des changements".
 * get_review gives the agent the status and the comments to act on.
 *
 * Stored as files (kind "export"), so no database migration: review-<token>.json (the record),
 * review-<token>-v<n>.png (each version), and an index from the project to its token whose name is salted with
 * the workspace (Assets.privateName), so knowing a project id does not lead to its link. The raw /exports/ route
 * refuses these names; only /r/<token> serves them.
 *
 * Private workspaces (hosted): files are written with the owner's workspace key. The client has none, so the
 * first share mints a key of the owner's workspace (labelled "validation client") and keeps it in the record
 * sealed with AES-256-GCM under the server secret: only this server can open it, to write the client's comment
 * into the owner's workspace and nowhere else.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FileStorage } from './files';

export interface ReviewVersion { n: number; docVersion: number; at: string; note?: string; width: number; height: number; slides?: number }
export interface ReviewComment { at: string; author: string; text: string; version: number; kind: 'comment' | 'approve' | 'changes' }
export interface Review {
  token: string;
  projectId: string;
  name: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'changes_requested';
  versions: ReviewVersion[];
  comments: ReviewComment[];
  /** Hosted: the owner's workspace key, sealed with the server secret. */
  sealed?: string;
}

const sealKey = () => createHash('sha256').update(`calque-review|${process.env.CALQUE_SERVER_KEY ?? ''}`).digest();
export function seal(secret: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', sealKey(), iv);
  const enc = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url');
}
export function unseal(sealed: string): string | null {
  try {
    const b = Buffer.from(sealed, 'base64url');
    const d = createDecipheriv('aes-256-gcm', sealKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}

export const PRIVATE_EXPORT = /^(review-|reviewidx-|brandkit-)/;
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const MAX_COMMENTS = 300;
const MAX_VERSIONS = 30;

async function readJsonFile<T>(files: FileStorage, name: string): Promise<T | null> {
  const f = await files.get('export', name);
  if (!f) return null;
  try { return JSON.parse(f.data.toString('utf8')) as T; } catch { return null; }
}
const writeJson = (files: FileStorage, name: string, data: unknown) =>
  files.put('export', name, 'application/json', Buffer.from(JSON.stringify(data)));

export async function reviewForProject(files: FileStorage, indexName: string): Promise<Review | null> {
  const idx = await readJsonFile<{ token: string }>(files, indexName);
  return idx ? readJsonFile<Review>(files, `review-${idx.token}.json`) : null;
}

export async function getReview(files: FileStorage, token: string): Promise<Review | null> {
  return TOKEN.test(token) ? readJsonFile<Review>(files, `review-${token}.json`) : null;
}

/** Adds a version (a rendered PNG) to the project's review link, creating the link the first time. */
export async function addReviewVersion(files: FileStorage, input: { index: string; projectId: string; name: string; docVersion: number; png: Buffer; width: number; height: number; slides?: number; note?: string; newKey?: (label: string) => Promise<string> }) {
  let r = await reviewForProject(files, input.index);
  if (!r) {
    r = { token: randomBytes(18).toString('base64url'), projectId: input.projectId, name: input.name, createdAt: new Date().toISOString(), status: 'pending', versions: [], comments: [] };
    await writeJson(files, input.index, { token: r.token });
  }
  if (input.newKey && !r.sealed) r.sealed = seal(await input.newKey('validation client'));
  const n = (r.versions.at(-1)?.n ?? 0) + 1;
  await files.put('export', `review-${r.token}-v${n}.png`, 'image/png', input.png);
  r.versions.push({ n, docVersion: input.docVersion, at: new Date().toISOString(), width: input.width, height: input.height, ...(input.slides ? { slides: input.slides } : {}), ...(input.note ? { note: input.note.slice(0, 500) } : {}) });
  if (r.versions.length > MAX_VERSIONS) r.versions = r.versions.slice(-MAX_VERSIONS);
  r.name = input.name;
  r.status = 'pending';
  await writeJson(files, `review-${r.token}.json`, r);
  return r;
}

// ------------------------------------------------------------------ public page

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'America/Port-au-Prince', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

const STATUS = { pending: 'En attente de votre avis', approved: 'Validé', changes_requested: 'Changements demandés' } as const;

export function reviewPage(r: Review, shown: number, flash?: string) {
  const v = r.versions.find((x) => x.n === shown) ?? r.versions.at(-1)!;
  const last = r.versions.at(-1)!;
  const comments = r.comments.slice().reverse().map((c) => `
    <li class="c ${c.kind}"><div class="m"><b>${esc(c.author)}</b> · version ${c.version} · ${esc(when(c.at))}${c.kind === 'approve' ? ' · <span class="ok">a validé</span>' : c.kind === 'changes' ? ' · <span class="ch">demande des changements</span>' : ''}</div>${c.text ? `<p>${esc(c.text).replace(/\n/g, '<br>')}</p>` : ''}</li>`).join('');
  const tabs = r.versions.map((x) => `<a href="?v=${x.n}" class="${x.n === v.n ? 'on' : ''}">Version ${x.n}</a>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(r.name)} · validation</title>
<style>
:root{color-scheme:light;--ink:#15171c;--mute:#6b7280;--line:#e5e7eb;--ok:#0f7b4b;--ch:#b45309}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:#f6f6f4}
main{max-width:980px;margin:0 auto;padding:24px 16px 64px}h1{font-size:22px;margin:0 0 4px}.sub{color:var(--mute);margin:0 0 16px}
.st{display:inline-block;padding:4px 10px;border-radius:999px;background:#eef;font-size:14px}.st.approved{background:#dcfce7;color:var(--ok)}.st.changes_requested{background:#fef3c7;color:var(--ch)}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.tabs a{padding:6px 12px;border:1px solid var(--line);border-radius:8px;color:var(--ink);text-decoration:none;background:#fff}.tabs a.on{border-color:var(--ink)}
figure{margin:0;background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px;overflow:auto}figure img{display:block;max-width:100%;height:auto;margin:0 auto}
.note{color:var(--mute);font-size:14px;margin:8px 0 0}form{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px;margin:20px 0}
label{display:block;font-size:14px;color:var(--mute);margin:8px 0 4px}input,textarea{width:100%;padding:10px;border:1px solid var(--line);border-radius:8px;font:inherit}
textarea{min-height:96px}.btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}button{padding:10px 16px;border-radius:8px;border:1px solid var(--ink);background:#fff;font:inherit;cursor:pointer}
button.ok{background:var(--ok);border-color:var(--ok);color:#fff}button.ch{border-color:var(--ch);color:var(--ch)}
ul{list-style:none;padding:0;margin:0}.c{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:8px 0}.c .m{font-size:13px;color:var(--mute)}.c p{margin:6px 0 0}
.ok{color:var(--ok)}.ch{color:var(--ch)}.flash{background:#ecfeff;border:1px solid #a5f3fc;border-radius:8px;padding:10px;margin:12px 0}
</style></head><body><main>
<h1>${esc(r.name)}</h1><p class="sub">Visuel à valider · <span class="st ${r.status}">${STATUS[r.status]}</span></p>
${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
<div class="tabs">${tabs}</div>
<figure><img src="v${v.n}.png" alt="Version ${v.n} du visuel" width="${v.width}" height="${v.height}">
<p class="note">Version ${v.n} du ${esc(when(v.at))}${v.slides ? ` · carrousel de ${v.slides} slides (de gauche à droite)` : ''}${v.note ? ` · ${esc(v.note)}` : ''}${v.n !== last.n ? ` · <a href="?v=${last.n}">voir la dernière version</a>` : ''}</p></figure>
<form method="post" action="?v=${v.n}">
<input type="hidden" name="version" value="${v.n}">
<label for="author">Votre nom</label><input id="author" name="author" maxlength="60" required>
<label for="text">Votre commentaire (ce qu'il faut changer, ou un mot pour valider)</label><textarea id="text" name="text" maxlength="2000"></textarea>
<div class="btns"><button name="action" value="comment">Envoyer le commentaire</button><button class="ch" name="action" value="changes">Demander des changements</button><button class="ok" name="action" value="approve">Valider ce visuel</button></div>
</form>
<h2 style="font-size:18px">Historique</h2><ul>${comments || '<li class="note">Aucun commentaire pour le moment.</li>'}</ul>
</main></body></html>`;
}

const hits = new Map<string, number[]>();
function throttled(key: string) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 12;
}

async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > 16_000) throw new Error('too large'); chunks.push(c as Buffer); }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow',
};

/** Handles /r/<token>, /r/<token>/ and /r/<token>/v<n>.png. Returns false when the path is not a review path. */
export async function handleReview(req: IncomingMessage, res: ServerResponse, url: URL, files: FileStorage, filesForKey?: (key: string) => FileStorage): Promise<boolean> {
  const m = url.pathname.match(/^\/r\/([A-Za-z0-9_-]{20,64})(?:\/(v(\d{1,3})\.png)?)?$/);
  if (!m) return false;
  const token = m[1];
  // Relative links (v1.png, ?v=2) need the trailing slash.
  if (!m[2] && !url.pathname.endsWith('/') && req.method === 'GET') {
    res.writeHead(301, { location: `/r/${token}/${url.search}`, ...SECURITY_HEADERS }).end();
    return true;
  }
  const r = await getReview(files, token);
  if (!r) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Lien de validation introuvable.'); return true; }
  if (m[3]) {
    const f = await files.get('export', `review-${token}-v${Number(m[3])}.png`);
    if (!f) { res.writeHead(404, SECURITY_HEADERS).end(); return true; }
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': f.data.length, 'cache-control': 'private, max-age=3600', ...SECURITY_HEADERS });
    res.end(f.data);
    return true;
  }
  const shown = Number(url.searchParams.get('v')) || r.versions.at(-1)!.n;
  const html = (flash?: string) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS,
      'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" });
    res.end(reviewPage(r, shown, flash));
  };
  if (req.method === 'GET' || req.method === 'HEAD') { html(url.searchParams.get('ok') ? 'Merci, votre retour est bien enregistré. Votre designer le voit tout de suite.' : undefined); return true; }
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'GET, POST', ...SECURITY_HEADERS }).end(); return true; }

  const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
  if (throttled(`${token}|${ip}`)) { res.writeHead(429, { 'content-type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Trop d\'envois, réessayez dans une minute.'); return true; }
  let form: URLSearchParams;
  try { form = await readForm(req); } catch { res.writeHead(413, SECURITY_HEADERS).end(); return true; }
  const action = form.get('action');
  const author = (form.get('author') ?? '').trim().slice(0, 60);
  const text = (form.get('text') ?? '').trim().slice(0, 2000);
  const version = Math.max(1, Math.min(r.versions.at(-1)!.n, Number(form.get('version')) || r.versions.at(-1)!.n));
  if (!author || !['comment', 'approve', 'changes'].includes(action ?? '') || (action === 'comment' && !text)) {
    html('Indiquez votre nom et un commentaire.');
    return true;
  }
  // Hosted: write into the owner's workspace with the sealed key; without it the link is read-only.
  let writer = files;
  if (filesForKey) {
    const key = r.sealed ? unseal(r.sealed) : null;
    if (!key) { html('Ce lien ne peut pas recevoir de commentaires pour le moment. Contactez directement votre designer.'); return true; }
    writer = filesForKey(key);
  }
  const fresh = (await getReview(files, token))!; // re-read just before writing
  if (fresh.comments.length >= MAX_COMMENTS) { html('Ce lien a reçu trop de commentaires. Contactez directement votre designer.'); return true; }
  const kind = action as ReviewComment['kind'];
  fresh.comments.push({ at: new Date().toISOString(), author, text, version, kind });
  if (kind === 'approve') fresh.status = version === fresh.versions.at(-1)!.n ? 'approved' : fresh.status;
  if (kind === 'changes') fresh.status = 'changes_requested';
  await writeJson(writer, `review-${token}.json`, fresh);
  res.writeHead(303, { location: `/r/${token}/?v=${version}&ok=1`, ...SECURITY_HEADERS }).end();
  return true;
}
