import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

process.env.STUDIO_DATA = await mkdtemp(join(tmpdir(), 'calque-test-'));
const { createRuntime } = await import('./runtime');
const { createApp } = await import('./app');
const { TEMPLATES_DIR } = await import('./paths');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');

// Pexels and Iconify are simulated: the suite runs offline and without an API key.
const realFetch = globalThis.fetch;
const pexelsCalls: { url: string; auth: string | null }[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith('https://api.iconify.design/search')) {
    return new Response(JSON.stringify({ icons: ['ph:phone-bold', 'lucide:phone', 'mdi:phone', 'tabler:phone'] }), { headers: { 'content-type': 'application/json' } });
  }
  const svg = /^https:\/\/api\.iconify\.design\/([a-z0-9-]+)\/([a-z0-9-]+)\.svg\?color=%23([0-9a-f]{6})$/.exec(url);
  if (svg) {
    if (svg[2] === 'nope') return new Response('404', { status: 404 });
    return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path fill="#${svg[3]}" d="M2 2h20v20H2z"/></svg>`, { headers: { 'content-type': 'image/svg+xml' } });
  }
  if (url.startsWith('https://api.pexels.com/')) {
    pexelsCalls.push({ url, auth: new Headers(init?.headers).get('authorization') });
    return new Response(JSON.stringify({ photos: [{ id: 42, width: 4000, height: 3000, url: 'https://www.pexels.com/photo/42/', alt: 'White sneaker', avg_color: '#E0E0E0',
      photographer: 'Jane Doe', photographer_url: 'https://www.pexels.com/@jane', src: { large2x: 'https://images.pexels.com/photos/42/sneaker.jpeg?w=1880', large: 'x', medium: 'https://images.pexels.com/photos/42/sneaker.jpeg?h=350' } }] }));
  }
  if (url.startsWith('https://api.unsplash.com/photos/')) {
    pexelsCalls.push({ url, auth: new Headers(init?.headers).get('authorization') });
    return new Response('{}');
  }
  if (url.startsWith('https://api.unsplash.com/search/photos')) {
    pexelsCalls.push({ url, auth: new Headers(init?.headers).get('authorization') });
    return new Response(JSON.stringify({ results: [{ id: 'Ab3x', width: 3000, height: 2000, color: '#D9C8B0', alt_description: 'red sneaker', description: null,
      urls: { regular: 'https://images.unsplash.com/photo-1?w=1080', small: 'https://images.unsplash.com/photo-1?w=400' },
      links: { html: 'https://unsplash.com/photos/Ab3x', download_location: 'https://api.unsplash.com/photos/Ab3x/download?ixid=1' },
      user: { name: 'Ann Lee', links: { html: 'https://unsplash.com/@ann' } } }] }));
  }
  if (url.startsWith('https://pixabay.com/api/')) {
    pexelsCalls.push({ url, auth: null });
    return new Response(JSON.stringify({ hits: [{ id: 7, pageURL: 'https://pixabay.com/photos/7/', tags: 'coffee, cup', webformatURL: 'https://cdn.pixabay.com/7_640.jpg',
      largeImageURL: 'https://pixabay.com/get/7_1280.jpg', imageWidth: 4000, imageHeight: 2667, user: 'Bob', user_id: 99 }] }));
  }
  if (url.startsWith('https://images.pexels.com/') || url.startsWith('https://images.unsplash.com/') || url.startsWith('https://pixabay.com/get/')) {
    const c = createCanvas(400, 300); const g = c.getContext('2d'); g.fillStyle = '#3a7bd5'; g.fillRect(0, 0, 400, 300);
    return new Response(new Uint8Array(await c.encode('jpeg')), { headers: { 'content-type': 'image/jpeg' } });
  }
  return realFetch(input as string, init);
}) as typeof fetch;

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
  // The transparent margins are auto-cropped, so sample relative to the (possibly trimmed) cut-out size.
  const px = (x: number, y: number) => { const k = createCanvas(cut.width, cut.height); const kg = k.getContext('2d'); kg.drawImage(cut, 0, 0); return kg.getImageData(x, y, 1, 1).data[3]; };
  assert.ok(px(Math.round(cut.width / 2), Math.round(cut.height / 2)) > 200, 'subject kept at the centre');
  assert.ok(px(0, 0) < 40 && px(cut.width - 1, cut.height - 1) < 40, 'background removed');
  if (r.trimmed) {
    // Trimming keeps the subject in place: the circle centre (150,100) must stay put after the box moved.
    const box = (await store.doc(id)).layers[0];
    assert.ok(box.type === 'image' && box.fit === 'fill');
    assert.ok(Math.abs(box.x + box.width / 2 - 150) < 12 && Math.abs(box.y + box.height / 2 - 100) < 12, 'subject centre preserved');
  }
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
  for (const id of ['01-youtube-miniature', '02-affiche-sport', '03-flyer-produit', '04-cover-tiktok', 'fast_food--appetite_hero']) assert.ok(list.some((t: { id: string }) => t.id === id), id);
  const promo = JSON.parse(text(await c.callTool({ name: 'list_templates', arguments: { niche: 'retail_promo' } })));
  assert.ok(promo.length >= 3 && promo.every((t: { niche: string }) => t.niche === 'retail_promo'));
  // The template's photos are already in the studio (as on the hosted one): no download.
  const tpl = JSON.parse(await readFile(join(TEMPLATES_DIR, '03-flyer-produit.stak'), 'utf8'));
  for (const a of tpl.assets) await rt.files.put('asset', a.src.slice('/assets/'.length), 'image/png', await createCanvas(a.width ?? 64, a.height ?? 64).encode('png'));
  const made = JSON.parse(text(await c.callTool({ name: 'create_from_template', arguments: { template_id: '03-flyer-produit', name: 'Ma promo' } })));
  const doc = await store.doc(made.projectId);
  assert.equal(doc.name, 'Ma promo');
  assert.deepEqual(doc.art, { niche: 'retail_promo', style: 'clean_shelf' });
  const img = doc.layers.find((l) => l.id === 'product');
  assert.ok(img?.type === 'image' && img.src.startsWith('/assets/') && img.originalSrc?.startsWith('/assets/') && img.fillIn);
  assert.ok(await rt.assets.has(img.src));
  assert.ok(made.layers.some((l: { id: string; fillIn?: boolean; role?: string }) => l.id === 'price' && l.fillIn && l.role === 'price'));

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


test('stock photos and icons: search, import, add, recolor, render, export, .stak', async () => {
  const c = await client();
  const noKey = await c.callTool({ name: 'search_stock_photos', arguments: { query: 'white sneaker' } });
  assert.ok(noKey.isError && /UNSPLASH_ACCESS_KEY.*PIXABAY_API_KEY.*PEXELS_API_KEY/.test(text(noKey)));
  process.env.PEXELS_API_KEY = 'test-key';
  try {
    const photos = JSON.parse(text(await c.callTool({ name: 'search_stock_photos', arguments: { query: 'white sneaker', orientation: 'landscape', count: 3 } })));
    assert.deepEqual(Object.keys(photos[0]).sort(), ['alt', 'avg_color', 'height', 'id', 'page_url', 'photographer', 'photographer_url', 'preview_url', 'source', 'url', 'width']);
    assert.equal(photos[0].source, 'pexels');
    assert.equal(pexelsCalls.at(-1)!.auth, 'test-key');
    assert.match(pexelsCalls.at(-1)!.url, /query=white\+sneaker&per_page=3&orientation=landscape/);
    const rest = await (await fetch(`${base}/api/stock-photos?q=sneaker&per_page=2`, { headers: { authorization: 'Bearer secret' } })).json();
    assert.equal(rest[0].photographer, 'Jane Doe');

    const img = JSON.parse(text(await c.callTool({ name: 'import_image', arguments: { url: photos[0].url } })));
    assert.ok(img.src.startsWith('/assets/') && img.width === 400);

    const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post' } }))).projectId;
    await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
      { op: 'set_canvas', background: { type: 'solid', color: '#ffffff' } },
      { op: 'add', layer: { type: 'image', id: 'photo', src: img.src, x: 0, y: 0, width: 400, height: 300 } },
    ] } });
    const icons = JSON.parse(text(await c.callTool({ name: 'search_icons', arguments: { query: 'phone', limit: 3 } })));
    assert.deepEqual(icons, ['lucide:phone', 'mdi:phone', 'tabler:phone']);
    const added = JSON.parse(text(await c.callTool({ name: 'add_icon', arguments: { project_id: id, icon_name: 'lucide:phone', x: 600, y: 600, size: 200, color: '#ff0000', id: 'tel' } })));
    assert.deepEqual(added.created, ['tel']);
    const bad = await c.callTool({ name: 'add_icon', arguments: { project_id: id, icon_name: 'mdi:nope', x: 0, y: 0 } });
    assert.ok(bad.isError && /not found/.test(text(bad)));

    const pixel = async () => {
      const prev = await c.callTool({ name: 'render_preview', arguments: { project_id: id, size: 1080 } });
      const png = Buffer.from((prev.content as { type: string; data?: string }[]).find((x) => x.type === 'image')!.data!, 'base64');
      const im = await loadImage(png);
      const k = createCanvas(im.width, im.height); const kg = k.getContext('2d'); kg.drawImage(im, 0, 0);
      return [...kg.getImageData(700, 700, 1, 1).data.slice(0, 3)];
    };
    assert.deepEqual(await pixel(), [255, 0, 0]);
    await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'update', id: 'tel', props: { color: '#00ff00' } }] } });
    assert.deepEqual(await pixel(), [0, 255, 0], 'recolor is visible immediately');

    // Unsplash first, then Pixabay, then Pexels; `provider` forces one; same normalized shape everywhere.
    process.env.PIXABAY_API_KEY = 'pix-key';
    process.env.UNSPLASH_ACCESS_KEY = 'uns-key';
    const un = JSON.parse(text(await c.callTool({ name: 'search_stock_photos', arguments: { query: 'sneaker', orientation: 'square', count: 2 } })));
    assert.equal(un[0].source, 'unsplash');
    assert.equal(pexelsCalls.at(-1)!.auth, 'Client-ID uns-key');
    assert.match(pexelsCalls.at(-1)!.url, /orientation=squarish/);
    assert.deepEqual([un[0].id, un[0].url, un[0].preview_url, un[0].photographer, un[0].avg_color, un[0].alt],
      ['Ab3x', 'https://images.unsplash.com/photo-1?w=1080', 'https://images.unsplash.com/photo-1?w=400', 'Ann Lee', '#D9C8B0', 'red sneaker']);
    const before = pexelsCalls.length;
    JSON.parse(text(await c.callTool({ name: 'import_image', arguments: { url: un[0].url } })));
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(pexelsCalls.slice(before).some((x) => x.url.startsWith('https://api.unsplash.com/photos/Ab3x/download') && x.auth === 'Client-ID uns-key'), 'Unsplash download tracked');
    const px = JSON.parse(text(await c.callTool({ name: 'search_stock_photos', arguments: { query: 'coffee', orientation: 'landscape', provider: 'pixabay' } })));
    assert.deepEqual([px[0].source, px[0].id, px[0].url, px[0].preview_url, px[0].alt, px[0].width, px[0].photographer],
      ['pixabay', '7', 'https://pixabay.com/get/7_1280.jpg', 'https://cdn.pixabay.com/7_640.jpg', 'coffee, cup', 4000, 'Bob']);
    assert.match(pexelsCalls.at(-1)!.url, /key=pix-key&q=coffee&image_type=photo&safesearch=true&per_page=6&orientation=horizontal/);
    const pxImg = JSON.parse(text(await c.callTool({ name: 'import_image', arguments: { url: px[0].url } })));
    assert.ok(pxImg.src.startsWith('/assets/'));
    delete process.env.UNSPLASH_ACCESS_KEY;
    const pick = JSON.parse(text(await c.callTool({ name: 'search_stock_photos', arguments: { query: 'coffee' } })));
    assert.equal(pick[0].source, 'pixabay', 'Pixabay before Pexels');
    const unset = await c.callTool({ name: 'search_stock_photos', arguments: { query: 'coffee', provider: 'unsplash' } });
    assert.ok(unset.isError && /UNSPLASH_ACCESS_KEY missing/.test(text(unset)));
    delete process.env.PIXABAY_API_KEY;

    const exp = JSON.parse(text(await c.callTool({ name: 'export_design', arguments: { project_id: id, format: 'png', scale: 2 } })));
    assert.equal(exp.errors, 0);
    assert.equal(exp.width, 2160);

    const svg = await fetch(`${base}/icons/lucide/phone/0000ff.svg`);
    assert.equal(svg.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
    assert.match(await svg.text(), /width="256" height="256".*fill="#0000ff"/s);

    const stak = JSON.parse(text(await c.callTool({ name: 'export_stak', arguments: { project_id: id } })));
    const back = JSON.parse(text(await c.callTool({ name: 'import_stak', arguments: { stak } })));
    assert.deepEqual((await store.doc(back.projectId)).layers, (await store.doc(id)).layers);
  } finally {
    delete process.env.PEXELS_API_KEY;
    delete process.env.PIXABAY_API_KEY;
    delete process.env.UNSPLASH_ACCESS_KEY;
  }
  await c.close();
});


test('render_preview draws a path shape inside its box with gradient, stroke and shadow', async () => {
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post' } }))).projectId;
  const r = JSON.parse(text(await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#ffffff' } },
    { op: 'add', layer: { type: 'shape', id: 'coeur', shape: 'path', x: 340, y: 340, width: 400, height: 400, rotation: 10, opacity: 0.9, blendMode: 'multiply',
      d: 'M50 88 C20 66 6 48 6 32 C6 18 17 8 30 8 C39 8 46 13 50 21 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 48 80 66 50 88 Z',
      fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#ff3d77' }, { offset: 1, color: '#c40000' }] },
      stroke: { color: '#000000', width: 6 }, shadow: { color: 'rgba(0,0,0,0.4)', blur: 20, x: 0, y: 10 } } },
  ] } })));
  assert.deepEqual(r.created, ['coeur']);
  const bad = await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'add', layer: { type: 'shape', shape: 'path', x: 0, y: 0, width: 9, height: 9 } }] } });
  assert.ok(bad.isError && /d is required/.test(text(bad)));
  const prev = await c.callTool({ name: 'render_preview', arguments: { project_id: id, size: 1080 } });
  const im = await loadImage(Buffer.from((prev.content as { type: string; data?: string }[]).find((x) => x.type === 'image')!.data!, 'base64'));
  const k = createCanvas(im.width, im.height); const kg = k.getContext('2d'); kg.drawImage(im, 0, 0);
  const at = (x: number, y: number) => [...kg.getImageData(x, y, 1, 1).data.slice(0, 3)];
  const mid = at(540, 560);
  assert.ok(mid[0] > 120 && mid[0] > 3 * mid[1] && mid[0] > 2 * mid[2], `heart is red inside: ${mid}`);
  if (process.env.SHOT) (await import('node:fs')).writeFileSync(process.env.SHOT, k.toBuffer('image/png'));
  assert.deepEqual(at(540, 200), [255, 255, 255], 'outside the box stays white');
  const stak = JSON.parse(text(await c.callTool({ name: 'export_stak', arguments: { project_id: id } })));
  const back = JSON.parse(text(await c.callTool({ name: 'import_stak', arguments: { stak } })));
  assert.deepEqual((await store.doc(back.projectId)).layers, (await store.doc(id)).layers);
  stak.document.layers[0].d = 'M0 0 Lx';
  const badStak = await c.callTool({ name: 'import_stak', arguments: { stak } });
  assert.ok(badStak.isError);
  await c.close();
});


const BAR = 'M10 10 H90 V90 H10 Z';
test('repro: a group of 3 paths + 2 texts toggles visibility without validation errors and draws its paths', async () => {
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post' } }))).projectId;
  const ok = (r: unknown) => { assert.ok(!(r as { isError?: boolean }).isError, text(r)); return JSON.parse(text(r)); };
  ok(await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#ffffff' } },
    { op: 'add', layer: { type: 'shape', id: 'Symbol_Left', shape: 'path', d: BAR, x: 100, y: 300, width: 200, height: 200, fill: { type: 'solid', color: '#ff0000' } } },
    { op: 'add', layer: { type: 'shape', id: 'Symbol_Core', shape: 'path', d: 'M50 0 L100 100 L0 100 Z', x: 440, y: 300, width: 200, height: 200, fill: { type: 'solid', color: '#00aa00' }, stroke: { color: '#003300', width: 4, lineJoin: 'miter' } } },
    { op: 'add', layer: { type: 'shape', id: 'Symbol_Right', shape: 'path', fillRule: 'evenodd', d: 'M0 0 H100 V100 H0 Z M30 30 H70 V70 H30 Z', x: 780, y: 300, width: 200, height: 200, fill: { type: 'solid', color: '#0000ff' } } },
    { op: 'add', layer: { type: 'text', id: 'Brand', text: 'MARQUE', x: 100, y: 120, width: 880, height: 140, fontSize: 110, fill: { type: 'solid', color: '#111111' } } },
    { op: 'add', layer: { type: 'text', id: 'Tagline', text: 'Depuis 2026', x: 100, y: 560, width: 880, height: 90, fontSize: 60, fill: { type: 'solid', color: '#111111' } } },
    { op: 'group', ids: ['Symbol_Left', 'Symbol_Core', 'Symbol_Right', 'Brand', 'Tagline'], groupId: 'logo' },
  ] } }));
  for (const props of [{ visible: false }, { visible: true }, { locked: true }, { locked: false }, { clip: false }, { rotation: 0, opacity: 1 }]) {
    ok(await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'update', id: 'logo', props }] } }));
  }
  ok(await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'move', id: 'logo', to: 'back' }, { op: 'duplicate', id: 'logo', newId: 'logo2', dx: 0, dy: 2000 }, { op: 'remove', id: 'logo2' }] } }));
  const rest = await fetch(`${base}/api/projects/${id}/ops`, { method: 'POST', headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ ops: [{ op: 'update', id: 'logo', props: { visible: false } }, { op: 'update', id: 'logo', props: { visible: true } }] }) });
  assert.equal(rest.status, 200);
  const prev = await c.callTool({ name: 'render_preview', arguments: { project_id: id, size: 1080 } });
  const im = await loadImage(Buffer.from((prev.content as { type: string; data?: string }[]).find((x) => x.type === 'image')!.data!, 'base64'));
  const k = createCanvas(im.width, im.height); const kg = k.getContext('2d'); kg.drawImage(im, 0, 0);
  const at = (x: number, y: number) => [...kg.getImageData(x, y, 1, 1).data.slice(0, 3)];
  assert.deepEqual(at(200, 400), [255, 0, 0], 'Symbol_Left drawn');
  assert.deepEqual(at(540, 450), [0, 170, 0], 'Symbol_Core drawn');
  assert.deepEqual(at(800, 400), [0, 0, 255], 'Symbol_Right drawn');
  assert.deepEqual(at(880, 400), [255, 255, 255], 'Symbol_Right hole (evenodd)');
  const issues = JSON.parse(text(prev)).issues as { code: string }[];
  assert.ok(!issues.some((i) => i.code === 'invisible_layer'), JSON.stringify(issues));
  const stak = JSON.parse(text(await c.callTool({ name: 'export_stak', arguments: { project_id: id } })));
  ok(await c.callTool({ name: 'import_stak', arguments: { stak } }));
  await c.close();
});

test('render_preview reports invisible_layer, also inside groups, but never on a deliberate clip mask', async () => {
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post' } }))).projectId;
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#ffffff' } },
    { op: 'add', layer: { type: 'shape', id: 'empty_path', shape: 'path', d: BAR, x: 100, y: 100, width: 200, height: 200, fill: null } },
    { op: 'add', layer: { type: 'shape', id: 'far_away', shape: 'path', d: BAR, x: 2000, y: 100, width: 200, height: 200, fill: { type: 'solid', color: '#ff0000' } } },
    { op: 'add', layer: { type: 'shape', id: 'ghost', x: 100, y: 400, width: 200, height: 200, opacity: 0 } },
    { op: 'add', layer: { type: 'shape', id: 'same_as_bg', x: 400, y: 400, width: 200, height: 200, fill: { type: 'solid', color: '#ffffff' } } },
    { op: 'add', layer: { type: 'shape', id: 'clear_fill', shape: 'ellipse', x: 700, y: 400, width: 200, height: 200, fill: { type: 'solid', color: 'rgba(255,0,0,0)' } } },
    { op: 'add', layer: { type: 'shape', id: 'ok_shape', x: 700, y: 100, width: 200, height: 200, fill: { type: 'solid', color: '#222222' } } },
    { op: 'add', layer: { type: 'icon', id: 'ok_icon', iconName: 'lucide:phone', color: '#ff0000', x: 900, y: 900, width: 60, height: 60 } },
    { op: 'add', layer: { type: 'shape', id: 'mask', shape: 'path', d: 'M50 0 L100 100 L0 100 Z', x: 100, y: 700, width: 300, height: 300, fill: null, stroke: null } },
    { op: 'add', layer: { type: 'shape', id: 'stripes', x: 100, y: 700, width: 300, height: 300, fill: { type: 'solid', color: '#ff8800' } } },
    { op: 'group', ids: ['mask', 'stripes'], groupId: 'crest', clip: true },
    { op: 'add', layer: { type: 'shape', id: 'inner_bad', shape: 'path', d: BAR, x: 500, y: 700, width: 100, height: 100, fill: null } },
    { op: 'add', layer: { type: 'shape', id: 'inner_ok', shape: 'path', d: BAR, x: 650, y: 700, width: 100, height: 100, fill: { type: 'solid', color: '#0000ff' } } },
    { op: 'group', ids: ['inner_bad', 'inner_ok'], groupId: 'pair' },
  ] } });
  const prev = await c.callTool({ name: 'render_preview', arguments: { project_id: id, size: 512 } });
  const found = (JSON.parse(text(prev)).issues as { code: string; layerId?: string; severity: string }[]).filter((i) => i.code === 'invisible_layer');
  assert.ok(found.every((i) => i.severity === 'error'));
  assert.deepEqual(found.map((i) => i.layerId).sort(), ['clear_fill', 'empty_path', 'far_away', 'ghost', 'inner_bad', 'same_as_bg']);
  await c.close();
});


test('blur, backdrop blur and background blur go through render_preview, export and .stak', async () => {
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post' } }))).projectId;
  const r = JSON.parse(text(await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#222222' } },
    { op: 'add', layer: { type: 'shape', id: 'glow', shape: 'ellipse', x: 300, y: 300, width: 400, height: 400, fill: { type: 'solid', color: '#ffcc00' }, blur: 40 } },
    { op: 'add', layer: { type: 'shape', id: 'bar', shape: 'rect', x: 120, y: 760, width: 840, height: 200, radius: 30, fill: { type: 'solid', color: 'rgba(255,255,255,0.2)' }, backdropBlur: 24 } },
    { op: 'add', layer: { type: 'text', id: 't', text: 'Lisible', x: 140, y: 800, width: 800, height: 120, fontSize: 90, fill: { type: 'solid', color: '#ffffff' } } },
  ] } })));
  assert.deepEqual(r.created, ['glow', 'bar', 't']);
  const prev = await c.callTool({ name: 'render_preview', arguments: { project_id: id, size: 512 } });
  assert.ok((prev.content as { type: string }[]).some((x) => x.type === 'image'));
  const exp = JSON.parse(text(await c.callTool({ name: 'export_design', arguments: { project_id: id, format: 'png' } })));
  assert.ok(exp.url);
  const stak = JSON.parse(text(await c.callTool({ name: 'export_stak', arguments: { project_id: id } })));
  const back = JSON.parse(text(await c.callTool({ name: 'import_stak', arguments: { stak } })));
  assert.deepEqual((await store.doc(back.projectId)).layers, (await store.doc(id)).layers);
  const glow = (await store.doc(id)).layers.find((l) => l.id === 'glow');
  assert.equal(glow && glow.blur, 40);
  await c.close();
});


test('mask_image: mask an image by a path / a layer, invert, clear (pixel-checked) and .stak round trip', async () => {
  const red = createCanvas(200, 200); { const g = red.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, 200, 200); }
  const asset = await rt.assets.save(await red.encode('png'));
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { width: 200, height: 200 } }))).projectId;
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#0000ff' } },
    { op: 'add', layer: { type: 'image', id: 'photo', src: asset.src, x: 0, y: 0, width: 200, height: 200 } },
  ] } });
  const pixel = async (x: number, y: number) => {
    const prev = await c.callTool({ name: 'render_preview', arguments: { project_id: id, size: 200 } });
    const im = await loadImage(Buffer.from((prev.content as { type: string; data?: string }[]).find((p) => p.type === 'image')!.data!, 'base64'));
    const k = createCanvas(im.width, im.height); const kg = k.getContext('2d'); kg.drawImage(im, 0, 0);
    return [...kg.getImageData(x, y, 1, 1).data.slice(0, 3)];
  };
  // Mask by a path: a diamond (its 0 0 100 100 bounds are stretched to the image box), so corners are cut.
  const r = JSON.parse(text(await c.callTool({ name: 'mask_image', arguments: { project_id: id, layer_id: 'photo', mode: 'path', d: 'M50 0 L100 50 L50 100 L0 50 Z' } })));
  assert.ok(r.paintMask.startsWith('/assets/'));
  assert.deepEqual(await pixel(100, 100), [255, 0, 0], 'diamond centre shows the photo');
  assert.deepEqual(await pixel(10, 10), [0, 0, 255], 'corner masked out (background)');
  // Invert → centre hidden, corners shown.
  await c.callTool({ name: 'mask_image', arguments: { project_id: id, layer_id: 'photo', mode: 'invert' } });
  assert.deepEqual(await pixel(10, 10), [255, 0, 0], 'after invert the corner shows');
  assert.deepEqual(await pixel(100, 100), [0, 0, 255]);
  // Clear → whole image back.
  const cl = JSON.parse(text(await c.callTool({ name: 'mask_image', arguments: { project_id: id, layer_id: 'photo', mode: 'clear' } })));
  assert.equal(cl.paintMask, null);
  assert.deepEqual(await pixel(50, 100), [255, 0, 0]);
  assert.deepEqual(await pixel(150, 100), [255, 0, 0]);
  // Mask by another layer's silhouette (a centered circle).
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'add', layer: { type: 'shape', id: 'disc', shape: 'ellipse', x: 60, y: 60, width: 80, height: 80, fill: { type: 'solid', color: '#000000' } } }] } });
  await c.callTool({ name: 'mask_image', arguments: { project_id: id, layer_id: 'photo', mode: 'shape', from_layer: 'disc' } });
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'remove', id: 'disc' }] } });
  assert.deepEqual(await pixel(100, 100), [255, 0, 0], 'inside the disc the photo shows');
  assert.deepEqual(await pixel(10, 10), [0, 0, 255], 'outside the disc masked');
  // Errors + round trip.
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'add', layer: { type: 'text', id: 'txt', text: 'x', x: 0, y: 0, width: 80, height: 40, fontSize: 20 } }] } });
  const bad = await c.callTool({ name: 'mask_image', arguments: { project_id: id, layer_id: 'txt', mode: 'shape', from_layer: 'photo' } });
  assert.ok(bad.isError && /not a top-level image/.test(text(bad)));
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'remove', id: 'txt' }] } });
  const paintMask = (await store.doc(id)).layers.find((l) => l.id === 'photo')!;
  assert.ok(paintMask.type === 'image' && paintMask.paintMask);
  const stak = JSON.parse(text(await c.callTool({ name: 'export_stak', arguments: { project_id: id } })));
  assert.ok(stak.assets.some((a: { src: string }) => a.src === (paintMask.type === 'image' ? paintMask.paintMask : '')), 'the mask asset is in the .stak');
  const back = JSON.parse(text(await c.callTool({ name: 'import_stak', arguments: { stak } })));
  assert.deepEqual((await store.doc(back.projectId)).layers, (await store.doc(id)).layers);
  await c.close();
});


test('duplicate_project copies everything; delete_project removes it', async () => {
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post', name: 'Orig' } }))).projectId;
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'add', layer: { type: 'text', id: 'h', text: 'Hi', x: 40, y: 40, width: 400, height: 120, fontSize: 80 } },
  ] } });
  const dup = JSON.parse(text(await c.callTool({ name: 'duplicate_project', arguments: { project_id: id, name: 'Copie' } })));
  assert.ok(dup.projectId && dup.projectId !== id);
  const copy = await store.doc(dup.projectId);
  assert.equal(copy.name, 'Copie');
  assert.deepEqual(copy.layers, (await store.doc(id)).layers);
  const del = JSON.parse(text(await c.callTool({ name: 'delete_project', arguments: { project_id: dup.projectId } })));
  assert.equal(del.deleted, dup.projectId);
  const gone = await c.callTool({ name: 'get_project', arguments: { project_id: dup.projectId } });
  assert.ok(gone.isError);
  await c.close();
});

test('render_preview collision detector reports text_over_subject, text_on_border and clipped', async () => {
  const c = await client();
  const id = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'instagram_post' } }))).projectId;
  // An opaque subject marked as a cut-out (originalSrc set).
  const sub = createCanvas(300, 300); const sg = sub.getContext('2d'); sg.fillStyle = '#c83232'; sg.fillRect(0, 0, 300, 300);
  const subj = await rt.assets.save(await sub.encode('png'));
  const r = JSON.parse(text(await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    // subject, then a title ON TOP of it → text_over_subject
    { op: 'add', layer: { type: 'image', id: 'subject', src: subj.src, originalSrc: subj.src, x: 390, y: 390, width: 300, height: 300 } },
    { op: 'add', layer: { type: 'text', id: 'onface', text: 'HERO', x: 410, y: 470, width: 260, height: 140, fontSize: 110, fill: { type: 'solid', color: '#ffffff' } } },
    // a frame (stroke, no fill) with a title straddling its left edge → text_on_border
    { op: 'add', layer: { type: 'shape', id: 'frame', shape: 'rect', fill: null, stroke: { color: '#000000', width: 20 }, x: 120, y: 80, width: 840, height: 240 } },
    { op: 'add', layer: { type: 'text', id: 'onborder', text: 'AB', x: 40, y: 150, width: 240, height: 110, fontSize: 90, align: 'left', fill: { type: 'solid', color: '#000000' } } },
    // a shape running off the canvas → clipped
    { op: 'add', layer: { type: 'shape', id: 'off', shape: 'rect', fill: { type: 'solid', color: '#2277ff' }, x: -60, y: 860, width: 200, height: 160 } },
  ] } })));
  const codes = r.issues.map((i: { code: string }) => i.code);
  assert.ok(codes.includes('text_over_subject'), codes.join());
  assert.ok(codes.includes('text_on_border'), codes.join());
  assert.ok(codes.includes('clipped'), codes.join());
  await c.close();
});

test('extract_palette returns dominant colours and a WCAG-safe text colour', async () => {
  const c = await client();
  const cv = createCanvas(200, 200); const g = cv.getContext('2d');
  g.fillStyle = '#1a3a8f'; g.fillRect(0, 0, 200, 200); // deep blue dominant
  g.fillStyle = '#ffcc00'; g.fillRect(0, 0, 60, 60);   // yellow accent
  const a = await rt.assets.save(await cv.encode('png'));
  const p = JSON.parse(text(await c.callTool({ name: 'extract_palette', arguments: { src: a.src } })));
  assert.ok(Array.isArray(p.colors) && p.colors.length >= 2 && p.colors.length <= 5, JSON.stringify(p));
  assert.ok(p.colors.every((h: string) => /^#[0-9a-f]{6}$/.test(h)), JSON.stringify(p.colors));
  assert.equal(p.textColor, '#ffffff'); // white reads on deep blue
  assert.ok(p.textColorContrast >= 4.5, `contrast ${p.textColorContrast}`);
  await c.close();
});

test('analyze_image finds the busy region and a calm band', async () => {
  const c = await client();
  // Busy detail crammed into the top; the bottom half is empty.
  const cv = createCanvas(200, 200); const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 200, 200);
  g.fillStyle = '#000000'; for (let x = 0; x < 200; x += 8) g.fillRect(x, 10, 4, 70);
  const a = await rt.assets.save(await cv.encode('png'));
  const r = JSON.parse(text(await c.callTool({ name: 'analyze_image', arguments: { src: a.src } })));
  assert.equal(r.width, 200); assert.equal(r.height, 200);
  assert.ok(r.regionOfInterest.y < 0.5, JSON.stringify(r.regionOfInterest)); // ROI is up top
  assert.ok(r.calmZones.bottom > r.calmZones.top, JSON.stringify(r.calmZones)); // bottom is calmer
  assert.ok(['top', 'bottom', 'left', 'right', 'center'].includes(r.calmest));
  await c.close();
});

test('design rules: instructions carry the summary, guidelines filter by format, export refuses errors', async () => {
  const c = await client();
  assert.match(c.getInstructions() ?? '', /Calque: design rules/);
  const g = text(await c.callTool({ name: 'get_design_guidelines', arguments: { format: 'flyer_a5' } }));
  assert.match(g, /Principles of the great designers/);
  assert.match(g, /## Format: flyer_a5/);
  assert.match(g, /Flyer Playbook: choose the job before the layout/);
  const flyer = text(await c.callTool({ name: 'get_design_guidelines', arguments: {
    kind: 'flyer', objective: 'event', channel: 'whatsapp', density: 'standard',
    market_level: 'youth_street', region: 'Haiti', language: 'ht', direction: 'ltr',
    platform: 'whatsapp', payment: 'MonCash',
  } }));
  assert.match(flyer, /Objective: event/);
  assert.match(flyer, /Channel: whatsapp/);
  assert.match(flyer, /Market level: youth_street/);
  assert.match(flyer, /Local and international codes/);
  assert.doesNotMatch(flyer, /Objective: menu/);

  const created = JSON.parse(text(await c.callTool({ name: 'create_project', arguments: { format: 'youtube_thumbnail', name: 'Gate' } })));
  const id = created.projectId;
  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#101010' } },
    { op: 'add', layer: { type: 'text', id: 'title', text: 'NOIR', x: 80, y: 80, width: 700, height: 300, fontSize: 140, fill: { type: 'solid', color: '#202020' } } },
  ] } });
  const refused = JSON.parse(text(await c.callTool({ name: 'export_design', arguments: { project_id: id } })));
  assert.equal(refused.exported, false);
  assert.ok(refused.issues.some((i: { code: string }) => i.code === 'low_contrast'));
  const forced = JSON.parse(text(await c.callTool({ name: 'export_design', arguments: { project_id: id, force: true } })));
  assert.equal(forced.forced, true);
  assert.match(forced.url, /\/exports\//);

  await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'apply_text_style', id: 'title', style: 'youtube_yellow' }] } });
  const small = JSON.parse(text(await c.callTool({ name: 'export_design', arguments: { project_id: id, scale: 0.4 } })));
  assert.equal(small.exported, false);
  assert.ok(small.issues.some((i: { code: string }) => i.code === 'thumb_export'));
});

test('measure_text works without a height and lists get_skill_rules', async () => {
  const c = await client();
  const tools = (await c.listTools()).tools.map((t) => t.name);
  assert.ok(tools.includes('get_skill_rules'));
  const r = await c.callTool({ name: 'measure_text', arguments: { text: 'Chwa entèlijan pou teknoloji w!', font_family: 'Montserrat', font_size: 36, width: 400 } });
  assert.ok(!r.isError, text(r));
  const m = JSON.parse(text(r));
  assert.equal(m.fits, true);
  assert.ok(m.lines.length >= 2 && m.contentHeight > 0, JSON.stringify(m));
  await c.close();
});
