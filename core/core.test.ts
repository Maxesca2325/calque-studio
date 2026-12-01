import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, OpError } from './ops';
import { SCHEMA_VERSION, type Document } from './schema';
import { contrastRatio, parseColor } from './color';
import { hitTest, layerBounds } from './geometry';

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
