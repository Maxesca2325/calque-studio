import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, OpError } from './ops';
import { SCHEMA_VERSION, type Document } from './schema';
import { contrastRatio, parseColor } from './color';
import { hitTest, laidOutChildren, layerBounds } from './geometry';
import { GroupLayer } from './schema';

const blank = (): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 'p', name: 'p', preset: 'youtube_thumbnail',
  canvas: { width: 1280, height: 720, background: { type: 'solid', color: '#000000' } },
  layers: [], version: 0, createdAt: '', updatedAt: '',
});

test('add fills defaults and readable ids', () => {
  const r = applyOps(blank(), [
    { op: 'add', layer: { type: 'text', x: 0, y: 0, width: 100, height: 50 } },
    { op: 'add', layer: { type: 'text', id: 'title', text: 'Hi', x: 0, y: 0, width: 100, height: 50 } },
  ]);
  assert.deepEqual(r.created, ['text-1', 'title']);
  const t = r.doc.layers[0];
  assert.equal(t.type === 'text' && t.fontFamily, 'Montserrat');
});

test('a failing op leaves the document untouched (atomic)', () => {
  const doc = blank();
  assert.throws(
    () => applyOps(doc, [
      { op: 'add', layer: { type: 'shape', id: 'a', x: 0, y: 0, width: 10, height: 10 } },
      { op: 'update', id: 'missing', props: { x: 1 } },
    ]),
    (e: unknown) => e instanceof OpError && e.index === 1,
  );
  assert.equal(doc.layers.length, 0);
});

test('invalid values are rejected with the field path', () => {
  assert.throws(
    () => applyOps(blank(), [{ op: 'add', layer: { type: 'shape', x: 0, y: 0, width: 10, height: 10, opacity: 4 } }]),
    /opacity/,
  );
});

test('text style presets scale with font size', () => {
  const r = applyOps(blank(), [
    { op: 'add', style: 'youtube_impact', layer: { type: 'text', id: 't', x: 0, y: 0, width: 600, height: 200, fontSize: 200 } },
  ]);
  const t = r.doc.layers[0];
  assert.ok(t.type === 'text');
  assert.equal(t.fontFamily, 'Anton');
  assert.equal(t.strokes[0].width, 12);
});

test('move, duplicate, align', () => {
  let d = applyOps(blank(), [
    { op: 'add', layer: { type: 'shape', id: 'a', x: 0, y: 0, width: 100, height: 100 } },
    { op: 'add', layer: { type: 'shape', id: 'b', x: 0, y: 0, width: 100, height: 100 } },
    { op: 'move', id: 'b', to: 'back' },
    { op: 'duplicate', id: 'a', newId: 'c', dx: 10, dy: 10 },
    { op: 'align', ids: ['a'], to: 'safe_area', horizontal: 'right', vertical: 'bottom' },
  ]).doc;
  assert.deepEqual(d.layers.map((l) => l.id), ['b', 'a', 'c']);
  const a = d.layers[1];
  assert.equal(a.x + a.width, 1280 - 48);
  assert.equal(a.y + a.height, 720 - 48);
  d = applyOps(d, [{ op: 'remove', id: 'c' }]).doc;
  assert.equal(d.layers.length, 2);
});

test('id and type are immutable', () => {
  const d = applyOps(blank(), [{ op: 'add', layer: { type: 'shape', id: 'a', x: 0, y: 0, width: 1, height: 1 } }]).doc;
  assert.throws(() => applyOps(d, [{ op: 'update', id: 'a', props: { type: 'text' } }]), /type cannot change/);
});

test('contrast ratio matches WCAG', () => {
  assert.equal(Math.round(contrastRatio(parseColor('#000'), parseColor('#fff'))), 21);
  assert.ok(Math.abs(contrastRatio(parseColor('#777777'), parseColor('#ffffff')) - 4.48) < 0.02);
});

test('rotated hit testing and bounds', () => {
  const d = applyOps(blank(), [{ op: 'add', layer: { type: 'shape', id: 'r', x: 100, y: 100, width: 200, height: 20, rotation: 90 } }]).doc;
  assert.equal(hitTest(d, 200, 30)?.id, 'r');
  assert.equal(hitTest(d, 120, 110), undefined);
  const b = layerBounds(d.layers[0]);
  assert.equal(Math.round(b.height), 200);
});

