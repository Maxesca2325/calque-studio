// Two strangers on the hosted setup must never see or change each other's work.
// Runs against a local Postgres with the real migration and row-level security (supabase/test/README.md):
//   CALQUE_TEST_PG="-h /tmp -p 54329 -U postgres" npm test
// Skipped when CALQUE_TEST_PG is not set.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createCanvas } from '@napi-rs/canvas';

const PG = process.env.CALQUE_TEST_PG;
const skip = !PG ? 'set CALQUE_TEST_PG to run the workspace isolation tests' : false;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DB = 'calque_accounts_test';

let server: Server;
let base = '';
let pgrest: { url: string; close: () => void };

const sh = (sql: string, db = 'postgres') => execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', ...PG!.split(' '), '-d', db, '-c', sql], { encoding: 'utf8' }).trim();
const shFile = (file: string) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', ...PG!.split(' '), '-d', DB, '-f', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

before(async () => {
  if (skip) return;
  sh(`drop database if exists ${DB}`);
  sh(`create database ${DB}`);
  shFile(join(root, 'supabase/test/prod-before.sql'));
  shFile(join(root, 'supabase/migrations/20261213160000_espaces_prives.sql'));
  shFile(join(root, 'supabase/migrations/20261214030000_fichiers_stockage.sql'));
  sh(`insert into private.settings values ('server_key', 'secret-serveur')`, DB);
  const { startFakePostgrest } = await import('../supabase/test/fake-postgrest');
  pgrest = await startFakePostgrest(DB);
  const { createRuntime } = await import('./runtime');
  const { createApp } = await import('./app');
  const rt = createRuntime({
    STUDIO_STORAGE: 'supabase', SUPABASE_URL: pgrest.url, SUPABASE_KEY: 'anon', CALQUE_SERVER_KEY: 'secret-serveur',
    STUDIO_TOKEN: 'ancien-mot-de-passe', PUBLIC_URL: 'http://calque.test', CALQUE_FILE_BUCKET: 'off',
  });
  server = createApp(rt);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  if (skip) return;
  server.closeAllConnections();
  server.close();
  pgrest.close();
});

async function api(path: string, key: string | null, init: RequestInit = {}) {
  const res = await fetch(`${base}${path}`, {
    ...init, redirect: 'manual',
    headers: { ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}), ...init.headers },
  });
  const text = await res.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* html or empty */ }
  return { status: res.status, body, headers: res.headers };
}

const newWorkspace = async () => (await api('/api/workspace', null, { method: 'POST' })).body.key as string;

/** One JSON-RPC call to /mcp, like an AI does. */
async function mcp(key: string | null, method: string, params: unknown) {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: res.status, headers: res.headers, body: res.status === 200 ? await res.json() as any : await res.text() };
}
const tool = async (key: string, name: string, args: Record<string, unknown>) => {
  const r = await mcp(key, 'tools/call', { name, arguments: args });
  assert.equal(r.status, 200);
  const text = r.body.result.content[0].text as string;
  return { isError: !!r.body.result.isError, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};

/** Full OAuth sign-in of an AI, the way Claude does it, using the browser's existing key (or a new workspace). */
async function oauth(browserKey: string | null) {
  const meta = await api('/.well-known/oauth-authorization-server', null);
  assert.equal(meta.body.code_challenge_methods_supported[0], 'S256');
  const redirect = 'https://claude.ai/api/mcp/auth_callback';
  const reg = await api('/oauth/register', null, { method: 'POST', body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect] }) });
  assert.equal(reg.status, 201);
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: reg.body.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', resource: 'http://calque.test/mcp' });
  const page = await api(`/oauth/authorize?${q}`, null);
  assert.equal(page.status, 200);
  assert.match(page.body, /Claude veut utiliser Calque Studio/);
  const form = new URLSearchParams({ client_id: reg.body.client_id, redirect_uri: redirect, code_challenge: challenge, state: 'xyz', decision: 'allow', key: browserKey ?? '' });
  const sent = await api('/oauth/authorize', null, { method: 'POST', body: form.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(sent.status, 302);
  const back = new URL(sent.headers.get('location')!);
  assert.equal(back.origin + back.pathname, redirect);
  assert.equal(back.searchParams.get('state'), 'xyz');
  const tok = await api('/oauth/token', null, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: redirect, client_id: reg.body.client_id, code_verifier: verifier }).toString(),
  });
  assert.equal(tok.status, 200, JSON.stringify(tok.body));
  return { ...tok.body as { access_token: string; refresh_token: string }, clientId: reg.body.client_id as string };
}

