import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from './ops';
import { SCHEMA_VERSION, type Document, type ShapeLayer } from './schema';
import { cornerPoint, penBounds, penToPathD, type PenPath } from './pen';
import {
  penEditCanDelete, penEditCanToggleClosed, penEditConvert, penEditDelete, penEditDragTo,
  penEditFromLayer, penEditHit, penEditLayerProps, penEditPress, penEditRelease, penEditToggleClosed,
} from './penEdit';

// A phone showing a 1080 canvas sits near scale 0.35, a pinch zoom well above 1:
// targets must feel the same under the finger in both.
const PHONE = 0.35;
const near = (a: number, b: number, eps = 0.6) => Math.abs(a - b) <= eps;

/** A neutral closed blob: two smooth anchors, two corners. */
const blob = (): PenPath => ({
  closed: true,
  points: [
    { x: 100, y: 300, in: { x: 100, y: 420 }, out: { x: 100, y: 180 }, kind: 'smooth' },
    { x: 400, y: 100, in: { x: 260, y: 100 }, out: { x: 540, y: 100 }, kind: 'smooth' },
    cornerPoint(700, 300),
    cornerPoint(400, 520),
  ],
});

test('a stored shape reopens as anchors, preset included, and holes are refused whole', () => {
  // The heart and ring presets shipped in web/src/panels.tsx, untouched.
  const heart = 'M50 88 C20 66 6 48 6 32 C6 18 17 8 30 8 C39 8 46 13 50 21 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 48 80 66 50 88 Z';
  const p = penEditFromLayer(heart, { x: 100, y: 50, width: 400, height: 400 });
  assert.ok(p);
  assert.equal(p.closed, true);
  assert.ok(p.points.length >= 6);
  assert.ok(p.points.some((q) => q.in || q.out)); // real handles, not a polygon
  const ring = 'M50 2 A48 48 0 1 1 49.99 2 Z M50 26 A24 24 0 1 0 50.01 26 Z';
  assert.equal(penEditFromLayer(ring, { x: 0, y: 0, width: 300, height: 300 }), null); // a hole is never half-opened
  assert.equal(penEditFromLayer('pas un tracé', { x: 0, y: 0, width: 300, height: 300 }), null);
});

test('a rotated layer has its rotation baked into the anchors, nothing jumps', () => {
  const box = { x: 100, y: 100, width: 400, height: 200 };
  const flat = penEditFromLayer('M0 0 L100 0 L100 100 Z', box, 0) as PenPath;
  const turned = penEditFromLayer('M0 0 L100 0 L100 100 Z', box, 90) as PenPath;
  // Centre is 300,200. The first anchor 100,100 rotated 90 degrees lands at 400,0.
  assert.deepEqual([flat.points[0].x, flat.points[0].y], [100, 100]);
  assert.ok(near(turned.points[0].x, 400) && near(turned.points[0].y, 0), JSON.stringify(turned.points[0]));
  assert.equal(penEditLayerProps(turned)?.rotation, 0); // the commit never rotates twice
});

test('targets are screen pixels: wide zoomed out, not enormous zoomed in', () => {
  const p = blob();
  // 70 canvas px from an anchor is 24.5 screen px on a phone: inside the 28px target.
  assert.deepEqual(penEditHit(p, null, { x: 700, y: 370 }, PHONE), { kind: 'anchor', index: 2 });
  // The same 70 canvas px zoomed in is 140 screen px away: no anchor, and off the outline too.
  assert.equal(penEditHit(p, null, { x: 700, y: 430 }, 2), null);
  assert.deepEqual(penEditHit(p, null, { x: 712, y: 300 }, 2), { kind: 'anchor', index: 2 }); // 24 screen px
});

test('handles belong to the selected point, and the nearest thing wins', () => {
  const p = blob();
  const handle = { x: 540, y: 100 }; // out handle of anchor 1
  assert.equal(penEditHit(p, null, handle, PHONE)?.kind, 'segment'); // unselected: not a thicket of handles
  assert.deepEqual(penEditHit(p, 1, handle, PHONE), { kind: 'handle', index: 1, side: 'out' });
  // A finger right on the anchor grabs the anchor, not a handle nearby.
  assert.deepEqual(penEditHit(p, 1, { x: 400, y: 100 }, PHONE), { kind: 'anchor', index: 1 });
});

