import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidPath, parsePath } from './path';
import {
  appendPoint, convertPoint, cornerPoint, emptyPenPath, insertPointOnSegment, moveHandle,
  movePoint, penBounds, penFromLayer, penFromPathD, penToLayer, penToPathD, removePoint,
  setClosed, type PenPath,
} from './pen';

const near = (a: number, b: number, eps = 0.01) => Math.abs(a - b) <= eps;
const triangle = (): PenPath => ({
  closed: true,
  points: [cornerPoint(10, 10), cornerPoint(110, 10), cornerPoint(60, 90)],
});

test('taps make corners, a drag makes a smooth anchor with mirrored handles', () => {
  let p = emptyPenPath();
  p = appendPoint(p, { x: 0, y: 0 });
  p = appendPoint(p, { x: 100, y: 0 }, { x: 130, y: 20 });
  p = appendPoint(p, { x: 200, y: 80 }, { x: 200, y: 80 }); // drag that went nowhere
  assert.equal(p.points.length, 3);
  assert.equal(p.points[0].kind, 'corner');
  assert.deepEqual(p.points[1].out, { x: 130, y: 20 });
  assert.deepEqual(p.points[1].in, { x: 70, y: -20 });
  assert.equal(p.points[1].kind, 'smooth');
  assert.equal(p.points[2].kind, 'corner');
  assert.equal(p.points[2].out, null);
});

test('the stored d is plain M/L/C/Z the schema and renderer already accept', () => {
  assert.equal(penToPathD(triangle()), 'M10 10 L110 10 L60 90 Z');
  const open: PenPath = { closed: false, points: [cornerPoint(0, 0), cornerPoint(50, 50)] };
  assert.equal(penToPathD(open), 'M0 0 L50 50');
  assert.equal(penToPathD(emptyPenPath()), '');
  assert.equal(penToPathD({ closed: false, points: [cornerPoint(1, 1)] }), '');
  let curve = appendPoint(emptyPenPath(), { x: 0, y: 100 });
  curve = appendPoint(curve, { x: 100, y: 0 }, { x: 140, y: 0 });
  curve = appendPoint(curve, { x: 200, y: 100 });
  const d = penToPathD(curve);
  assert.match(d, /^M0 100 C/);
  assert.ok(isValidPath(d), d);
  assert.ok(isValidPath(penToPathD(triangle())));
});

test('a closed curve keeps its closing segment and handles', () => {
  let p = triangle();
  p = convertPoint(p, 0, 'smooth');
  const d = penToPathD(p);
  assert.ok(d.endsWith('Z'), d);
  assert.equal((d.match(/C/g) ?? []).length, 2, d); // out of the first anchor, and back into it
  const back = penFromPathD(d) as PenPath;
  assert.equal(back.points.length, 3);
  assert.equal(back.closed, true);
  assert.ok(back.points[0].in && back.points[0].out);
});

test('closing needs three anchors, reopening keeps the points', () => {
  const two: PenPath = { closed: false, points: [cornerPoint(0, 0), cornerPoint(10, 10)] };
  assert.equal(setClosed(two, true).closed, false);
  assert.equal(setClosed(triangle(), false).points.length, 3);
  assert.equal(setClosed(triangle(), false).closed, false);
});

test('older paths open in the pen: presets, H/V, hand-typed data', () => {
  // The heart and arrow presets shipped in web/src/panels.tsx, untouched.
  const heart = penFromPathD('M50 88 C20 66 6 48 6 32 C6 18 17 8 30 8 C39 8 46 13 50 21 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 48 80 66 50 88 Z') as PenPath;
  assert.equal(heart.closed, true);
  assert.equal(heart.points.length, 6); // no anchor stacked on the first one
  assert.ok(heart.points[0].in && heart.points[0].out);
  assert.ok(isValidPath(penToPathD(heart)));
  const arrow = penFromPathD('M4 38 H58 V16 L96 50 L58 84 V62 H4 Z') as PenPath;
  assert.equal(arrow.closed, true);
  assert.equal(arrow.points.length, 7);
  assert.ok(arrow.points.every((q) => !q.in && !q.out && q.kind === 'corner'));
  assert.equal(penToPathD(arrow), 'M4 38 L58 38 L58 16 L96 50 L58 84 L58 62 L4 62 Z');
});