test('group and ungroup keep positions, order and unique ids', () => {
  const r = applyOps(blank(), [
    { op: 'add', layer: { type: 'shape', id: 'bg', x: 0, y: 0, width: 50, height: 50 } },
    { op: 'add', layer: { type: 'shape', id: 'a', x: 100, y: 200, width: 50, height: 40 } },
    { op: 'add', layer: { type: 'text', id: 'b', text: 'Hi', x: 180, y: 220, width: 100, height: 60 } },
    { op: 'group', ids: ['b', 'a'], groupId: 'g' },
  ]);
  assert.deepEqual(r.doc.layers.map((l) => l.id), ['bg', 'g']);
  const g = r.doc.layers[1];
  assert.ok(g.type === 'group');
  assert.deepEqual([g.x, g.y, g.width, g.height], [100, 200, 180, 80]);
  assert.deepEqual(g.children.map((c) => [c.id, c.x, c.y]), [['a', 0, 0], ['b', 80, 20]]);

  assert.throws(() => applyOps(r.doc, [{ op: 'add', layer: { type: 'shape', id: 'a', x: 0, y: 0, width: 5, height: 5 } }]), /already exists/);
  const dup = applyOps(r.doc, [{ op: 'duplicate', id: 'g', dx: 10, dy: 10 }]).doc;
  const ids = dup.layers.flatMap((l) => (l.type === 'group' ? [l.id, ...l.children.map((c) => c.id)] : [l.id]));
  assert.equal(new Set(ids).size, ids.length);

  const moved = applyOps(r.doc, [{ op: 'update', id: 'g', props: { x: 300, width: 360, height: 160 } }]).doc;
  const mg = moved.layers[1];
  assert.ok(mg.type === 'group');
  const t = mg.children[1];
  assert.ok(t.type === 'text');
  assert.deepEqual([t.x, t.y, t.width, t.fontSize], [160, 40, 200, 192]);

  const u = applyOps(r.doc, [{ op: 'ungroup', id: 'g' }]).doc;
  assert.deepEqual(u.layers.map((l) => [l.id, l.x, l.y]), [['bg', 0, 0], ['a', 100, 200], ['b', 180, 220]]);
  assert.throws(() => applyOps(r.doc, [{ op: 'group', ids: ['g', 'bg'] }]), /nested/);
});

test('image masks, crop, extra filters and text gradient validate', () => {
  const r = applyOps(blank(), [
    { op: 'add', layer: { type: 'image', id: 'p', src: '/assets/x.png', x: 0, y: 0, width: 100, height: 100,
      mask: 'hexagon', crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, filters: { grayscale: 1, sepia: 0.4, hueRotate: 90 } } },
    { op: 'add', layer: { type: 'text', id: 't', text: 'Hi', x: 0, y: 0, width: 100, height: 50,
      gradientFill: { type: 'linear', angle: 45, stops: [{ offset: 0, color: '#fff' }, { offset: 1, color: '#f00' }] } } },
  ]);
  const p = r.doc.layers[0];
  assert.ok(p.type === 'image' && p.mask === 'hexagon' && p.filters.brightness === 1 && p.filters.grayscale === 1);
  assert.throws(() => applyOps(blank(), [{ op: 'add', layer: { type: 'image', src: 'x', x: 0, y: 0, width: 1, height: 1, mask: 'blob' } }]), /mask/);
});

