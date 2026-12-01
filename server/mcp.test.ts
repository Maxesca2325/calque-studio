import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

process.env.STUDIO_DATA = await mkdtemp(join(tmpdir(), 'calque-test-'));
const { createRuntime } = await import('./runtime');
const { createApp } = await import('./app');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');

let server: Server;
let base = '';
const rt = createRuntime({ STUDIO_STORAGE: 'file', STUDIO_TOKEN: 'secret', PUBLIC_URL: 'http://test' });
const store = rt.store;

before(async () => {
  server = createApp(rt);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await store.flush?.();
  await rm(process.env.STUDIO_DATA!, { recursive: true, force: true });
});

async function client() {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { authorization: 'Bearer secret' } },
  }));
  return c;
}

const text = (r: unknown) => ((r as { content: unknown }).content as { type: string; text?: string }[]).find((c) => c.type === 'text')!.text!;

test('rejects requests without the token', async () => {
  const r = await fetch(`${base}/api/projects`);
  assert.equal(r.status, 401);
});

test('agent creates, lints, fixes and exports a thumbnail', async () => {
  const c = await client();
  const tools = (await c.listTools()).tools.map((t) => t.name);
  for (const n of ['create_project', 'batch_mutate_layers', 'render_preview', 'measure_text', 'export_design']) {
    assert.ok(tools.includes(n), n);
  }

  const created = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'youtube_thumbnail', name: 'Test' } })));
  const id = created.projectId;
  assert.match(created.editorUrl, /#\/p\/p_/);

  // Deliberately bad draft: dark text on dark background, sitting on the duration badge.
  const bad = JSON.parse(text(await c.callTool({
    name: 'batch_mutate_layers',
    arguments: {
      project_id: id,
      operations: [
        { op: 'set_canvas', background: { type: 'solid', color: '#101010' } },
        { op: 'add', layer: { type: 'text', id: 'title', text: 'NE FAIS PAS ÇA', x: 1000, y: 640, width: 260, height: 70, fontSize: 60, fill: { type: 'solid', color: '#202020' } } },
      ],
    },
  })));
  const codes = bad.issues.map((i: { code: string }) => i.code);
  assert.ok(codes.includes('low_contrast'), codes.join());
  assert.ok(codes.includes('unsafe_zone'), codes.join());

  const fixed = JSON.parse(text(await c.callTool({
    name: 'batch_mutate_layers',
    arguments: {
      project_id: id,
      base_version: bad.version,
      operations: [
        { op: 'update', id: 'title', props: { x: 80, y: 80, width: 700, height: 300, fontSize: 140 } },
        { op: 'apply_text_style', id: 'title', style: 'youtube_yellow' },
      ],
    },
  })));
  assert.equal(fixed.errors, 0, JSON.stringify(fixed.issues));

  const preview = await c.callTool({ name: 'render_preview', arguments: { project_id: id, size: 512, guides: true } });
  const img = (preview.content as { type: string; mimeType?: string; data?: string }[]).find((x) => x.type === 'image');
  assert.equal(img?.mimeType, 'image/png');
  assert.ok(Buffer.from(img!.data!, 'base64').length > 1000);

  const stale = await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, base_version: 0, operations: [{ op: 'remove', id: 'title' }] } });
  assert.equal(stale.isError, true);
  assert.match(text(stale), /Version conflict/);

  const exp = JSON.parse(text(await c.callTool({ name: 'export_design', arguments: { project_id: id, format: 'jpeg' } })));
  assert.equal(exp.width, 1280);
  await c.close();
});

test('editor REST: ops, undo shared with the agent, live events', async () => {
  const h = { authorization: 'Bearer secret', 'content-type': 'application/json' };
  const doc = await (await fetch(`${base}/api/projects`, { method: 'POST', headers: h, body: JSON.stringify({ preset: 'instagram_post' }) })).json();

  const events: { commit: { origin: string } | null }[] = [];
  const ctrl = new AbortController();
  const es = await fetch(`${base}/api/projects/${doc.id}/events?token=secret`, { signal: ctrl.signal });
  const reader = es.body!.getReader();
  const pump = (async () => {
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += new TextDecoder().decode(value);
        for (const chunk of buf.split('\n\n').slice(0, -1)) if (chunk.startsWith('data: ')) events.push(JSON.parse(chunk.slice(6)));
        buf = buf.split('\n\n').pop()!;
      }
    } catch { /* aborted */ }
  })();

  const r = await fetch(`${base}/api/projects/${doc.id}/ops`, {
    method: 'POST', headers: h,
    body: JSON.stringify({ ops: [{ op: 'add', layer: { type: 'shape', id: 's', x: 0, y: 0, width: 10, height: 10 } }] }),
  });
  assert.equal(r.status, 200);
  const bad = await fetch(`${base}/api/projects/${doc.id}/ops`, {
    method: 'POST', headers: h, body: JSON.stringify({ ops: [{ op: 'remove', id: 'nope' }] }),
  });
  assert.equal(bad.status, 422);

  const c = await client();
  await c.callTool({ name: 'undo', arguments: { project_id: doc.id } });
  await c.close();
  const state = await (await fetch(`${base}/api/projects/${doc.id}`, { headers: h })).json();
  assert.equal(state.doc.layers.length, 0);
  assert.equal(state.canRedo, true);

  await new Promise((res) => setTimeout(res, 100));
  ctrl.abort();
  await pump;
  assert.deepEqual(events.map((e) => e.commit?.origin ?? null), [null, 'user', 'agent']);
});

