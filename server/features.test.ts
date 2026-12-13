// Brand kits, blurry photos, one design in every format, print PDF.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { applyOps, type Operation } from '../core/ops';
import { SCHEMA_VERSION, type Document } from '../core/schema';
import { applyBrand, brandIssues, BrandKit } from '../core/brand';
import { recompose, contentArea } from '../core/recompose';
import { getCanvasPreset } from '../core/presets';
import { layerBounds } from '../core/geometry';
import { Assets } from './assets';
import { LocalFiles } from './files';
import { BrandStore } from './brands';
import { analyze, imageSoftness, useAssets } from './renderer';
import { KNOWN_FONTS } from './fonts';
import { measureText, fittedSize } from './mcpFormats';
import { renderPdf, withBleed } from './pdf';

let assets: Assets;
let files: LocalFiles;
let small = '';
let sharp = '';
let soft = '';
let logo = '';

/** A photo-like picture with fine detail (stripes, dots, text-like marks). */
function detailed(w: number, h: number) {
  const c = createCanvas(w, h);
  const x = c.getContext('2d');
  x.fillStyle = '#8a7f72'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) {
    x.fillStyle = `hsl(${(i * 37) % 360},60%,${30 + (i % 5) * 10}%)`;
    x.fillRect((i * 97) % w, (i * 53) % h, 2 + (i % 4), 2 + ((i * 3) % 5));
  }
  x.strokeStyle = '#1b1b1b';
  for (let y = 0; y < h; y += 7) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y + 3); x.stroke(); }
  return c;
}

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'calque-feat-'));
  files = new LocalFiles({ asset: join(dir, 'a'), export: join(dir, 'e') });
  assets = new Assets(files);
  useAssets(assets);
  small = (await assets.save(await detailed(400, 400).encode('png'))).src;
  sharp = (await assets.save(await detailed(900, 900).encode('png'))).src;
  // The same picture made at a quarter of the size then enlarged: enough pixels, no real detail.
  const tiny = detailed(900, 900);
  const q = createCanvas(225, 225); q.getContext('2d').drawImage(tiny, 0, 0, 225, 225);
  const up = createCanvas(900, 900); up.getContext('2d').drawImage(q, 0, 0, 900, 900);
  soft = (await assets.save(await up.encode('png'))).src;
  const lc = createCanvas(400, 160);
  const lx = lc.getContext('2d');
  lx.fillStyle = '#e4002b'; lx.fillRect(0, 0, 160, 160);
  lx.fillStyle = '#111111'; lx.fillRect(180, 40, 200, 80);
  logo = (await assets.save(await lc.encode('png'))).src;
});

const blank = (preset: string, width: number, height: number, bg = '#ffffff'): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 'p', name: 'Test', preset,
  canvas: { width, height, background: { type: 'solid', color: bg } },
  layers: [], version: 0, createdAt: '', updatedAt: '',
});
const codes = async (doc: Document) => (await analyze(doc)).issues.map((i) => `${i.severity}:${i.code}`);
const img = (id: string, src: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}): Operation =>
  ({ op: 'add', layer: { type: 'image', id, src, x, y, width: w, height: h, ...extra } });
const txt = (id: string, text: string, x: number, y: number, w: number, h: number, size: number, extra: Record<string, unknown> = {}): Operation =>
  ({ op: 'add', layer: { type: 'text', id, text, x, y, width: w, height: h, fontSize: size, fontFamily: 'Montserrat', fontWeight: 800, align: 'left', fill: { type: 'solid', color: '#111111' }, ...extra } });

// ------------------------------------------------------------------ blurry photos

test('a photo enlarged 1.5 times is an error that blocks the export', async () => {
  const doc = applyOps(blank('instagram_post', 1080, 1080), [img('joueur', small, 100, 100, 600, 600)]).doc;
  const c = await codes(doc);
  assert.ok(c.includes('error:image_blurry'), c.join());
});

test('a photo enlarged 1.3 times is a warning, at its size nothing', async () => {
  const warn = applyOps(blank('instagram_post', 1080, 1080), [img('photo', small, 100, 100, 520, 520)]).doc;
  assert.ok((await codes(warn)).includes('warning:image_upscaled'));
  const ok = applyOps(blank('instagram_post', 1080, 1080), [img('photo', sharp, 100, 100, 800, 800)]).doc;
  const c = await codes(ok);
  assert.ok(!c.some((x) => /image_(blurry|upscaled|soft)/.test(x)), c.join());
});

test('a background image too small for the canvas is reported', async () => {
  const doc = blank('story', 1080, 1920);
  doc.canvas.background = { type: 'image', src: small, dim: 0, blur: 0 };
  assert.ok((await codes(doc)).includes('error:image_blurry'));
});

