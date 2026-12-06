import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { applyOps } from './ops';
import { renderDocument, type RenderEnv } from './render';
import { SCHEMA_VERSION, type Document } from './schema';
import type { Ctx } from './text';

const photo = createCanvas(100, 100);
photo.getContext('2d').fillStyle = '#ff0000';
photo.getContext('2d').fillRect(0, 0, 100, 100);
let created = 0;
const env: RenderEnv = {
  createCanvas: (w, h) => { created++; return createCanvas(w, h) as never; },
  getImage: () => photo as unknown as CanvasImageSource,
};

const docWith = (props: Record<string, unknown>): Document => applyOps({
  schemaVersion: SCHEMA_VERSION, id: 'r', name: 'r', preset: null, version: 0, createdAt: '', updatedAt: '',
  canvas: { width: 200, height: 200, background: { type: 'solid', color: 'transparent' } }, layers: [],
}, [{ op: 'add', layer: { type: 'image', id: 'p', src: '/assets/x.png', x: 0, y: 0, width: 200, height: 200, ...props } }]).doc;

function alphaAt(doc: Document, x: number, y: number) {
  const c = createCanvas(200, 200);
  renderDocument(c.getContext('2d') as unknown as Ctx, doc, env);
  return c.getContext('2d').getImageData(x, y, 1, 1).data[3];
}

test('gradientFade fades towards the chosen edge from start%', () => {
  const doc = docWith({ gradientFade: { direction: 'bottom', start: 50, intensity: 100 } });
  assert.equal(alphaAt(doc, 100, 20), 255);
  assert.equal(alphaAt(doc, 100, 95), 255);
  const mid = alphaAt(doc, 100, 150);
  assert.ok(mid > 90 && mid < 165, `half-way alpha ${mid}`);
  assert.ok(alphaAt(doc, 100, 199) < 10);
  const half = docWith({ gradientFade: { direction: 'left', start: 0, intensity: 50 } });
  assert.ok(Math.abs(alphaAt(half, 0, 100) - 128) < 8);
});

test('moving an image reuses its processed composite (no filter recomputed)', () => {
  const doc = docWith({ filters: { blur: 3, sepia: 1 }, mask: 'circle', gradientFade: { direction: 'top', start: 40, intensity: 80 } });
  alphaAt(doc, 0, 0);
  const before = created;
  const moved = applyOps(doc, [{ op: 'update', id: 'p', props: { x: 37, y: -12, rotation: 15, opacity: 0.5, blendMode: 'screen' } }]).doc;
  alphaAt(moved, 0, 0);
  assert.equal(created, before, 'no new offscreen canvas while moving');
  const edited = applyOps(doc, [{ op: 'update', id: 'p', props: { filters: { blur: 4, sepia: 1 } } }]).doc;
  alphaAt(edited, 0, 0);
  assert.equal(created, before + 1, 'a filter change rebuilds once');
});

const shapeDoc = (layers: Record<string, unknown>[]) => applyOps({
  schemaVersion: SCHEMA_VERSION, id: 's', name: 's', preset: null, version: 0, createdAt: '', updatedAt: '',
  canvas: { width: 200, height: 200, background: { type: 'solid', color: 'transparent' } }, layers: [],
}, layers.map((layer) => ({ op: 'add' as const, layer: { type: 'shape' as const, ...layer } }))).doc;

function px(doc: Document, x: number, y: number) {
  const c = createCanvas(200, 200);
  renderDocument(c.getContext('2d') as unknown as Ctx, doc, env);
  return [...c.getContext("2d").getImageData(x, y, 1, 1).data];
}

test('path shapes fill exactly their box, whatever the coordinates of d', () => {
  // A square drawn at 1000..1010: its real bounds are stretched onto x 20..120, y 50..150.
  const doc = shapeDoc([{ id: 'p', shape: 'path', d: 'M1000 1000 h10 v10 h-10 Z', x: 20, y: 50, width: 100, height: 100, fill: { type: 'solid', color: '#ff0000' } }]);
  assert.deepEqual(px(doc, 21, 51), [255, 0, 0, 255]);
  assert.deepEqual(px(doc, 119, 149), [255, 0, 0, 255]);
  assert.equal(px(doc, 18, 100)[3], 0);
  assert.equal(px(doc, 122, 100)[3], 0);
  assert.equal(px(doc, 70, 152)[3], 0);
});