test('static files cannot escape their folder', async () => {
  const r = await fetch(`${base}/fonts/..%2F..%2Fpackage.json`);
  assert.notEqual(r.status, 200);
});

const hasModel = existsSync(join(process.env.STUDIO_MODELS ?? join(tmpdir(), 'calque-models'), 'isnet-general-use.onnx'));
test('remove_background cuts out, keeps the original and restores it', { skip: !hasModel && 'model not downloaded (set STUDIO_MODELS)' }, async () => {
  const cv = createCanvas(300, 200);
  const g = cv.getContext('2d');
  g.fillStyle = '#3a7bd5'; g.fillRect(0, 0, 300, 200);
  g.fillStyle = '#ffd400'; g.beginPath(); g.arc(150, 100, 60, 0, Math.PI * 2); g.fill();
  const asset = await rt.assets.save(await cv.encode('png'));
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post' } }))).projectId;
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'add', layer: { type: 'image', id: 'p', src: asset.src, x: 0, y: 0, width: 300, height: 200 } },
  ] } });
  const r = JSON.parse(text(await c.callTool({ name: 'remove_background', arguments: { project_id: id, layer_id: 'p' } })));
  assert.notEqual(r.src, asset.src);
  assert.equal(r.originalSrc, asset.src);
  const cut = await loadImage((await rt.files.get('asset', r.src.slice('/assets/'.length)))!.data);
  const px = (x: number, y: number) => { const k = createCanvas(cut.width, cut.height); const kg = k.getContext('2d'); kg.drawImage(cut, 0, 0); return kg.getImageData(x, y, 1, 1).data[3]; };
  assert.ok(px(150, 100) > 200, 'subject kept');
  assert.ok(px(5, 5) < 40, 'background removed');
  await c.callTool({ name: 'remove_background', arguments: { project_id: id, layer_id: 'p', restore: true } });
  const l = (await store.doc(id)).layers[0];
  assert.ok(l.type === 'image' && l.src === asset.src && l.originalSrc === null);
  await c.close();
});

test('get_safe_zones gives the forbidden zones and the texts inside them', async () => {
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'tiktok_cover' } }))).projectId;
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'add', layer: { type: 'text', id: 'low', text: 'Hi', x: 100, y: 1700, width: 600, height: 120 } },
    { op: 'add', layer: { type: 'text', id: 'ok', text: 'Hi', x: 100, y: 800, width: 600, height: 120 } },
  ] } });
  const z = JSON.parse(text(await c.callTool({ name: 'get_safe_zones', arguments: { project_id: id } })));
  assert.deepEqual(z.safeArea, { x: 64, y: 64, width: 952, height: 1792 });
  assert.equal(z.forbiddenZones.length, 3);
  const caption = z.forbiddenZones.find((f: { label: string }) => f.label === 'Légende');
  assert.deepEqual([caption.x, caption.y, caption.width, caption.height, caption.textInside], [0, 1620, 1080, 300, ['low']]);
  await c.close();
});

test('templates, .stak export/import and duplicate keep the whole design', async () => {
  const c = await client();
  const list = JSON.parse(text(await c.callTool({ name: 'list_templates', arguments: {} })));
  assert.deepEqual(list.map((t: { id: string }) => t.id), ['01-youtube-miniature', '02-affiche-sport', '03-flyer-produit', '04-cover-tiktok']);
  const made = JSON.parse(text(await c.callTool({ name: 'create_from_template', arguments: { template_id: '03-flyer-produit', name: 'Ma promo' } })));
  const doc = await store.doc(made.projectId);
  assert.equal(doc.name, 'Ma promo');
  const img = doc.layers.find((l) => l.id === 'produit');
  assert.ok(img?.type === 'image' && img.src.startsWith('/assets/') && img.originalSrc?.startsWith('/assets/'));
  assert.ok(await rt.assets.has(img.src));
  assert.ok(doc.layers.some((l) => l.type === 'group' && l.id === 'badge-offre'));

  const stak = JSON.parse(text(await c.callTool({ name: 'export_stak', arguments: { project_id: made.projectId } })));
  assert.equal(stak.format, 'calque.stak');
  assert.ok(stak.assets.some((a: { src: string; url: string }) => a.src === img.src && a.url === `http://test${img.src}`));
  assert.ok(stak.fonts.some((f: { family: string }) => f.family === 'Inter'));
  const back = JSON.parse(text(await c.callTool({ name: 'import_stak', arguments: { stak, name: 'Réimport' } })));
  const re = await store.doc(back.projectId);
  assert.deepEqual(re.layers, doc.layers);
  assert.deepEqual(re.canvas, doc.canvas);

  const bad = await fetch(`${base}/api/projects/import`, { method: 'POST', headers: { authorization: 'Bearer secret', 'content-type': 'application/json' }, body: JSON.stringify({ format: 'nope' }) });
  assert.equal(bad.status, 422);
  assert.match((await bad.json()).error.message, /Invalid \.stak/);
  const dup = await (await fetch(`${base}/api/projects/${made.projectId}/duplicate`, { method: 'POST', headers: { authorization: 'Bearer secret' } })).json();
  assert.equal(dup.name, 'Ma promo (copie)');
  assert.deepEqual(dup.layers, doc.layers);
  const missing = await c.callTool({ name: 'create_from_template', arguments: { template_id: 'nope' } });
  assert.ok(missing.isError && /Unknown template/.test(text(missing)));
  await c.close();
});
