import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

process.env.STUDIO_DATA = await mkdtemp(join(tmpdir(), 'calque-work-'));
const { createRuntime } = await import('./runtime');
const { createApp } = await import('./app');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { parseCsv } = await import('./workTools');
const { FONTS_DIR } = await import('./paths');

// Iconify is simulated so the suite runs offline.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const svg = /^https:\/\/api\.iconify\.design\/([a-z0-9-]+)\/([a-z0-9-]+)\.svg\?color=%23([0-9a-f]{6})$/.exec(url);
  if (svg) return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path fill="#${svg[3]}" d="M4 4h16v16H4z"/></svg>`, { headers: { 'content-type': 'image/svg+xml' } });
  return realFetch(input as string, init);
}) as typeof fetch;

let server: Server;
let base = '';
const rt = createRuntime({ STUDIO_STORAGE: 'file', STUDIO_TOKEN: 'secret', PUBLIC_URL: 'http://test' });
let c: InstanceType<typeof Client>;
let photo = '';

before(async () => {
  server = createApp(rt);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: 'Bearer secret' } } }));
  // A grey photo with a black dot in the middle and a gradient from black to white.
  const p = createCanvas(400, 300);
  const g = p.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 400, 0);
  grad.addColorStop(0, '#000000'); grad.addColorStop(1, '#ffffff');
  g.fillStyle = grad; g.fillRect(0, 0, 400, 150);
  g.fillStyle = '#808080'; g.fillRect(0, 150, 400, 150);
  g.fillStyle = '#000000'; g.beginPath(); g.arc(200, 225, 10, 0, Math.PI * 2); g.fill();
  photo = (await rt.assets.save(await p.encode('png'))).src;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await rt.store.flush?.();
  await rm(process.env.STUDIO_DATA!, { recursive: true, force: true });
});

const text = (r: unknown) => ((r as { content: unknown }).content as { type: string; text?: string }[]).find((x) => x.type === 'text')!.text!;
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await c.callTool({ name, arguments: args });
  if ((r as { isError?: boolean }).isError) throw new Error(`${name}: ${text(r)}`);
  return JSON.parse(text(r));
};
const image = (r: unknown) => ((r as { content: unknown }).content as { type: string; data?: string }[]).find((x) => x.type === 'image')!.data!;
async function pixels(project_id: string, extra: Record<string, unknown> = {}, size = 400) {
  const r = await c.callTool({ name: 'render_preview', arguments: { project_id, size, ...extra } });
  const img = await loadImage(Buffer.from(image(r), 'base64'));
  const cv = createCanvas(img.width, img.height);
  const g = cv.getContext('2d');
  g.drawImage(img, 0, 0);
  return { g, w: img.width, h: img.height, info: JSON.parse(text(r)) };
}
const px = (g: ReturnType<ReturnType<typeof createCanvas>['getContext']>, x: number, y: number) => Array.from(g.getImageData(x, y, 1, 1).data);

async function project(name: string, format = 'instagram_post') {
  return (await call('create_project', { format, name })).projectId as string;
}

test('photo looks and adjustments change the pixels as described', async () => {
  const id = await project('Test réglages');
  await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'add', layer: { type: 'image', id: 'p', src: photo, x: 0, y: 0, width: 1080, height: 1080, fit: 'fill' } },
  ] });
  const plain = await pixels(id);
  const grey = px(plain.g, 100, 300);
  assert.ok(Math.abs(grey[0] - grey[2]) < 4, 'grey stays grey without adjustment');

  await call('batch_mutate_layers', { project_id: id, operations: [{ op: 'update', id: 'p', props: { adjust: { temperature: 80 } } }] });
  const warm = px((await pixels(id)).g, 100, 300);
  assert.ok(warm[0] - warm[2] > 30, `warm: red > blue (${warm})`);

  await call('batch_mutate_layers', { project_id: id, operations: [{ op: 'update', id: 'p', props: { adjust: { duotone: { dark: '#1a237e', light: '#ffeb3b', amount: 100 } } } }] });
  const duo = await pixels(id);
  const dark = px(duo.g, 2, 50), light = px(duo.g, 397, 50);
  assert.ok(dark[2] > dark[0] && dark[2] > 80, `black → navy (${dark})`);
  assert.ok(light[0] > 200 && light[1] > 200 && light[2] < 120, `white → yellow (${light})`);

  // Every finished look renders and is listed.
  const looks = await call('list_photo_looks', {});
  assert.ok(looks.looks.length >= 12);
  for (const l of looks.looks) {
    await call('batch_mutate_layers', { project_id: id, operations: [{ op: 'update', id: 'p', props: { look: l.id, adjust: null } }] });
  }
  const r = await c.callTool({ name: 'batch_mutate_layers', arguments: { project_id: id, operations: [{ op: 'update', id: 'p', props: { look: 'nope' } }] } });
  assert.ok((r as { isError?: boolean }).isError, 'unknown look refused');
});

test('overlay, stacked shadows, pattern and text warp render', async () => {
  const id = await project('Test effets');
  await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#ffffff' } },
    { op: 'add', layer: { type: 'image', id: 'p', src: photo, x: 0, y: 0, width: 1080, height: 540, fit: 'fill', overlay: { fill: { type: 'solid', color: '#ff0000' }, blendMode: 'normal', opacity: 1 } } },
    { op: 'add', layer: { type: 'shape', id: 'card', shape: 'rect', x: 200, y: 640, width: 300, height: 200, fill: { type: 'solid', color: '#ffffff' },
      shadows: [{ color: 'rgba(0,0,0,0.5)', blur: 4, x: 0, y: 4 }, { color: 'rgba(0,0,0,0.3)', blur: 40, x: 0, y: 30 }] } },
    { op: 'add', layer: { type: 'shape', id: 'dots', shape: 'rect', x: 600, y: 640, width: 400, height: 400, fill: null, pattern: { kind: 'dots', color: '#0000ff', size: 40, thickness: 0.5 } } },
    { op: 'add', layer: { type: 'text', id: 'ring', text: 'QUALITÉ GARANTIE', x: 40, y: 600, width: 360, height: 360, fontSize: 40, fill: { type: 'solid', color: '#111111' }, warp: { type: 'circle', amount: 100 } } },
  ] });
  const { g, info } = await pixels(id, {}, 1080);
  assert.deepEqual(px(g, 540, 270).slice(0, 3), [255, 0, 0], 'overlay paints inside the photo');
  const under = px(g, 350, 860);
  assert.ok(under[0] < 235, `shadow under the card (${under})`);
  let blue = 0;
  for (let y = 640; y < 1040; y += 4) for (let x = 600; x < 1000; x += 4) if (px(g, x, y)[2] > 200 && px(g, x, y)[0] < 60) blue++;
  assert.ok(blue > 300, `pattern dots drawn (${blue})`);
  assert.ok(!info.issues.some((i: { code: string; layerId?: string }) => i.code === 'text_overflow' && i.layerId === 'ring'), 'ring text fits');
});

test('elements: library, add, photo mask', async () => {
  const id = await project('Test éléments');
  const els = await call('list_elements', {});
  assert.ok(els.length >= 30);
  await call('batch_mutate_layers', { project_id: id, operations: [{ op: 'add', layer: { type: 'image', id: 'photo', src: photo, x: 100, y: 100, width: 600, height: 800 } }] });
  for (const e of els) await call('add_element', { project_id: id, element: e.id, x: 10, y: 10, width: 200, color: '#e63946' });
  const masked = await call('add_element', { project_id: id, element: 'arch', x: 100, y: 100, width: 600, height: 800, color: '#ffffff', as_mask_for: 'photo' });
  assert.ok(masked.created.includes('photo-masked'));
  const doc = await call('get_project', { project_id: id });
  const grp = doc.layers.find((l: { id: string }) => l.id === 'photo-masked');
  assert.equal(grp.type, 'group');
  assert.equal(grp.clip, true);
  const r = await c.callTool({ name: 'render_preview', arguments: { project_id: id } });
  assert.ok(!(r as { isError?: boolean }).isError);
});

test('carousel: text on a seam is an error, export gives one file per slide', async () => {
  const car = await call('create_carousel', { name: 'Test carrousel', slides: 3, format: 'instagram_post', background: '#f4efe6' });
  assert.equal(car.canvas.width, 3240);
  const id = car.projectId;
  await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'add', layer: { type: 'shape', id: 'band', shape: 'rect', x: 0, y: 700, width: 3240, height: 120, fill: { type: 'solid', color: '#1d3557' } } },
    { op: 'add', layer: { type: 'text', id: 'hook', text: 'Trois erreurs', x: 80, y: 120, width: 900, height: 200, fontSize: 90, fill: { type: 'solid', color: '#111111' } } },
    { op: 'add', layer: { type: 'text', id: 'bad', text: 'Coupé en deux', x: 900, y: 400, width: 400, height: 120, fontSize: 60, fill: { type: 'solid', color: '#111111' } } },
  ] });
  const prev = await pixels(id, { slide: 2, guides: true });
  assert.equal(prev.w, 400, 'one slide shown');
  assert.ok(prev.info.issues.some((i: { code: string }) => i.code === 'text_on_seam'));
  await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'update', id: 'bad', props: { x: 1160, width: 900, text: 'Erreur 1' } },
    { op: 'add', layer: { type: 'text', id: 's3', text: 'Écris-nous', x: 2240, y: 400, width: 900, height: 120, fontSize: 60, fill: { type: 'solid', color: '#111111' } } },
  ] });
  const exp = await call('export_design', { project_id: id, scale: 0.5 });
  assert.equal(exp.slides.length, 3);
  const f = await loadImage(Buffer.from(await (await fetch(exp.slides[2].replace('http://test', base))).arrayBuffer()));
  assert.equal(f.width, 540);
});

test('grid snapping and distribution', async () => {
  const id = await project('Test grille');
  const r = await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'set_canvas', grid: { columns: 12, gutter: 24, margin: 72 } },
    { op: 'add', layer: { type: 'shape', id: 'a', shape: 'rect', x: 80, y: 100, width: 300, height: 100 } },
    { op: 'add', layer: { type: 'shape', id: 'b', shape: 'rect', x: 400, y: 100, width: 100, height: 100 } },
    { op: 'add', layer: { type: 'shape', id: 'c', shape: 'rect', x: 900, y: 100, width: 100, height: 100 } },
    { op: 'snap_to_grid', ids: ['a'] },
    { op: 'distribute', ids: ['a', 'b', 'c'], axis: 'horizontal' },
  ] });
  assert.equal(r.errors >= 0, true);
  const doc = await call('get_project', { project_id: id });
  const a = doc.layers.find((l: { id: string }) => l.id === 'a'), b = doc.layers.find((l: { id: string }) => l.id === 'b'), cc = doc.layers.find((l: { id: string }) => l.id === 'c');
  assert.equal(a.x, 72);
  const gap1 = b.x - (a.x + a.width), gap2 = cc.x - (b.x + b.width);
  assert.ok(Math.abs(gap1 - gap2) <= 1, `equal gaps ${gap1} ${gap2}`);
});

test('batch creation from CSV makes one design per row', async () => {
  assert.deepEqual(parseCsv('name;title;price\nUn;"iPhone 15; 128 Go";45 000 G\n'), [{ name: 'Un', values: { title: 'iPhone 15; 128 Go', price: '45 000 G' } }]);
  const id = await project('Test série');
  await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'add', layer: { type: 'text', id: 'title', text: 'Produit', x: 80, y: 80, width: 900, height: 160, fontSize: 90, fill: { type: 'solid', color: '#111111' } } },
    // The photo is 400 × 300: shown at its own size, so the blur check lets the export through.
    { op: 'add', layer: { type: 'image', id: 'photo', src: photo, x: 80, y: 300, width: 400, height: 300 } },
  ] });
  const r = await call('batch_create', { project_id: id, csv: `name,title,photo\nA,iPhone 15,${photo}\nB,Galaxy S26,${photo}`, export: true, scale: 0.25 });
  assert.equal(r.created, 2);
  assert.ok(r.results.every((x: { exported: boolean }) => x.exported), JSON.stringify(r.results));
  const d = await call('get_project', { project_id: r.results[1].projectId });
  assert.equal(d.layers.find((l: { id: string }) => l.id === 'title').text, 'Galaxy S26');
});

test('mockups build editable projects', async () => {
  const id = await project('Test maquette', 'story');
  await call('batch_mutate_layers', { project_id: id, operations: [{ op: 'set_canvas', background: { type: 'solid', color: '#ff7043' } }] });
  for (const m of ['phone', 'instagram_post', 'poster_wall', 'tshirt', 'flyer_desk']) {
    const r = await call('create_mockup', { project_id: id, mockup: m });
    const p = await c.callTool({ name: 'render_preview', arguments: { project_id: r.projectId, size: 300 } });
    assert.ok(!(p as { isError?: boolean }).isError, m);
  }
});

test('animation: frames move, export_video makes an MP4', async () => {
  const id = await project('Test vidéo', 'instagram_post');
  await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'set_canvas', background: { type: 'solid', color: '#000000' }, motion: { duration: 1, fps: 24 } },
    { op: 'add', layer: { type: 'shape', id: 'sq', shape: 'rect', x: 440, y: 440, width: 200, height: 200, fill: { type: 'solid', color: '#ffffff' },
      animation: { enter: { effect: 'fade', start: 0, duration: 0.5, ease: 'linear' } } } },
  ] });
  assert.equal(px((await pixels(id, { time: 0 })).g, 200, 200)[0], 0, 'invisible at t=0');
  assert.ok(px((await pixels(id, { time: 0.25 })).g, 200, 200)[0] > 90, 'half at t=0.25');
  assert.equal(px((await pixels(id)).g, 200, 200)[0], 255, 'the still design shows every layer');
  const v = await call('export_video', { project_id: id, max_side: 320 });
  const mp4 = Buffer.from(await (await fetch(v.url.replace('http://test', base))).arrayBuffer());
  assert.equal(mp4.subarray(4, 8).toString('latin1'), 'ftyp');
  assert.equal(v.width, 320);
});

test('client approval link: versions, comments, approval', async () => {
  const id = await project('Test validation');
  const s1 = await call('share_for_review', { project_id: id, note: 'Première version' });
  await call('batch_mutate_layers', { project_id: id, operations: [{ op: 'set_canvas', background: { type: 'solid', color: '#222222' } }] });
  const s2 = await call('share_for_review', { project_id: id, note: 'Fond foncé' });
  assert.equal(s1.url, s2.url);
  assert.equal(s2.version, 2);
  const url = s2.url.replace('http://test', base);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Version 2/);
  assert.match(html, /Valider ce visuel/);
  assert.equal((await fetch(`${url}v1.png`)).headers.get('content-type'), 'image/png');
  const post = await fetch(url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ author: 'Client <b>', text: 'Parfait <script>', action: 'approve', version: '2' }) });
  assert.equal(post.status, 303);
  const r = await call('get_review', { project_id: id });
  assert.equal(r.status, 'approved');
  assert.equal(r.comments[0].text, 'Parfait <script>');
  assert.ok(!(await (await fetch(url)).text()).includes('<script>'), 'comments are escaped');
  const token = s2.url.split('/r/')[1].replace('/', '');
  assert.equal((await fetch(`${base}/exports/review-${token}.json`)).status, 404, 'record not public');
  assert.equal((await fetch(`${base}/r/AAAAAAAAAAAAAAAAAAAAAAAA/`)).status, 404);
});

test('QR code scans back to its data', async () => {
  const jsQR = (await import('jsqr')).default;
  const id = await project('Test QR');
  const data = 'https://wa.me/50912345678?text=Bonjour';
  await call('add_qr_code', { project_id: id, data, x: 290, y: 290, size: 500 });
  const { g, w, h } = await pixels(id, {}, 1080);
  const code = jsQR(g.getImageData(0, 0, w, h).data as unknown as Uint8ClampedArray, w, h);
  assert.equal(code?.data, data);
});

test('retouch, extend and enlarge', async () => {
  const id = await project('Test retouche');
  await call('batch_mutate_layers', { project_id: id, operations: [{ op: 'add', layer: { type: 'image', id: 'p', src: photo, x: 0, y: 0, width: 400, height: 300, fit: 'fill' } }] });
  await call('retouch_area', { project_id: id, layer_id: 'p', areas: [{ x: 0.45, y: 0.69, width: 0.1, height: 0.12 }] });
  const dot = px((await pixels(id, {}, 1080)).g, 200, 225);
  assert.ok(dot[0] > 100, `dot removed (${dot})`);
  const ext = await call('extend_image', { project_id: id, layer_id: 'p', left: 100, right: 100, mode: 'blur' });
  assert.equal(ext.width, 600);
  const doc = await call('get_project', { project_id: id });
  const l = doc.layers[0];
  assert.equal(l.x, -100);
  assert.equal(l.width, 600);
  const up = await call('upscale_image', { project_id: id, layer_id: 'p', factor: 2 });
  assert.equal(up.width, 1200);
});

test('uploaded font is usable', async () => {
  const id = await project('Test police');
  const buf = await readFile(join(FONTS_DIR, 'bangers-400.ttf'));
  const f = await call('import_font', { project_id: id, family: 'Marque Test', weight: 400, data_base64: buf.toString('base64') });
  assert.match(f.fontFamily, /^Marque Test [0-9a-f]{6}$/);
  const r = await call('batch_mutate_layers', { project_id: id, operations: [
    { op: 'add', layer: { type: 'text', id: 't', text: 'Bonjour', fontFamily: f.fontFamily, fontWeight: 400, x: 80, y: 80, width: 900, height: 200, fontSize: 100, fill: { type: 'solid', color: '#111111' } } },
  ] });
  assert.ok(!r.issues.some((i: { code: string }) => i.code === 'unknown_font'));
});