test('evenodd paths have holes, strokes are not stretched, other shapes are unchanged', () => {
  const ring = shapeDoc([{ id: 'r', shape: 'path', fillRule: 'evenodd', x: 0, y: 0, width: 200, height: 200, fill: { type: 'solid', color: '#00ff00' },
    d: 'M0 0 H100 V100 H0 Z M25 25 H75 V75 H25 Z' }]);
  assert.equal(px(ring, 100, 100)[3], 0, 'hole');
  assert.deepEqual(px(ring, 20, 100), [0, 255, 0, 255]);
  const nz = applyOps(ring, [{ op: 'update', id: 'r', props: { fillRule: 'nonzero' } }]).doc;
  assert.deepEqual(px(nz, 100, 100), [0, 255, 0, 255], 'nonzero fills the inner square');
  // A 10× horizontal stretch keeps a 4 px stroke 4 px wide on the vertical edges.
  const line = shapeDoc([{ id: 'l', shape: 'path', d: 'M0 0 H10 V10 H0 Z', x: 40, y: 40, width: 120, height: 120, fill: null, stroke: { color: '#0000ff', width: 4 } }]);
  assert.deepEqual(px(line, 40, 100), [0, 0, 255, 255]);
  assert.equal(px(line, 44, 100)[3], 0);
  const rect = shapeDoc([{ id: 'r', shape: 'rect', x: 10, y: 10, width: 50, height: 50, fill: { type: 'solid', color: '#123456' } }]);
  assert.deepEqual(px(rect, 30, 30), [0x12, 0x34, 0x56, 255]);
  assert.equal(px(rect, 65, 30)[3], 0);
});

test('a multi-subpath evenodd path is one path filled once (holes and islands)', () => {
  // Outer square, a hole, then an island inside the hole (relative m after Z starts from the last subpath start).
  const d = 'M0 0 H100 V100 H0 Z m20 20 h60 v60 h-60 z m20 20 h20 v20 h-20 z';
  const doc = shapeDoc([{ id: 'p', shape: 'path', fillRule: 'evenodd', d, x: 0, y: 0, width: 200, height: 200, fill: { type: 'solid', color: '#ff00ff' } }]);
  assert.deepEqual(px(doc, 10, 10), [255, 0, 255, 255], 'outer ring filled');
  assert.equal(px(doc, 60, 60)[3], 0, 'hole empty');
  assert.deepEqual(px(doc, 100, 100), [255, 0, 255, 255], 'island inside the hole filled');

  const calls: string[] = [];
  const c = createCanvas(200, 200);
  const ctx = c.getContext('2d') as unknown as Record<string, unknown>;
  for (const m of ['beginPath', 'moveTo', 'closePath', 'fill', 'stroke']) {
    const orig = (ctx[m] as (...a: unknown[]) => unknown).bind(ctx);
    ctx[m] = (...a: unknown[]) => { calls.push(m === 'fill' ? `fill:${a[0]}` : m); return orig(...a); };
  }
  renderDocument(ctx as unknown as Ctx, applyOps(doc, [{ op: 'update', id: 'p', props: { stroke: { color: '#000000', width: 2 } } }]).doc, env, { drawBackground: false });
  assert.equal(calls.filter((x) => x === 'beginPath').length, 1, 'path never reset between subpaths');
  assert.equal(calls.filter((x) => x === 'moveTo').length, 3, 'one moveTo per M/m');
  assert.equal(calls.filter((x) => x === 'closePath').length, 3);
  assert.deepEqual(calls.filter((x) => x.startsWith('fill')), ['fill:evenodd'], 'single fill with the layer fillRule');
  assert.equal(calls.filter((x) => x === 'stroke').length, 1);
});

function pixels(doc: Document) {
  const c = createCanvas(200, 200);
  renderDocument(c.getContext('2d') as unknown as Ctx, doc, env);
  return c.getContext('2d').getImageData(0, 0, 200, 200).data;
}