test('a tap selects and commits nothing; a drag moves the anchor without a jump', () => {
  const p = blob();
  const press = penEditPress(p, null, { x: 730, y: 330 }, PHONE); // inside anchor 2's target, off centre
  assert.equal(press.selected, 2);
  assert.ok(press.drag);
  assert.equal(penEditRelease(press.drag), null); // a plain tap is not an undo step
  // Shaking under the threshold, then dragging back to the start, also commits nothing.
  assert.equal(penEditRelease(penEditDragTo(press.drag, { x: 736, y: 332 }, PHONE)), null);
  const pulled = penEditDragTo(press.drag, { x: 830, y: 330 }, PHONE);
  assert.deepEqual([pulled.path.points[2].x, pulled.path.points[2].y], [800, 300]); // the 30px grab offset is kept
  assert.equal(penEditRelease(penEditDragTo(pulled, { x: 730, y: 330 }, PHONE)), null);
  assert.ok(penEditRelease(pulled));
});

test('dragging a smooth handle keeps the other side on the line', () => {
  const p = blob();
  const press = penEditPress(p, 1, { x: 540, y: 100 }, PHONE);
  assert.ok(press.drag);
  const moved = penEditDragTo(press.drag, { x: 540, y: 240 }, PHONE).path.points[1];
  assert.deepEqual(moved.out, { x: 540, y: 240 });
  assert.ok(moved.in);
  // Anchor 400,100: in stays opposite out, at its own 140 length.
  const cross = (400 - moved.in.x) * 140 - (100 - moved.in.y) * 140;
  assert.ok(Math.abs(cross) < 1, JSON.stringify(moved.in));
  assert.ok(near(Math.hypot(moved.in.x - 400, moved.in.y - 100), 140, 0.01));
});

test('touching the outline adds a point there without changing the drawing', () => {
  const p = blob();
  const before = penBounds(p);
  // On the straight segment from 700,300 to 400,520, halfway.
  const press = penEditPress(p, null, { x: 550, y: 410 }, PHONE);
  assert.ok(press.drag?.inserted);
  assert.equal(press.selected, 3);
  const added = penEditRelease(press.drag) as PenPath; // the tap alone commits the new point
  assert.equal(added.points.length, 5);
  assert.ok(near(added.points[3].x, 550) && near(added.points[3].y, 410));
  assert.deepEqual(penBounds(added), before);
  // On a curve: the top of the blob. De Casteljau keeps the same drawing and bounds.
  const curve = penEditPress(p, null, { x: 210, y: 128 }, PHONE);
  assert.ok(curve.drag?.inserted, JSON.stringify(penEditHit(p, null, { x: 210, y: 128 }, PHONE)));
  const withCurve = penEditRelease(curve.drag) as PenPath;
  assert.equal(withCurve.points.length, 5);
  assert.equal(withCurve.points[curve.selected as number].kind, 'smooth');
  const b = penBounds(withCurve) as NonNullable<ReturnType<typeof penBounds>>;
  assert.ok(near(b.x, (before as typeof b).x) && near(b.y, (before as typeof b).y)
    && near(b.width, (before as typeof b).width) && near(b.height, (before as typeof b).height), JSON.stringify(b));
  // Add then pull is one gesture, so one commit.
  const pulled = penEditDragTo(press.drag, { x: 650, y: 470 }, PHONE);
  assert.equal((penEditRelease(pulled) as PenPath).points.length, 5);
  assert.ok(near((penEditRelease(pulled) as PenPath).points[3].x, 650));
});

test('the closing segment takes a point too, empty canvas only deselects', () => {
  const p = blob();
  // Between the last corner 400,520 and the first anchor 100,300 (a curve: first has an in handle).
  const hit = penEditHit(p, null, { x: 215, y: 470 }, PHONE);
  assert.equal(hit?.kind, 'segment');
  assert.equal((hit as { segment: number }).segment, 3);
  const empty = penEditPress(p, 2, { x: 400, y: 310 }, PHONE); // inside the blob, far from every point and edge
  assert.deepEqual(empty, { selected: null, drag: null });
});