test('a photo that has the pixels but no detail (already enlarged) is soft', async () => {
  assert.ok((imageSoftness(sharp, null) ?? 0) > 2.2, `sharp ${imageSoftness(sharp, null)}`);
  assert.ok((imageSoftness(soft, null) ?? 9) < 2.2, `soft ${imageSoftness(soft, null)}`);
  const doc = applyOps(blank('instagram_post', 1080, 1080), [img('photo', soft, 90, 90, 900, 900)]).doc;
  assert.ok((await codes(doc)).includes('warning:image_soft'));
});

test('print flyer: under 200 dpi is an error, a placeholder photo is a fill-in', async () => {
  const doc = applyOps(blank('flyer_a5', 1748, 2480), [img('photo', small, 0, 0, 1748, 1300), img('mapic', small, 200, 1500, 400, 400, { fillIn: true })]).doc;
  const c = await codes(doc);
  assert.ok(c.includes('error:print_blurry'), c.join());
  assert.ok(c.includes('hint:fill_in_photo'), c.join());
});

// ------------------------------------------------------------------ brand kits

const kit: BrandKit = BrandKit.parse({
  id: 'nobody-corp', name: 'Nobody Corp',
  logo: null,
  colors: { primary: '#E4002B', accent: '#FFC400', dark: '#111111', light: '#FFFFFF' },
  fonts: { title: { family: 'Anton', weight: 400 }, body: { family: 'Inter', weight: 400 } },
});

test('brand kits are saved, listed, read back and deleted', async () => {
  const store = new BrandStore(files);
  await store.save({ ...kit, logo: { src: logo } });
  assert.equal((await store.list()).map((k) => k.id).join(), 'nobody-corp');
  assert.equal((await store.get('nobody-corp')).colors.primary, '#E4002B');
  await store.remove('nobody-corp');
  assert.equal((await store.list()).length, 0);
});

test('applying a kit changes fonts and colours, keeps contrast and places the logo in a free corner', async () => {
  const k = { ...kit, logo: { src: logo, width: 400, height: 160 } };
  const doc = applyOps(blank('instagram_post', 1080, 1080, '#F3EEE6'), [
    { op: 'add', layer: { type: 'shape', id: 'band', shape: 'rect', x: 0, y: 820, width: 1080, height: 260, fill: { type: 'solid', color: '#1F6FEB' } } },
    txt('title', 'Grande vente', 64, 200, 900, 200, 120, { fontFamily: 'Playfair Display', fontWeight: 700, fill: { type: 'solid', color: '#1F6FEB' } }),
    txt('info', 'Livraison partout', 64, 880, 700, 80, 40, { fontFamily: 'Poppins', fontWeight: 400, fill: { type: 'solid', color: '#FFFFFF' } }),
  ]).doc;
  const before = brandIssues(doc, k).map((i) => i.code);
  assert.deepEqual(before.sort(), ['brand_color', 'brand_font', 'brand_logo_missing']);
  const { ops } = applyBrand(doc, k, { fontWeights: KNOWN_FONTS });
  const after = applyOps(doc, ops).doc;
  const t = after.layers.find((l) => l.id === 'title')!;
  const i = after.layers.find((l) => l.id === 'info')!;
  const band = after.layers.find((l) => l.id === 'band')!;
  assert.ok(t.type === 'text' && t.fontFamily === 'Anton');
  assert.ok(i.type === 'text' && i.fontFamily === 'Inter');
  assert.ok(band.type === 'shape' && band.fill?.type === 'solid' && band.fill.color.toLowerCase() === '#e4002b');
  const logoLayer = after.layers.find((l) => l.role === 'logo');
  assert.ok(logoLayer, 'logo added');
  assert.deepEqual(brandIssues(after, k), []);
  const c = await codes(after);
  assert.ok(!c.some((x) => x.startsWith('error:')), c.join());
});

// ------------------------------------------------------------------ one design, every format

function poster() {
  return applyOps(blank('instagram_post', 1080, 1080, '#0E1012'), [
    { op: 'add', layer: { type: 'shape', id: 'footer', shape: 'rect', x: 0, y: 940, width: 1080, height: 140, fill: { type: 'solid', color: '#D91E2A' } } },
    img('athlete', sharp, 520, 260, 560, 820, { originalSrc: sharp, fit: 'fill' }),
    txt('kicker', 'SAMEDI 14 JUIN', 64, 96, 420, 50, 36, { fill: { type: 'solid', color: '#F2F2F0' } }),
    txt('title', 'GRANDE FINALE', 64, 170, 520, 260, 110, { fontFamily: 'Anton', fontWeight: 400, fill: { type: 'solid', color: '#F2F2F0' } }),
    { op: 'add', layer: { type: 'shape', id: 'pill', shape: 'rect', x: 64, y: 760, width: 360, height: 88, radius: 44, fill: { type: 'solid', color: '#F2F2F0' } } },
    txt('cta', 'Réserve ta place', 64, 760, 360, 88, 34, { align: 'center', fill: { type: 'solid', color: '#0E1012' } }),
    txt('lieu', 'Parc Levelt, Port-au-Prince', 64, 975, 700, 70, 34, { fontWeight: 700, fill: { type: 'solid', color: '#FFFFFF' } }),
  ]).doc;
}