test('ungrouping a rotated group keeps every child where it was drawn', () => {
  const base = applyOps(blank(), [
    { op: 'add', layer: { type: 'shape', id: 'a', x: 100, y: 100, width: 100, height: 50 } },
    { op: 'add', layer: { type: 'shape', id: 'b', x: 300, y: 250, width: 60, height: 60, rotation: 10, opacity: 0.5 } },
    { op: 'group', ids: ['a', 'b'], groupId: 'g' },
    { op: 'update', id: 'g', props: { rotation: 90, opacity: 0.8 } },
  ]).doc;
  // Group box 100,100 → 360,310: center (230,205). Child a center (150,125) is (-80,-80) from it; turned 90° → (80,-80).
  const u = applyOps(base, [{ op: 'ungroup', id: 'g' }]).doc;
  const [a, b] = u.layers;
  assert.deepEqual([a.x + a.width / 2, a.y + a.height / 2, a.rotation], [310, 125, 90]);
  assert.equal(b.rotation, 100);
  assert.equal(b.opacity, 0.4);
  assert.equal(a.opacity, 0.8);
  // Same pixels before and after: rotated child b center (330,280) is (100,75) from the group center → (-75,100).
  assert.deepEqual([b.x + b.width / 2, b.y + b.height / 2], [155, 305]);
});

test('the five signature text styles exist and use their effects', () => {
  const ids = ['youtube_impact', 'neon', 'gold_3d', 'sport_bold', 'clean_studio'];
  const r = applyOps(blank(), ids.map((style, i) => ({ op: 'add' as const, style, layer: { type: 'text' as const, id: `t${i}`, text: 'TEST', x: 0, y: i * 100, width: 400, height: 100, fontSize: 200 } })));
  const t = r.doc.layers.map((l) => (l.type === 'text' ? l : null)!);
  assert.ok(t[1].glow && t[1].glow.blur === 44, 'neon glow scaled to 200 px');
  assert.ok(t[2].extrude && t[2].extrude.depth === 22, 'gold 3D extrude scaled');
  assert.equal(t[3].strokes.length, 2, 'sport bold multi-outline');
  assert.equal(t[3].fontFamily, 'Teko');
  assert.equal(t[4].fontFamily, 'Inter');
});

test('icon layers validate their Iconify id and hex color, and live in groups', () => {
  const r = applyOps(blank(), [
    { op: 'add', layer: { type: 'icon', id: 'wa', iconName: 'simple-icons:whatsapp', color: '#25D366', x: 10, y: 10, width: 64, height: 64 } },
    { op: 'add', layer: { type: 'text', id: 'num', text: '06 12 34 56 78', x: 90, y: 10, width: 300, height: 64 } },
    { op: 'group', ids: ['wa', 'num'], groupId: 'contact' },
  ]);
  const g = r.doc.layers[0];
  assert.ok(g.type === 'group' && g.children[0].type === 'icon' && g.children[0].shadow === null);
  assert.throws(() => applyOps(blank(), [{ op: 'add', layer: { type: 'icon', iconName: 'whatsapp', x: 0, y: 0, width: 10, height: 10 } }]), /iconName/);
  assert.throws(() => applyOps(blank(), [{ op: 'add', layer: { type: 'icon', iconName: 'mdi:x', color: 'red', x: 0, y: 0, width: 10, height: 10 } }]), /color/);
  const recolored = applyOps(r.doc, [{ op: 'ungroup', id: 'contact' }, { op: 'update', id: 'wa', props: { color: '#000' } }]).doc;
  assert.equal(recolored.layers.find((l) => l.id === 'wa')!.type === 'icon' && (recolored.layers[0] as { color: string }).color, '#000');
});

test('path shapes require valid SVG path data', () => {
  const ok = applyOps(blank(), [{ op: 'add', layer: { type: 'shape', id: 'p', shape: 'path', d: 'M0 0 L100 0 L50 100 Z', x: 0, y: 0, width: 100, height: 100 } }]);
  const p = ok.doc.layers[0];
  assert.ok(p.type === 'shape' && p.fillRule === 'nonzero');
  assert.throws(() => applyOps(blank(), [{ op: 'add', layer: { type: 'shape', shape: 'path', x: 0, y: 0, width: 10, height: 10 } }]), /d is required/);
  assert.throws(() => applyOps(blank(), [{ op: 'add', layer: { type: 'shape', shape: 'path', d: 'M0 0 L<x>', x: 0, y: 0, width: 10, height: 10 } }]), /d: only SVG path/);
  assert.throws(() => applyOps(blank(), [{ op: 'add', layer: { type: 'shape', shape: 'path', d: 'L0 0 L5 5', x: 0, y: 0, width: 10, height: 10 } }]), /not a valid SVG path/);
  assert.throws(() => applyOps(ok.doc, [{ op: 'update', id: 'p', props: { d: undefined } }]), /d is required/);
  assert.throws(() => applyOps(blank(), [
    { op: 'add', layer: { type: 'shape', id: 'a', x: 0, y: 0, width: 10, height: 10 } },
    { op: 'add', layer: { type: 'shape', id: 'b', x: 0, y: 0, width: 10, height: 10 } },
    { op: 'group', ids: ['a', 'b'], groupId: 'g' },
    { op: 'update', id: 'g', props: { children: [{ type: 'shape', id: 'a', shape: 'path', x: 0, y: 0, width: 5, height: 5 }] } },
  ]), /d is required/);
});