test('delete keeps a shape a shape, and selects a neighbour', () => {
  const p = blob();
  const gone = penEditDelete(p, 2);
  assert.equal(gone?.path.points.length, 3);
  assert.equal(gone?.selected, 2);
  assert.equal(penEditCanDelete(gone?.path as PenPath, 0), false); // a closed triangle keeps its three
  assert.equal(penEditDelete(gone?.path as PenPath, 0), null);
  const line: PenPath = { closed: false, points: [cornerPoint(0, 0), cornerPoint(300, 0)] };
  assert.equal(penEditCanDelete(line, 0), false);
  assert.equal(penEditDelete(p, null), null);
});

test('coin and doux swap without moving the anchor; fermer and rouvrir are guarded', () => {
  const p = blob();
  const smooth = penEditConvert(p, 2) as PenPath;
  assert.equal(smooth.points[2].kind, 'smooth');
  assert.ok(smooth.points[2].in && smooth.points[2].out);
  assert.deepEqual([smooth.points[2].x, smooth.points[2].y], [700, 300]);
  const corner = penEditConvert(smooth, 2) as PenPath;
  assert.equal(corner.points[2].kind, 'corner');
  assert.equal(corner.points[2].in, null);
  assert.equal(penEditConvert(p, null), null);

  const open = penEditToggleClosed(p) as PenPath;
  assert.equal(open.closed, false);
  assert.ok(!penToPathD(open).includes('Z'));
  assert.equal((penEditToggleClosed(open) as PenPath).closed, true);
  const line: PenPath = { closed: false, points: [cornerPoint(0, 0), cornerPoint(300, 0)] };
  assert.equal(penEditCanToggleClosed(line), false);
  assert.equal(penEditToggleClosed(line), null);
});

const blank = (): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 'p', name: 'p', preset: 'instagram_post',
  canvas: { width: 1080, height: 1080, background: { type: 'solid', color: '#000000' } },
  layers: [], version: 0, createdAt: '', updatedAt: '',
});

test('one gesture is one update op the schema accepts, and the layer reopens where it was left', () => {
  const start = penEditLayerProps(blob()) as NonNullable<ReturnType<typeof penEditLayerProps>>;
  const added = applyOps(blank(), [{ op: 'add', layer: { type: 'shape', id: 'forme-1', shape: 'path', fill: { type: 'solid', color: '#ffd400' }, ...start } }]);
  const layer = added.doc.layers[0] as ShapeLayer;
  const reopened = penEditFromLayer(layer.d as string, layer, layer.rotation) as PenPath;
  const press = penEditPress(reopened, null, { x: 700, y: 300 }, PHONE);
  const edited = penEditRelease(penEditDragTo(press.drag as NonNullable<typeof press.drag>, { x: 820, y: 360 }, PHONE)) as PenPath;
  const props = penEditLayerProps(edited) as NonNullable<ReturnType<typeof penEditLayerProps>>;
  const r = applyOps(added.doc, [{ op: 'update', id: 'forme-1', props }]); // one op, so one undo step
  const after = r.doc.layers[0] as ShapeLayer;
  assert.equal(after.rotation, 0);
  assert.deepEqual(after.fill, { type: 'solid', color: '#ffd400' }); // settings are not the pen's to touch
  const again = penEditFromLayer(after.d as string, after, after.rotation) as PenPath;
  assert.ok(near(again.points[2].x, 820) && near(again.points[2].y, 360), JSON.stringify(again.points[2]));
  assert.equal(again.points.length, 4);
  // Undo in this editor is the server replaying the previous commit; writing the
  // starting props back through the same op restores the exact starting anchors.
  const back = applyOps(r.doc, [{ op: 'update', id: 'forme-1', props: start }]).doc.layers[0] as ShapeLayer;
  const restored = penEditFromLayer(back.d as string, back, back.rotation) as PenPath;
  assert.ok(near(restored.points[2].x, 700) && near(restored.points[2].y, 300));
});
