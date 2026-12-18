import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from './ops';
import { SCHEMA_VERSION, type Document, type ShapeLayer } from './schema';
import { penToPathD } from './pen';
import {
  newPenDraft, penCanClose, penCanFinish, penCancelPending, penDraftLayer, penDrag,
  penPress, penPreviewPath, penRelease, penUndoPoint, type PenDraft,
} from './penDraft';

// A phone showing a 1080 canvas sits near scale 0.35; the tests use it so
// screen-pixel thresholds are checked the way a finger meets them.
const PHONE = 0.35;
const tap = (d: PenDraft, x: number, y: number, scale = PHONE) => penRelease(penPress(d, { x, y }, scale), { x, y }, scale);
const drag = (d: PenDraft, x: number, y: number, toX: number, toY: number, scale = PHONE) =>
  penRelease(penDrag(penPress(d, { x, y }, scale), { x: toX, y: toY }), { x: toX, y: toY }, scale);
const triangle = () => tap(tap(tap(newPenDraft(), 100, 100), 500, 100), 300, 400);

test('a tap is a corner, even when the finger shakes a little', () => {
  let d = tap(newPenDraft(), 100, 100);
  // 20 canvas px of shake is 7 screen px at phone scale: under the drag threshold.
  d = penRelease(penDrag(penPress(d, { x: 400, y: 100 }, PHONE), { x: 420, y: 104 }), { x: 420, y: 104 }, PHONE);
  assert.equal(d.path.points.length, 2);
  assert.equal(d.path.points[1].kind, 'corner');
  assert.deepEqual([d.path.points[1].x, d.path.points[1].y], [400, 100]); // the anchor is where the finger landed
  assert.equal(penCanFinish(d), true);
});

test('press and drag makes a curve with mirrored handles, previewed live', () => {
  let d = tap(newPenDraft(), 100, 400);
  d = penDrag(penPress(d, { x: 400, y: 100 }, PHONE), { x: 520, y: 100 });
  const preview = penPreviewPath(d, PHONE);
  assert.equal(preview.points.length, 2); // the segment under the finger is on screen before release
  assert.deepEqual(preview.points[1].out, { x: 520, y: 100 });
  assert.deepEqual(preview.points[1].in, { x: 280, y: 100 });
  assert.match(penToPathD(preview), /C/);
  assert.equal(penCanFinish(d), false); // not while the finger is down
  d = penRelease(d, { x: 520, y: 100 }, PHONE);
  assert.equal(d.path.points[1].kind, 'smooth');
  assert.equal(d.pending, null);
});

test('the first anchor is a wide finger target, the same at any zoom', () => {
  const d = triangle();
  // 80 canvas px away is 28 screen px on the phone: inside the 30px radius.
  assert.equal(penCanClose(d, { x: 180, y: 100 }, PHONE), true);
  assert.equal(penCanClose(d, { x: 200, y: 100 }, PHONE), false);
  // Zoomed in 4x, the same canvas distance is far away on screen.
  assert.equal(penCanClose(d, { x: 180, y: 100 }, 1.4), false);
  assert.equal(penCanClose(d, { x: 115, y: 100 }, 1.4), true);
  const closed = penPress(d, { x: 170, y: 110 }, PHONE);
  assert.equal(closed.path.closed, true);
  assert.equal(closed.path.points.length, 3); // closing plants no fourth point
  assert.equal(penPress(closed, { x: 700, y: 700 }, PHONE), closed); // a closed draft takes no more points
});

test('two points cannot close, and tapping the last point again adds nothing', () => {
  const d = tap(tap(newPenDraft(), 100, 100), 500, 100);
  assert.equal(penCanClose(d, { x: 100, y: 100 }, PHONE), false);
  assert.equal(tap(d, 505, 102).path.points.length, 2);
});

test('a second finger cancels the pending anchor, so a pinch never plants a point', () => {
  let d = tap(newPenDraft(), 100, 100);
  d = penDrag(penPress(d, { x: 400, y: 300 }, PHONE), { x: 460, y: 320 }); // first finger, mid-curve
  d = penCancelPending(d); // second finger lands: the camera takes the gesture
  assert.equal(d.pending, null);
  assert.equal(d.path.points.length, 1);
  assert.equal(penRelease(d, { x: 460, y: 320 }, PHONE).path.points.length, 1); // lifting adds nothing
  assert.equal(tap(d, 400, 300).path.points.length, 2); // drawing resumes where it left off
});

test('retiring a point reopens a closed shape first, then takes anchors off', () => {
  const closed = penPress(triangle(), { x: 100, y: 100 }, PHONE);
  const reopened = penUndoPoint(closed);
  assert.equal(reopened.path.closed, false);
  assert.equal(reopened.path.points.length, 3);
  assert.equal(penUndoPoint(reopened).path.points.length, 2);
  assert.equal(penUndoPoint(newPenDraft()).path.points.length, 0);
});

test('a mouse sees the next segment and the closing edge before clicking', () => {
  const d = triangle();
  assert.equal(penPreviewPath(d, PHONE, { x: 700, y: 500 }).points.length, 4);
  assert.equal(penPreviewPath(d, PHONE, { x: 120, y: 100 }).closed, true);
  assert.equal(penPreviewPath(newPenDraft(), PHONE, { x: 10, y: 10 }).points.length, 0);
});

const blank = (): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 'p', name: 'p', preset: 'instagram_post',
  canvas: { width: 1080, height: 1080, background: { type: 'solid', color: '#000000' } },
  layers: [], version: 0, createdAt: '', updatedAt: '',
});

test('Terminer commits one ordinary shape layer the schema and panels already know', () => {
  const closed = penPress(drag(triangle(), 700, 400, 760, 300), { x: 100, y: 100 }, PHONE);
  const fields = penDraftLayer(closed.path, 1080);
  assert.ok(fields);
  const r = applyOps(blank(), [{ op: 'add', layer: { type: 'shape', id: 'plume-1', shape: 'path', ...fields } }]);
  assert.equal(r.doc.layers.length, 1); // one op, so one undo step
  const layer = r.doc.layers[0] as ShapeLayer;
  assert.equal(layer.shape, 'path');
  assert.ok(layer.d?.endsWith('Z'));
  assert.deepEqual(layer.fill, { type: 'solid', color: '#ffd400' });
  assert.equal(layer.stroke, null);
  assert.deepEqual({ x: layer.x, y: layer.y }, { x: 100, y: 100 }); // drawn where the finger drew it
});

test('an open path is a stroke with no invented fill, and nothing finishes from one point', () => {
  const open = drag(tap(newPenDraft(), 100, 500), 400, 200, 520, 200);
  const fields = penDraftLayer(tap(open, 800, 500).path, 1080);
  assert.ok(fields);
  assert.equal(fields.fill, null);
  assert.equal(fields.stroke?.lineCap, 'round');
  assert.ok((fields.stroke?.width ?? 0) >= 4);
  const r = applyOps(blank(), [{ op: 'add', layer: { type: 'shape', id: 'plume-2', shape: 'path', ...fields } }]);
  assert.equal((r.doc.layers[0] as ShapeLayer).fill, null);
  assert.equal(penDraftLayer(tap(newPenDraft(), 10, 10).path, 1080), null);
  assert.equal(penCanFinish(newPenDraft()), false);
});