const png = async (color: string) => { const c = createCanvas(32, 32); const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 32, 32); return c.encode('png'); };

test('an AI without a key is told where to sign in', { skip }, async () => {
  const r = await mcp(null, 'tools/list', {});
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate') ?? '', /resource_metadata="http:\/\/calque\.test\/\.well-known\/oauth-protected-resource\/mcp"/);
  const prm = await api('/.well-known/oauth-protected-resource/mcp', null);
  assert.equal(prm.body.resource, 'http://calque.test/mcp');
  assert.deepEqual(prm.body.authorization_servers, ['http://calque.test']);
  assert.equal((await mcp('cq_faux', 'tools/list', {})).status, 401);
});

test('two strangers cannot see or change each other’s projects, exports or images', { skip }, async () => {
  const a = await newWorkspace();
  const b = await newWorkspace();
  assert.ok(a && b && a !== b);

  // A works in the editor and through an AI connected with OAuth.
  const doc = (await api('/api/projects', a, { method: 'POST', body: JSON.stringify({ preset: 'instagram_post', name: 'Affiche de A' }) })).body;
  assert.match(doc.id, /^p_/);
  const ai = await oauth(a);
  const listed = await tool(ai.access_token, 'list_projects', {});
  assert.deepEqual(listed.json.map((p: any) => p.name), ['Affiche de A']);
  assert.match(listed.json[0].editorUrl, /^http:\/\/calque\.test\/\?open=cq_[\w-]+#\/p\/p_/);
  const created = await tool(ai.access_token, 'create_project', { name: 'Flyer de A par IA', format: 'instagram_post' });
  assert.ok(created.json.projectId);
  const exp = await tool(ai.access_token, 'export_design', { project_id: doc.id, force: true });
  const exportPath = new URL(exp.json.url).pathname;
  assert.match(exportPath, /^\/exports\/p_\w+-v0-1x-[0-9a-f]{32}\.png$/);
  const upload = (await api('/api/assets', a, { method: 'POST', body: new Uint8Array(await png('#ff0000')) })).body;
  assert.match(upload.src, /^\/assets\/[0-9a-f]{32}\.png$/);

  // B sees nothing of it, by listing, by id, through an AI, and cannot change or delete it.
  assert.deepEqual((await api('/api/projects', b)).body, []);
  assert.equal((await api(`/api/projects/${doc.id}`, b)).status, 404);
  assert.equal((await api(`/api/projects/${doc.id}/stak`, b)).status, 404);
  assert.equal((await api(`/api/projects/${doc.id}/ops`, b, { method: 'POST', body: JSON.stringify({ ops: [{ op: 'set_canvas', name: 'piraté' }] }) })).status, 404);
  assert.equal((await api(`/api/projects/${doc.id}/duplicate`, b, { method: 'POST' })).status, 404);
  assert.equal((await api(`/api/projects/${doc.id}`, b, { method: 'DELETE' })).status, 404);
  const aiB = await oauth(b);
  assert.deepEqual((await tool(aiB.access_token, 'list_projects', {})).json, []);
  for (const [name, args] of [
    ['get_project', { project_id: doc.id }], ['render_preview', { project_id: doc.id }], ['export_design', { project_id: doc.id, force: true }],
    ['batch_mutate_layers', { project_id: doc.id, operations: [{ op: 'set_canvas', name: 'piraté' }] }], ['delete_project', { project_id: doc.id }],
    ['duplicate_project', { project_id: doc.id }], ['undo', { project_id: doc.id }], ['export_stak', { project_id: doc.id }],
  ] as const) {
    const r = await tool(aiB.access_token, name, args);
    assert.ok(r.isError, `${name} must fail for B`);
    assert.match(r.text, /not found/i, `${name}: ${r.text}`);
  }

  // Guessing export names from the project id gives nothing; only the exact link works.
  for (const guess of [`${doc.id}-v0-1x.png`, `${doc.id}-v1-1x.png`, exportPath.slice(9).replace(/[0-9a-f]{4}\.png$/, '0000.png')]) {
    assert.equal((await api(`/exports/${guess}`, null)).status, 404, guess);
  }
  assert.equal((await fetch(`${base}${exportPath}`)).status, 200);
  // The same picture uploaded by B gets another name: B cannot find out that A has it.
  const uploadB = (await api('/api/assets', b, { method: 'POST', body: new Uint8Array(await png('#ff0000')) })).body;
  assert.notEqual(uploadB.src, upload.src);

  // A's work is untouched.
  const still = (await api('/api/projects', a)).body.map((p: any) => p.name).sort();
  assert.deepEqual(still, ['Affiche de A', 'Flyer de A par IA']);
  assert.equal((await api(`/api/projects/${doc.id}`, a)).body.doc.name, 'Affiche de A');
});

test('Max keeps his projects with his old password, and nobody else sees them', { skip }, async () => {
  const max = await api('/api/projects', 'ancien-mot-de-passe');
  assert.deepEqual(max.body.map((p: any) => p.id).sort(), ['p_maxancien1', 'p_maxancien2']);
  assert.equal((await api('/api/me', 'ancien-mot-de-passe')).body.owner, true);
  const stranger = await newWorkspace();
  assert.equal((await api('/api/projects/p_maxancien1', stranger)).status, 404);
  assert.equal((await api('/api/projects', 'mauvais-mot-de-passe')).status, 401);
  // Max connects an AI from his browser, which holds the old password: the AI lands in his workspace.
  const ai = await oauth('ancien-mot-de-passe');
  assert.deepEqual((await tool(ai.access_token, 'list_projects', {})).json.map((p: any) => p.id).sort(), ['p_maxancien1', 'p_maxancien2']);
});

test('a link from the AI opens the same workspace in the browser', { skip }, async () => {
  const ai = await oauth(null);
  const made = await tool(ai.access_token, 'create_project', { name: 'Vu dans le navigateur', format: 'instagram_post' });
  const link = new URL(made.json.editorUrl).searchParams.get('open')!;
  const opened = await api('/api/open', null, { method: 'POST', body: JSON.stringify({ link }) });
  assert.equal(opened.status, 200);
  assert.deepEqual((await api('/api/projects', opened.body.key)).body.map((p: any) => p.name), ['Vu dans le navigateur']);
  assert.equal((await api('/api/open', null, { method: 'POST', body: JSON.stringify({ link: 'cq_inventeinventeinvente' }) })).status, 404);
});

test('OAuth refuses foreign return addresses, wrong verifiers and reused codes', { skip }, async () => {
  assert.equal((await api('/oauth/register', null, { method: 'POST', body: JSON.stringify({ redirect_uris: ['javascript:alert(1)'] }) })).status, 400);
  assert.equal((await api('/oauth/register', null, { method: 'POST', body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) })).status, 400);
  const reg = (await api('/oauth/register', null, { method: 'POST', body: JSON.stringify({ client_name: '<script>x</script>', redirect_uris: ['https://ok.example/cb'] }) })).body;
  const challenge = createHash('sha256').update('v'.repeat(43)).digest('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'https://evil.example/cb', code_challenge: challenge, code_challenge_method: 'S256' });
  const bad = await api(`/oauth/authorize?${q}`, null);
  assert.equal(bad.status, 400);
  q.set('redirect_uri', 'https://ok.example/cb');
  const page = await api(`/oauth/authorize?${q}`, null);
  assert.doesNotMatch(page.body, /<script>x<\/script>/);
  const sent = await api('/oauth/authorize', null, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: reg.client_id, redirect_uri: 'https://ok.example/cb', code_challenge: challenge, decision: 'allow' }).toString() });
  const code = new URL(sent.headers.get('location')!).searchParams.get('code')!;
  const exchange = (verifier: string) => api('/oauth/token', null, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: 'https://ok.example/cb', client_id: reg.client_id, code_verifier: verifier }).toString() });
  assert.equal((await exchange('w'.repeat(43))).status, 400);
  // The code was spent by the failed attempt too.
  assert.equal((await exchange('v'.repeat(43))).status, 400);
  const denied = await api('/oauth/authorize', null, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: reg.client_id, redirect_uri: 'https://ok.example/cb', code_challenge: challenge, decision: 'deny' }).toString() });
  assert.equal(new URL(denied.headers.get('location')!).searchParams.get('error'), 'access_denied');
});