test('compound paths and unreadable data are refused, never mangled', () => {
  assert.equal(penFromPathD('M0 0 L100 0 L100 100 L0 100 Z M25 25 L75 25 L75 75 L25 75 Z'), null);
  assert.equal(penFromPathD('pas un tracé'), null);
  assert.equal(penFromPathD('M10 10 Z'), null);
});

test('round trip: anchors, handles and closure survive the stored d', () => {
  let p = emptyPenPath();
  p = appendPoint(p, { x: 20, y: 180 });
  p = appendPoint(p, { x: 120, y: 40 }, { x: 170, y: 40 });
  p = appendPoint(p, { x: 260, y: 180 });
  p = setClosed(p, true);
  const back = penFromPathD(penToPathD(p)) as PenPath;
  assert.equal(back.closed, true);
  assert.equal(back.points.length, 3);
  back.points.forEach((q, i) => {
    assert.ok(near(q.x, p.points[i].x) && near(q.y, p.points[i].y));
  });
  assert.deepEqual(back.points[1].out, { x: 170, y: 40 });
  assert.deepEqual(back.points[1].in, { x: 70, y: 40 });
  assert.equal(back.points[1].kind, 'smooth'); // collinear handles read back as smooth
  assert.equal(penToPathD(back), penToPathD(p));
});

test('moving an anchor carries its handles and leaves the original untouched', () => {
  const p = convertPoint(triangle(), 1, 'smooth');
  const before = JSON.stringify(p);
  const moved = movePoint(p, 1, { x: 130, y: 30 });
  assert.equal(JSON.stringify(p), before); // pure: one gesture, one commit, one undo step
  assert.equal(moved.points[1].x, 130);
  assert.ok(near((moved.points[1].out as { x: number }).x - (p.points[1].out as { x: number }).x, 20));
  assert.ok(near((moved.points[1].in as { y: number }).y - (p.points[1].in as { y: number }).y, 20));
  assert.equal(movePoint(p, 9, { x: 0, y: 0 }), p);
});

test('a smooth handle keeps the other side on its line, at its own length', () => {
  const p: PenPath = {
    closed: false,
    points: [cornerPoint(0, 100), { x: 100, y: 100, in: { x: 60, y: 100 }, out: { x: 130, y: 100 }, kind: 'smooth' }, cornerPoint(200, 100)],
  };
  const moved = moveHandle(p, 1, 'out', { x: 100, y: 160 });
  const inn = moved.points[1].in as { x: number; y: number };
  assert.ok(near(inn.x, 100) && near(inn.y, 60), JSON.stringify(inn)); // opposite, still 40 long
  const broken = moveHandle(p, 1, 'out', { x: 100, y: 160 }, { breakSymmetry: true });
  assert.equal(broken.points[1].kind, 'corner');
  assert.deepEqual(broken.points[1].in, { x: 60, y: 100 });
  const dropped = moveHandle(p, 1, 'out', { x: 100, y: 100 });
  assert.equal(dropped.points[1].out, null);
});

test('corner to smooth to corner', () => {
  const smooth = convertPoint(triangle(), 2, 'smooth');
  assert.equal(smooth.points[2].kind, 'smooth');
  assert.ok(smooth.points[2].in && smooth.points[2].out);
  // Tangent from the neighbours: the handles sit on one line through the anchor.
  const q = smooth.points[2];
  assert.ok(near((q.in as { x: number }).x + (q.out as { x: number }).x, 2 * q.x));
  const corner = convertPoint(smooth, 2, 'corner');
  assert.deepEqual(corner.points[2], cornerPoint(60, 90));
  const open: PenPath = { closed: false, points: [cornerPoint(0, 0), cornerPoint(100, 50), cornerPoint(200, 0)] };
  assert.equal(convertPoint(open, 0, 'smooth').points[0].in, null); // an open end has one side
  assert.ok(convertPoint(open, 0, 'smooth').points[0].out);
});

