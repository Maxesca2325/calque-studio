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