test('refresh tokens rotate', { skip }, async () => {
  const ai = await oauth(null);
  const refresh = (t: string) => api('/oauth/token', null, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t, client_id: ai.clientId }).toString() });
  const next = await refresh(ai.refresh_token);
  assert.equal(next.status, 200);
  assert.equal((await refresh(ai.refresh_token)).status, 400);
  assert.equal((await mcp(next.body.access_token, 'tools/list', {})).status, 200);
});

test('new tools stay inside their workspace: approval link, fonts, carousel, video, batch, mockups', { skip }, async () => {
  const a = await newWorkspace();
  const b = await newWorkspace();
  const ai = await oauth(a);
  const aiB = await oauth(b);
  const A = ai.access_token, B = aiB.access_token;
  const id = (await tool(A, 'create_project', { name: 'Test outils A', format: 'instagram_post' })).json.projectId;
  await tool(A, 'batch_mutate_layers', { project_id: id, operations: [
    { op: 'add', layer: { type: 'shape', id: 'sq', shape: 'rect', x: 100, y: 100, width: 300, height: 300, fill: { type: 'solid', color: '#e63946' }, animation: { enter: { effect: 'fade', start: 0, duration: 0.3 } } } },
  ] });

  // Approval link: the client (no key) comments; it lands in A's workspace, B cannot read it by project id.
  const share = await tool(A, 'share_for_review', { project_id: id });
  assert.ok(!share.isError, share.text);
  const link = new URL(share.json.url).pathname;
  assert.equal((await fetch(`${base}${link}`)).status, 200);
  const post = await fetch(`${base}${link}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ author: 'Client', text: 'Plus grand le logo', action: 'changes', version: '1' }) });
  assert.equal(post.status, 303);
  const rev = await tool(A, 'get_review', { project_id: id });
  assert.equal(rev.json.status, 'changes_requested');
  assert.equal(rev.json.comments[0].text, 'Plus grand le logo');
  assert.ok(!('sealed' in rev.json), 'the sealed key never leaves the server');
  assert.ok((await tool(B, 'get_review', { project_id: id })).isError, 'B has no link for A\'s project');
  const sealedOnDisk = sh(`select convert_from(data, 'utf8') from public.files where name like 'review-%.json'`, DB);
  assert.ok(!/cq_/.test(sealedOnDisk), 'the owner key is stored sealed, not in clear');
  assert.equal(sh(`select count(*) from public.files where name like 'reviewidx-${id}%'`, DB), '0', 'index name is not derived from the project id alone');
  // Every file the review wrote belongs to A's workspace.
  assert.equal(sh(`select count(distinct owner) from public.files where name like 'review%'`, DB), '1');

  // B cannot use A's new tools on A's project.
  for (const [name, args] of [
    ['export_video', { project_id: id, max_side: 320 }], ['create_mockup', { project_id: id, mockup: 'phone' }],
    ['batch_create', { project_id: id, rows: [{ values: { sq: { color: '#000000' } } }] }], ['share_for_review', { project_id: id }],
    ['add_element', { project_id: id, element: 'blob_soft', x: 0, y: 0, width: 100 }], ['add_qr_code', { project_id: id, data: 'x', x: 0, y: 0 }],
  ] as const) {
    const r = await tool(B, name, args);
    assert.ok(r.isError || /not found/i.test(JSON.stringify(r.json)), `${name} must fail for B: ${r.text.slice(0, 200)}`);
  }
  assert.deepEqual((await tool(B, 'list_projects', {})).json, []);

  // A's video and batch outputs get unguessable names; A's mockup and batch copies stay in A.
  const v = await tool(A, 'export_video', { project_id: id, max_side: 320 });
  assert.match(new URL(v.json.url).pathname, /-[0-9a-f]{32}\.mp4$/);
  await tool(A, 'create_mockup', { project_id: id, mockup: 'poster_wall' });
  const batch = await tool(A, 'batch_create', { project_id: id, rows: [{ name: 'rouge', values: { sq: { color: '#ff0000' } } }], export: true, scale: 0.25 });
  assert.match(new URL(batch.json.results[0].url).pathname, /-[0-9a-f]{32}\.png$/);
  assert.equal((await tool(A, 'list_projects', {})).json.length, 3);
  assert.deepEqual((await tool(B, 'list_projects', {})).json, []);
});

test('brand kits, print PDFs, other formats and templates stay inside their workspace', { skip }, async () => {
  const a = await newWorkspace();
  const b = await newWorkspace();
  const kit = { name: 'Nobody Corp', colors: { primary: '#0B6E4F', secondary: '#F2C14E' }, fonts: { title: { family: 'Anton', weight: 400 }, body: { family: 'Inter', weight: 400 } } };
  const saved = await tool(a, 'save_brand_kit', kit);
  assert.ok(!saved.isError, saved.text);
  assert.equal(saved.json.kit.id, 'nobody-corp');

  // B sees no kit, cannot read A's by its id, and can keep its own kit with the same name.
  assert.deepEqual((await tool(b, 'list_brand_kits', {})).json, []);
  assert.ok((await tool(b, 'get_brand_kit', { id: 'nobody-corp' })).isError);
  assert.ok((await tool(b, 'create_project', { name: 'B', format: 'instagram_post', brand: 'nobody-corp' })).isError);
  const own = await tool(b, 'save_brand_kit', { ...kit, colors: { primary: '#E10600' } });
  assert.ok(!own.isError, own.text);
  assert.equal((await tool(a, 'get_brand_kit', { id: 'nobody-corp' })).json.kit.colors.primary, '#0B6E4F');
  assert.equal((await tool(b, 'get_brand_kit', { id: 'nobody-corp' })).json.kit.colors.primary, '#E10600');
  // The kit file is never served by the public export route, and its name cannot be guessed.
  assert.equal((await api('/exports/brandkit-nobody-corp.json', null)).status, 404);
  assert.ok((await tool(b, 'delete_brand_kit', { id: 'nobody-corp' })).text);
  assert.equal((await tool(a, 'get_brand_kit', { id: 'nobody-corp' })).json.kit.colors.primary, '#0B6E4F');

  // A's project in other formats and as a print PDF: new projects and files of A only.
  const p = await tool(a, 'create_project', { name: 'Promo A', format: 'instagram_portrait', brand: 'nobody-corp' });
  await tool(a, 'batch_mutate_layers', { project_id: p.json.projectId, operations: [
    { op: 'add', layer: { type: 'text', id: 'title', role: 'title', text: 'Promo', x: 64, y: 96, width: 952, height: 200, fontSize: 120, fontFamily: 'Anton', fill: { type: 'solid', color: '#0B6E4F' } } },
  ] });
  const adapted = await tool(a, 'adapt_design', { project_id: p.json.projectId, formats: ['story'] });
  assert.ok(!adapted.isError, adapted.text);
  const storyId = adapted.json.created[0].projectId;
  assert.ok((await tool(b, 'get_project', { project_id: storyId })).isError);
  assert.equal((await api(`/api/projects/${storyId}`, b)).status, 404);
  const pdf = await tool(a, 'export_design', { project_id: p.json.projectId, format: 'pdf', width_mm: 148, force: true });
  assert.ok(!pdf.isError, pdf.text);
  assert.match(new URL(pdf.json.url).pathname, /^\/exports\/p_\w+-v\d+-print-[0-9a-f]{32}\.pdf$/);
  assert.ok((await tool(b, 'list_projects', {})).json.every((x: { name: string }) => !/Promo A/.test(x.name)));

  // A template opens in B's own workspace.
  const tpl = await tool(b, 'create_from_template', { template_id: 'fine_dining--ivory_card' });
  assert.ok(!tpl.isError, tpl.text);
  assert.ok((await tool(a, 'get_project', { project_id: tpl.json.projectId })).isError);
  // The home page lists every template without reading their photos from the database (13 December 2026:
  // reading them all at once saturated it), and a template with photos opens with the shipped images.
  const list = await api('/api/templates', b);
  assert.equal(list.status, 200);
  assert.ok(list.body.length >= 45 && list.body.every((t: { document: { layers: unknown[] } }) => t.document.layers.length));
  const burger = await tool(b, 'create_from_template', { template_id: 'fast_food--appetite_hero' });
  assert.ok(!burger.isError, burger.text);
  assert.ok(burger.json.layers.some((l: { id: string; fillIn?: boolean }) => l.id === 'burger' && l.fillIn));
});

test('the home screen pages and searches only its own workspace, without the undo history', { skip }, async () => {
  const a = await newWorkspace();
  const b = await newWorkspace();
  for (let i = 0; i < 30; i++) {
    await api('/api/projects', a, { method: 'POST', body: JSON.stringify({ preset: 'instagram_post', name: i % 10 === 0 ? `Soldes Nobody ${i}` : `Affiche ${i}` }) });
  }
  await api('/api/projects', b, { method: 'POST', body: JSON.stringify({ preset: 'instagram_post', name: 'Soldes chez B' }) });

  const first = await api('/api/projects?offset=0&limit=24', a);
  assert.equal(first.status, 200);
  assert.equal(first.body.total, 30);
  assert.equal(first.body.items.length, 24);
  assert.ok(first.body.items[0].doc.layers, 'each item carries its design for the thumbnail');
  assert.equal(first.body.items[0].doc.history, undefined);
  const rest = await api('/api/projects?offset=24&limit=24', a);
  assert.equal(rest.body.items.length, 6);
  const ids = new Set([...first.body.items, ...rest.body.items].map((p: { id: string }) => p.id));
  assert.equal(ids.size, 30, 'no design twice, none missing');

  const found = await api(`/api/projects?offset=0&limit=24&q=${encodeURIComponent('soldes')}`, a);
  assert.equal(found.body.total, 3);
  assert.ok(found.body.items.every((p: { name: string }) => p.name.startsWith('Soldes Nobody')), 'B is never found from A');
  const odd = await api(`/api/projects?offset=0&limit=24&q=${encodeURIComponent('100% "x" (a,b)*')}`, a);
  assert.equal(odd.status, 200);
  assert.equal(odd.body.total, 0);
  const past = await api('/api/projects?offset=40&limit=24', a);
  assert.equal(past.status, 200);
  assert.equal(past.body.items.length, 0);
  // The old full list is still there for the AI.
  assert.equal((await api('/api/projects', a)).body.length, 30);
});