for (const format of ['story', 'whatsapp_status', 'youtube_thumbnail', 'linkedin_post', 'flyer_a5', 'instagram_portrait']) {
  test(`adapt to ${format}: recomposed, nothing outside, nothing under the platform UI`, async () => {
    const src = poster();
    const r = recompose(src, { preset: format }, { measure: measureText, fitted: fittedSize });
    const p = getCanvasPreset(format)!;
    const doc: Document = { ...src, preset: format, canvas: r.canvas, layers: r.layers };
    assert.equal(doc.canvas.width, p.width);
    // The pill and its label move together.
    const pill = doc.layers.find((l) => l.id === 'pill')!, cta = doc.layers.find((l) => l.id === 'cta')!;
    assert.ok(Math.abs(pill.x - cta.x) < 1 && Math.abs(pill.y - cta.y) < 1, `pill ${pill.x},${pill.y} cta ${cta.x},${cta.y}`);
    // The footer band stays a full-width band on the bottom edge, with the place on it.
    const band = doc.layers.find((l) => l.id === 'footer')!;
    assert.ok(band.width >= p.width - 1 && band.y + band.height >= p.height - 1);
    const lieu = layerBounds(doc.layers.find((l) => l.id === 'lieu')!);
    assert.ok(lieu.y >= band.y - 1 && lieu.y + lieu.height <= band.y + band.height + 1, 'place stays on the band');
    // Texts inside the content area of the format.
    const area = contentArea(p, p.width, p.height);
    for (const id of ['kicker', 'title']) {
      const b = layerBounds(doc.layers.find((l) => l.id === id)!);
      assert.ok(b.x >= area.x - 1 && b.x + b.width <= area.x + area.width + 1 && b.y >= area.y - 1, `${id} in content area (${JSON.stringify(b)})`);
    }
    const c = await codes(doc);
    for (const bad of ['error:unsafe_zone', 'error:out_of_canvas', 'error:text_overflow', 'warning:text_overlap']) assert.ok(!c.includes(bad), `${format}: ${c.join()}`);
  });
}

test('a cut-out that bled off the bottom still does in a story', () => {
  const r = recompose(poster(), { preset: 'story' }, { measure: measureText, fitted: fittedSize });
  const a = r.layers.find((l) => l.id === 'athlete')!;
  assert.equal(r.mode, 'stack');
  assert.ok(a.y + a.height >= 1920 - 1, `athlete bottom ${a.y + a.height}`);
});

// ------------------------------------------------------------------ print PDF

test('bleed: backgrounds and edge photos grow past the cut, the rest only moves', () => {
  const doc = applyOps(blank('flyer_a5', 1748, 2480), [
    { op: 'add', layer: { type: 'shape', id: 'bg', shape: 'rect', x: 0, y: 0, width: 1748, height: 1200, fill: { type: 'solid', color: '#222222' } } },
    txt('t', 'Titre', 200, 300, 800, 200, 120),
  ]).doc;
  const b = withBleed(doc, 35);
  const bg = b.layers.find((l) => l.id === 'bg')!, t = b.layers.find((l) => l.id === 't')!;
  assert.deepEqual([bg.x, bg.y, bg.width, bg.height], [0, 0, 1748 + 70, 1200 + 35]);
  assert.deepEqual([t.x, t.y, t.width], [235, 335, 800]);
  assert.equal(b.canvas.width, 1818);
});

test('the print PDF has its trim and bleed boxes, crop marks and a 300 dpi image', async () => {
  const doc = applyOps(blank('flyer_a5', 1748, 2480, '#F4EFE6'), [txt('t', 'Ouverture', 118, 200, 1200, 260, 180)]).doc;
  const pdf = await renderPdf(doc, assets, {});
  const s = pdf.buffer.toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/TrimBox \[42\.52\d* 42\.52\d* 462\.04\d* 637\.79\d*\]|\/TrimBox \[42\.5\d+ 42\.5\d+ 46\d\.\d+ 63\d\.\d+\]/);
  assert.match(s, /\/BleedBox/);
  assert.match(s, /\/Filter \/DCTDecode/);
  assert.equal(pdf.dpi, 300);
  assert.deepEqual(pdf.trim, { widthMm: 148, heightMm: 210 });
  // xref offsets point at their objects.
  const xref = s.slice(s.lastIndexOf('xref'));
  const offs = [...xref.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
  offs.forEach((o, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, o), `object ${i + 1} at ${o}`));
});