test('existing .stak templates gain no clip/lineCap/lineJoin keys and round-trip stably', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { parseStak } = await import('./stak');
  for (const f of readdirSync('templates').filter((x) => x.endsWith('.stak'))) {
    const raw = JSON.parse(readFileSync(`templates/${f}`, 'utf8'));
    const parsed = JSON.stringify(parseStak(raw).document.layers);
    assert.doesNotMatch(parsed, /"(clip|lineCap|lineJoin)"/, `${f}: no new key written`);
    assert.equal(JSON.stringify(parseStak(JSON.parse(JSON.stringify(parseStak(raw)))).document.layers), parsed, `${f}: stable round trip`);
  }
});

const group = (props: Record<string, unknown>, kids: Record<string, unknown>[]) =>
  GroupLayer.parse({
    type: 'group', id: 'g', x: 0, y: 0, width: 300, height: 100, ...props,
    // stored x/y are deliberately wrong: a layout must ignore them
    children: kids.map((k, i) => ({ type: 'shape', id: `c${i}`, x: 999, y: 999, width: 50, height: 30, ...k })),
  });

test('auto-layout row: gap, padding, justify and align place children (stored x/y ignored)', () => {
  const start = laidOutChildren(group({ layout: 'row', padding: 10, gap: 20 }, [{}, {}]));
  assert.deepEqual([start[0].x, start[0].y], [10, 10]);
  assert.deepEqual([start[1].x, start[1].y], [80, 10]); // 10 + 50 + 20

  const centered = laidOutChildren(group({ layout: 'row', padding: 10, gap: 20, align: 'center' }, [{}, {}]));
  assert.equal(centered[0].y, 35); // 10 + (80 - 30)/2

  const between = laidOutChildren(group({ layout: 'row', padding: 10, justify: 'space-between' }, [{}, {}]));
  assert.deepEqual([between[0].x, between[1].x], [10, 240]); // 300 - 10 - 50

  const stretched = laidOutChildren(group({ layout: 'row', padding: 10, align: 'stretch' }, [{}]));
  assert.equal(stretched[0].height, 80); // fills the cross axis (100 - 2*10)
});

test('auto-layout column stacks top→bottom and keeps the group layout optional (none = untouched)', () => {
  const col = laidOutChildren(group({ layout: 'column', padding: 10, gap: 20, justify: 'center' }, [{}, {}]));
  assert.equal(col[0].x, 10);
  assert.equal(col[1].x, 10);
  assert.ok(col[1].y - col[0].y === 50); // child height 30 + gap 20
  assert.equal(col[0].y, col[1].y - 50);

  const none = laidOutChildren(group({}, [{ x: 7, y: 9 }]));
  assert.deepEqual([none[0].x, none[0].y], [7, 9]); // no layout → stored coords preserved
});

test('a .stak file saved before the rename to Stak still opens', async () => {
  const { readFileSync } = await import('node:fs');
  const { parseStak, STAK_FORMAT } = await import('./stak');
  const raw = JSON.parse(readFileSync('templates/01-youtube-miniature.stak', 'utf8'));
  assert.equal(raw.format, STAK_FORMAT);
  const old = { ...raw, format: 'calque.stak', meta: { ...raw.meta, generator: 'Calque Studio' } };
  assert.equal(parseStak(old).document.layers.length, raw.document.layers.length);
  assert.throws(() => parseStak({ ...raw, format: 'autre.format' }));
});