test('stroke lineCap and lineJoin on an open path', () => {
  // Open zigzag with horizontal ends: ends at (40,160) and (160,160), apex at (100,40); stroke 20 px.
  const base = { id: 'z', shape: 'path', d: 'M0 100 H30 L50 0 L70 100 H100', x: 40, y: 40, width: 120, height: 120, fill: null };
  const make = (extra: Record<string, unknown>) => shapeDoc([{ ...base, stroke: { color: '#0000ff', width: 20, ...extra } }]);
  const butt = make({ lineCap: 'butt', lineJoin: 'miter' });
  const round = make({ lineCap: 'round', lineJoin: 'round' });
  // A round cap sticks out by a half circle (radius 10) beyond the end; a butt cap stops at the end.
  assert.equal(px(butt, 34, 160)[3], 0, 'butt: nothing beyond the end');
  assert.deepEqual(px(round, 34, 160), [0, 0, 255, 255], 'round: half circle beyond the end');
  assert.equal(px(round, 28, 160)[3], 0, 'round cap radius is half the stroke width');
  // Miter keeps a sharp point far above the apex; a round join stays within 10 px of it.
  assert.deepEqual(px(butt, 100, 25), [0, 0, 255, 255], 'miter point');
  assert.equal(px(round, 100, 25)[3], 0, 'round join');
  assert.deepEqual(px(round, 100, 32), [0, 0, 255, 255], 'round join covers its radius');
  assert.equal(px(make({ lineJoin: 'bevel' }), 100, 30)[3], 0, 'bevel cuts the point');
  assert.deepEqual(px(make({ lineCap: 'square' }), 34, 160), [0, 0, 255, 255], 'square cap extends too');
});

const clipDoc = (groupProps: Record<string, unknown> = {}, mask: Record<string, unknown> = {}) => applyOps(shapeDoc([]), [
  { op: 'add', layer: { type: 'shape', id: 'ecusson', shape: 'path', d: 'M50 0 L100 100 L0 100 Z', x: 20, y: 20, width: 160, height: 160,
    fill: { type: 'solid', color: '#ffffff' }, stroke: { color: '#0000ff', width: 6 }, ...mask } },
  { op: 'add', layer: { type: 'shape', id: 'bande', x: 0, y: 0, width: 200, height: 200, fill: { type: 'solid', color: '#ff0000' } } },
  { op: 'group', ids: ['ecusson', 'bande'], groupId: 'g', clip: true },
  ...(Object.keys(groupProps).length ? [{ op: 'update' as const, id: 'g', props: groupProps }] : []),
]).doc;

test('group clip: the first shape clips the others and its stroke stays on top', () => {
  const doc = clipDoc();
  const g = doc.layers[0];
  assert.ok(g.type === 'group' && g.clip === true);
  assert.deepEqual(px(doc, 100, 140), [255, 0, 0, 255], 'inside the path: the clipped child');
  assert.equal(px(doc, 30, 40)[3], 0, 'outside the path, inside the rectangle: empty');
  assert.equal(px(doc, 190, 100)[3], 0, 'outside on the right: empty');
  // Left edge runs from (100,20) to (20,180): (60,100) is on it.
  assert.deepEqual(px(doc, 60, 100), [0, 0, 255, 255], 'edge: the mask stroke, drawn over the content');
  // Same result through group transforms: rotated 180° the triangle points down.
  const turned = clipDoc({ rotation: 180 });
  assert.deepEqual(px(turned, 100, 60), [255, 0, 0, 255]);
  assert.equal(px(turned, 30, 160)[3], 0);
  // Invisible mask: no fill, no stroke.
  const ghost = clipDoc({}, { fill: null, stroke: null });
  assert.deepEqual(px(ghost, 100, 140), [255, 0, 0, 255]);
  assert.equal(px(ghost, 30, 40)[3], 0);
  // A rect mask uses its corner radius.
  const rounded = applyOps(shapeDoc([]), [
    { op: 'add', layer: { type: 'shape', id: 'm', x: 0, y: 0, width: 200, height: 200, radius: 60, fill: null } },
    { op: 'add', layer: { type: 'shape', id: 'c', x: 0, y: 0, width: 200, height: 200, fill: { type: 'solid', color: '#00ff00' } } },
    { op: 'group', ids: ['m', 'c'], clip: true },
  ]).doc;
  assert.equal(px(rounded, 4, 4)[3], 0, 'rounded corner cut');
  assert.deepEqual(px(rounded, 100, 100), [0, 255, 0, 255]);
});