test('removing anchors never leaves an unusable path', () => {
  const p = removePoint(triangle(), 1);
  assert.equal(p.points.length, 2);
  assert.equal(p.closed, false); // two anchors cannot stay closed
  assert.equal(removePoint(p, 7), p);
  assert.equal(removePoint({ closed: false, points: [cornerPoint(0, 0)] }, 0).points.length, 1);
});

test('inserting on a curve adds an anchor without changing the drawing', () => {
  const p: PenPath = {
    closed: false,
    points: [
      { x: 0, y: 100, in: null, out: { x: 60, y: 0 }, kind: 'corner' },
      { x: 200, y: 100, in: { x: 140, y: 0 }, out: null, kind: 'corner' },
    ],
  };
  const split = insertPointOnSegment(p, 0, 0.5);
  assert.equal(split.points.length, 3);
  assert.ok(near(split.points[1].x, 100, 0.001));
  assert.ok(near(split.points[1].y, 25, 0.001)); // the real middle of the cubic
  const a = penBounds(p) as { x: number; y: number; width: number; height: number };
  const b = penBounds(split) as typeof a;
  (['x', 'y', 'width', 'height'] as const).forEach((k) => assert.ok(near(a[k], b[k], 0.05), `${k} ${a[k]} ${b[k]}`));
  const line = insertPointOnSegment(triangle(), 0, 0.25);
  assert.deepEqual(line.points[1], cornerPoint(35, 10));
  const closing = insertPointOnSegment(triangle(), 2, 0.5); // the segment back to the start
  assert.equal(closing.points.length, 4);
  assert.deepEqual(closing.points[3], cornerPoint(35, 50));
  assert.equal(insertPointOnSegment(p, 4, 0.5), p);
});

test('the layer box is the real bounds, so the renderer draws it 1:1', () => {
  const layer = penToLayer(triangle()) as { d: string; x: number; y: number; width: number; height: number };
  assert.deepEqual(
    { x: layer.x, y: layer.y, width: layer.width, height: layer.height },
    { x: 10, y: 10, width: 100, height: 80 },
  );
  // Bounds include the curve itself, not only the anchors.
  const arch: PenPath = {
    closed: false,
    points: [
      { x: 0, y: 100, in: null, out: { x: 0, y: 0 }, kind: 'corner' },
      { x: 200, y: 100, in: { x: 200, y: 0 }, out: null, kind: 'corner' },
    ],
  };
  const box = penToLayer(arch) as typeof layer;
  assert.ok(near(box.y, 25, 0.01), String(box.y));
  assert.ok(near(box.height, 75, 0.01));
  // A flat line still gets a box the schema accepts, centred on the line.
  const flat = penToLayer({ closed: false, points: [cornerPoint(10, 40), cornerPoint(210, 40)] }) as typeof layer;
  assert.deepEqual({ x: flat.x, y: flat.y, width: flat.width, height: flat.height }, { x: 10, y: 39.5, width: 200, height: 1 });
  assert.equal(penToLayer(emptyPenPath()), null);
});

test('a stored layer comes back in canvas pixels, resized preset included', () => {
  const layer = penToLayer(triangle()) as { d: string; x: number; y: number; width: number; height: number };
  const back = penFromLayer(layer.d, layer) as PenPath;
  assert.deepEqual(back.points.map((q) => [q.x, q.y]), [[10, 10], [110, 10], [60, 90]]);
  // A 0..100 preset stretched into a 400x200 box at 50,20: anchors follow the drawing.
  const stretched = penFromLayer('M0 0 L100 0 L50 100 Z', { x: 50, y: 20, width: 400, height: 200 }) as PenPath;
  assert.deepEqual(stretched.points.map((q) => [q.x, q.y]), [[50, 20], [450, 20], [250, 220]]);
  // Editing it and writing it back does not rescale what was not touched.
  const edited = penToLayer(movePoint(stretched, 2, { x: 250, y: 260 })) as typeof layer;
  assert.deepEqual({ x: edited.x, y: edited.y, width: edited.width, height: edited.height }, { x: 50, y: 20, width: 400, height: 240 });
  assert.equal(penFromLayer('M0 0 L10 0 L10 10 Z M20 20 L30 20 L30 30 Z', layer), null);
  assert.ok(parsePath(edited.d).segs.length >= 3);
});
