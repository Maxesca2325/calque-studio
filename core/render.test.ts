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