test('backward compatibility: no clip, no cap/join = exactly the previous rendering and JSON', () => {
  const noClip = clipDoc({ clip: false });
  assert.deepEqual(px(noClip, 30, 40), [255, 0, 0, 255], 'without clip the rectangle is not cut');
  const plain = applyOps(shapeDoc([]), [
    { op: 'add', layer: { type: 'shape', id: 'a', shape: 'path', d: 'M50 0 L100 100 L0 100 Z', x: 20, y: 20, width: 160, height: 160, fill: null } },
    { op: 'add', layer: { type: 'shape', id: 'b', x: 0, y: 0, width: 200, height: 200, fill: { type: 'solid', color: '#ff0000' } } },
    { op: 'group', ids: ['a', 'b'] },
  ]).doc;
  assert.ok(!('clip' in plain.layers[0]), 'no clip key written');
  assert.deepEqual(pixels(plain), pixels(clipDoc({ clip: false }, { fill: null, stroke: null })));
  // Strokes without cap/join render like before: butt ends, round corners.
  const old = shapeDoc([{ id: 's', shape: 'star', x: 20, y: 20, width: 160, height: 160, fill: null, stroke: { color: '#000000', width: 12 } }]);
  const explicit = shapeDoc([{ id: 's', shape: 'star', x: 20, y: 20, width: 160, height: 160, fill: null, stroke: { color: '#000000', width: 12, lineCap: 'butt', lineJoin: 'round' } }]);
  assert.deepEqual(pixels(old), pixels(explicit));
  const s = old.layers[0];
  assert.ok(s.type === 'shape' && s.stroke && !('lineCap' in s.stroke) && !('lineJoin' in s.stroke), 'no cap/join keys written');
});

test('a strictly vertical (or horizontal, or single-point) path draws without NaN', () => {
  const coords: number[] = [];
  const c = createCanvas(200, 200);
  const ctx = c.getContext('2d') as unknown as Record<string, unknown>;
  for (const m of ['moveTo', 'lineTo']) {
    const orig = (ctx[m] as (...a: number[]) => unknown).bind(ctx);
    ctx[m] = (...a: number[]) => { coords.push(...a); return orig(...a); };
  }
  const v = shapeDoc([{ id: 'v', shape: 'path', d: 'M 50 0 L 50 100', x: 20, y: 20, width: 100, height: 160, fill: null, stroke: { color: '#ff0000', width: 8 } }]);
  renderDocument(ctx as unknown as Ctx, v, env, { drawBackground: false });
  assert.ok(coords.length && coords.every(Number.isFinite), `finite coordinates: ${coords}`);
  assert.deepEqual(coords, [50, 0, 50, 160], 'centered on x + width / 2, stretched on y');
  assert.deepEqual(px(v, 70, 100), [255, 0, 0, 255]);
  assert.equal(px(v, 40, 100)[3], 0);
  const h = shapeDoc([{ id: 'h', shape: 'path', d: 'M 0 50 L 100 50', x: 20, y: 20, width: 160, height: 100, fill: null, stroke: { color: '#ff0000', width: 8 } }]);
  assert.deepEqual(px(h, 100, 70), [255, 0, 0, 255]);
  const dot = shapeDoc([{ id: 'd', shape: 'path', d: 'M 10 10 Z', x: 20, y: 20, width: 50, height: 50, fill: { type: 'solid', color: '#ff0000' } }]);
  assert.doesNotThrow(() => px(dot, 45, 45));
});

test('layer blur spreads past the box; background and backdrop blur render; no blur key persists', () => {
  const sharp = shapeDoc([{ id: 'r', shape: 'rect', x: 80, y: 80, width: 40, height: 40, fill: { type: 'solid', color: '#ff0000' } }]);
  assert.equal(px(sharp, 72, 100)[3], 0, 'no blur: 8px left of the box is empty');
  const soft = shapeDoc([{ id: 'r', shape: 'rect', x: 80, y: 80, width: 40, height: 40, fill: { type: 'solid', color: '#ff0000' }, blur: 8 }]);
  assert.ok(px(soft, 72, 100)[3] > 0, 'blur spreads ink outside the box');
  assert.ok(!('blur' in sharp.layers[0]) && !('backdropBlur' in sharp.layers[0]), 'no key written when unused');

  const bd = applyOps(shapeDoc([{ id: 'bg', shape: 'rect', x: 0, y: 0, width: 200, height: 200, fill: { type: 'solid', color: '#ff0000' } }]),
    [{ op: 'add', layer: { type: 'shape', id: 'g', shape: 'rect', x: 50, y: 50, width: 100, height: 100, fill: null, backdropBlur: 10 } }]).doc;
  assert.deepEqual(px(bd, 100, 100), [255, 0, 0, 255], 'backdrop blur keeps the region (red over red) and does not crash');

  const bgDoc: Document = { ...shapeDoc([]), canvas: { width: 200, height: 200, background: { type: 'image', src: '/x.png', dim: 0, blur: 12 } } };
  const c = createCanvas(200, 200);
  renderDocument(c.getContext('2d') as unknown as Ctx, bgDoc, env);
  assert.ok(c.getContext('2d').getImageData(100, 100, 1, 1).data[0] > 150, 'blurred background image is drawn');
});

test('rich text spans paint each run in its own colour', () => {
  const doc = applyOps({
    schemaVersion: SCHEMA_VERSION, id: 't', name: 't', preset: null, version: 0, createdAt: '', updatedAt: '',
    canvas: { width: 200, height: 200, background: { type: 'solid', color: 'transparent' } }, layers: [],
  }, [{ op: 'add', layer: {
    type: 'text', id: 't', x: 0, y: 0, width: 200, height: 200, fontSize: 120, align: 'center', verticalAlign: 'middle',
    text: 'AB', spans: [{ text: 'A', color: '#ff0000' }, { text: 'B', color: '#0000ff' }],
  } }]).doc;
  const c = createCanvas(200, 200);
  renderDocument(c.getContext('2d') as unknown as Ctx, doc, env);
  const d = c.getContext('2d').getImageData(0, 0, 200, 200).data;
  let red = 0; let blue = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 40) { if (d[i] > 150 && d[i + 2] < 80) red++; if (d[i + 2] > 150 && d[i] < 80) blue++; }
  }
  assert.ok(red > 0, 'first span painted red');
  assert.ok(blue > 0, 'second span painted blue');
});

function renderText(props: Record<string, unknown>) {
  const doc = applyOps({
    schemaVersion: SCHEMA_VERSION, id: 't', name: 't', preset: null, version: 0, createdAt: '', updatedAt: '',
    canvas: { width: 200, height: 200, background: { type: 'solid', color: 'transparent' } }, layers: [],
  }, [{ op: 'add', layer: { type: 'text', id: 't', x: 0, y: 0, width: 200, height: 200, align: 'center', verticalAlign: 'middle', ...props } }]).doc;
  const c = createCanvas(200, 200);
  renderDocument(c.getContext('2d') as unknown as Ctx, doc, env);
  return c.getContext('2d').getImageData(0, 0, 200, 200).data;
}
const count = (d: Uint8ClampedArray, ok: (r: number, g: number, b: number, a: number) => boolean) => {
  let n = 0; for (let i = 0; i < d.length; i += 4) if (ok(d[i], d[i + 1], d[i + 2], d[i + 3])) n++; return n;
};

test('textureFill paints an image inside the glyphs (env photo is red)', () => {
  // Base fill is blue; the red texture must replace it inside the letters.
  const d = renderText({ text: 'A', fontSize: 150, fontWeight: 900, fill: { type: 'solid', color: '#0000ff' }, textureFill: { src: '/assets/tex.png' } });
  assert.ok(count(d, (r, g, b, a) => a > 60 && r > 150 && b < 80) > 0, 'red texture visible in glyphs');
});

test('bevel adds a bright rim and an inner shadow inside the glyphs', () => {
  // The fill is mid-grey (lum 128); bevel must introduce clearly lighter and clearly darker pixels.
  const d = renderText({ text: 'A', fontSize: 150, fontWeight: 900, fill: { type: 'solid', color: '#808080' },
    bevel: { depth: 8, angle: 135, highlightColor: '#ffffff', shadowColor: '#000000', softness: 1, style: 'inner' } });
  const lum = (r: number, g: number, b: number) => (r + g + b) / 3;
  assert.ok(count(d, (r, g, b, a) => a > 120 && lum(r, g, b) > 200) > 0, 'highlight rim brighter than fill');
  assert.ok(count(d, (r, g, b, a) => a > 120 && lum(r, g, b) < 80) > 0, 'inner shadow darker than fill');
});

test('innerStroke draws a coloured contour inside the glyphs', () => {
  const d = renderText({ text: 'B', fontSize: 180, fontWeight: 900, fill: { type: 'solid', color: '#ffffff' },
    innerStroke: { color: '#ff0000', width: 6, inset: 4 } });
  assert.ok(count(d, (r, g, b, a) => a > 120 && r > 180 && g < 70 && b < 70) > 0, 'red inner stroke visible');
});

test('extrude gradient shades the 3D depth from front colour to back colour', () => {
  const d = renderText({ text: 'A', fontSize: 110, fontWeight: 900, fill: { type: 'solid', color: '#ffffff' },
    extrude: { depth: 24, angle: 90, color: '#000000', gradient: { startColor: '#ff0000', endColor: '#0000ff' } } });
  assert.ok(count(d, (r, g, b, a) => a > 120 && r > 150 && g < 90 && b < 90) > 0, 'red (front) slices');
  assert.ok(count(d, (r, g, b, a) => a > 120 && b > 150 && r < 90 && g < 90) > 0, 'blue (back) slices');
});
