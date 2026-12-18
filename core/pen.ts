// Pen tool model: anchors with cubic Bezier handles, edited in canvas coordinates.
//
// No new schema field. A pen path serialises to the SVG path data (`d`) a
// shape layer already stores (core/schema.ts, shape: "path"), so rendering,
// export, fill rules, strokes and clipped-group masks (core/render.ts) work
// unchanged, and every path drawn before the pen existed stays readable.
// penFromPathD() is the way back in for those older paths.
//
// Coordinates: the editor works in canvas pixels. tracePath() stretches a
// path's real bounds to fill its layer box, so a layer must never be written
// from raw points alone: penToLayer() returns the `d` together with the box
// equal to its bounds (1:1, nothing jumps), and penFromLayer() maps a stored
// `d` back through its box into canvas pixels. Moving one anchor therefore
// rewrites box and `d` in the same commit, instead of silently rescaling the
// whole shape.
//
// Every function is pure and returns a new path, so one editor gesture can be
// previewed freely and committed once (one undo step, like every other layer
// edit). One sub-path only: holes and compound paths stay on the raw `d`
// field, and penFromPathD() returns null for them rather than mangling them.

import { parsePath, type Bounds } from './path';

export interface PenXY { x: number; y: number }

export interface PenPoint {
  x: number;
  y: number;
  /** Control point of the segment arriving here. Null = that side is straight. */
  in: PenXY | null;
  /** Control point of the segment leaving here. Null = that side is straight. */
  out: PenXY | null;
  /** smooth: the two handles stay on one line through the anchor. corner: independent, or none. */
  kind: 'corner' | 'smooth';
}

export interface PenPath { points: PenPoint[]; closed: boolean }

export interface PenBox { x: number; y: number; width: number; height: number }

const fin = (v: number) => (Number.isFinite(v) ? v : 0);
const pt = (p: PenXY): PenXY => ({ x: fin(p.x), y: fin(p.y) });
const same = (a: PenXY, b: PenXY) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
const lerp = (a: PenXY, b: PenXY, t: number): PenXY => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const clone = (p: PenPoint): PenPoint => ({ ...p, in: p.in && { ...p.in }, out: p.out && { ...p.out } });
const valid = (path: PenPath, i: number) => Number.isInteger(i) && i >= 0 && i < path.points.length;

export const cornerPoint = (x: number, y: number): PenPoint =>
  ({ x: fin(x), y: fin(y), in: null, out: null, kind: 'corner' });

export const emptyPenPath = (): PenPath => ({ points: [], closed: false });

/**
 * Add an anchor at the end, as a tap does. With `drag` (the finger kept
 * moving), the anchor is smooth: `out` follows the drag and `in` is its
 * mirror, the classic pen gesture. A drag ending on the anchor stays a corner.
 */
export function appendPoint(path: PenPath, at: PenXY, drag?: PenXY | null): PenPath {
  const a = pt(at);
  const d = drag ? pt(drag) : null;
  const point: PenPoint = d && !same(a, d)
    ? { ...a, out: d, in: { x: 2 * a.x - d.x, y: 2 * a.y - d.y }, kind: 'smooth' }
    : cornerPoint(a.x, a.y);
  return { ...path, points: [...path.points.map(clone), point] };
}

/** Remove one anchor. Out-of-range indexes and the last remaining point are left alone. */
export function removePoint(path: PenPath, index: number): PenPath {
  if (!valid(path, index) || path.points.length <= 1) return path;
  const points = path.points.filter((_, i) => i !== index).map(clone);
  return { points, closed: path.closed && points.length >= 3 };
}

/** Move an anchor; its handles travel with it, so the curve keeps its shape. */
export function movePoint(path: PenPath, index: number, to: PenXY): PenPath {
  if (!valid(path, index)) return path;
  const t = pt(to);
  return {
    ...path,
    points: path.points.map((p, i) => {
      if (i !== index) return clone(p);
      const dx = t.x - p.x, dy = t.y - p.y;
      const shift = (h: PenXY | null) => h && { x: h.x + dx, y: h.y + dy };
      return { ...p, ...t, in: shift(p.in), out: shift(p.out) };
    }),
  };
}

/**
 * Move one handle. On a smooth anchor the opposite handle is kept on the same
 * line through the anchor, at its own length, unless `breakSymmetry` is set
 * (the "break the handles" gesture), which turns the anchor into a corner.
 * Dragging a handle onto its anchor removes that handle.
 */
export function moveHandle(
  path: PenPath, index: number, side: 'in' | 'out', to: PenXY, opts: { breakSymmetry?: boolean } = {},
): PenPath {
  if (!valid(path, index)) return path;
  const t = pt(to);
  return {
    ...path,
    points: path.points.map((p, i) => {
      if (i !== index) return clone(p);
      const next = clone(p);
      const other = side === 'in' ? 'out' : 'in';
      next[side] = same(next, t) ? null : t;
      if (opts.breakSymmetry) next.kind = 'corner';
      else if (next.kind === 'smooth' && next[side] && next[other]) {
        const dx = t.x - next.x, dy = t.y - next.y;
        const len = Math.hypot(dx, dy);
        const keep = Math.hypot(next[other].x - next.x, next[other].y - next.y);
        if (len > 1e-9) next[other] = { x: next.x - (dx / len) * keep, y: next.y - (dy / len) * keep };
      }
      if (!next.in && !next.out) next.kind = 'corner';
      return next;
    }),
  };
}

/**
 * Corner <-> smooth. Smoothing derives handles from the neighbours
 * (Catmull-Rom tangent, one sixth of neighbour to neighbour), so the curve
 * passes through the anchor without a kink; an open end uses its one
 * neighbour. Making a corner drops both handles: both sides become straight.
 */
export function convertPoint(path: PenPath, index: number, kind: 'corner' | 'smooth'): PenPath {
  if (!valid(path, index)) return path;
  const n = path.points.length;
  const at = (i: number) => path.points[path.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))];
  return {
    ...path,
    points: path.points.map((p, i) => {
      if (i !== index) return clone(p);
      if (kind === 'corner' || n < 2) return { ...p, in: null, out: null, kind: 'corner' as const };
      const prev = at(i - 1), next = at(i + 1);
      const tx = (next.x - prev.x) / 6, ty = (next.y - prev.y) / 6;
      if (Math.hypot(tx, ty) < 1e-9) return { ...p, in: null, out: null, kind: 'corner' as const };
      return {
        ...p, kind: 'smooth' as const,
        in: !path.closed && i === 0 ? null : { x: p.x - tx, y: p.y - ty },
        out: !path.closed && i === n - 1 ? null : { x: p.x + tx, y: p.y + ty },
      };
    }),
  };
}

/** Close or reopen. Closing needs three anchors; the closing segment keeps any handles facing it. */
export function setClosed(path: PenPath, closed: boolean): PenPath {
  return { points: path.points.map(clone), closed: closed && path.points.length >= 3 };
}

/**
 * Insert an anchor on segment `segment` (from that anchor to the next, the
 * closing segment included) at t in 0..1, without changing the drawing:
 * de Casteljau subdivision for a curve, a plain corner on a straight line.
 */
export function insertPointOnSegment(path: PenPath, segment: number, t: number): PenPath {
  const n = path.points.length;
  const last = path.closed ? n - 1 : n - 2;
  if (!Number.isInteger(segment) || segment < 0 || segment > last) return path;
  const k = Math.max(0.01, Math.min(0.99, Number.isFinite(t) ? t : 0.5));
  const j = (segment + 1) % n;
  const points = path.points.map(clone);
  const a = points[segment], b = points[j];
  let mid: PenPoint;
  if (!a.out && !b.in) {
    const m = lerp(a, b, k);
    mid = cornerPoint(m.x, m.y);
  } else {
    const c1 = a.out ?? { x: a.x, y: a.y };
    const c2 = b.in ?? { x: b.x, y: b.y };
    const p01 = lerp(a, c1, k), p12 = lerp(c1, c2, k), p23 = lerp(c2, b, k);
    const p012 = lerp(p01, p12, k), p123 = lerp(p12, p23, k);
    const m = lerp(p012, p123, k);
    a.out = same(a, p01) ? null : p01;
    b.in = same(b, p23) ? null : p23;
    mid = { ...m, in: same(m, p012) ? null : p012, out: same(m, p123) ? null : p123, kind: 'smooth' };
  }
  points.splice(segment + 1, 0, mid);
  return { ...path, points };
}

const num = (v: number, precision: number) => {
  const r = Number(fin(v).toFixed(precision));
  return String(r === 0 ? 0 : r);
};

/**
 * SVG path data, M / L / C / Z only: exactly what parsePath() and the schema
 * already accept. A segment is a curve when either facing handle exists; a
 * missing handle sits on its own anchor. Fewer than two anchors draw nothing.
 */
export function penToPathD(path: PenPath, precision = 2): string {
  const { points, closed } = path;
  if (points.length < 2) return '';
  const f = (v: number) => num(v, precision);
  const seg = (a: PenPoint, b: PenPoint) => (!a.out && !b.in
    ? `L${f(b.x)} ${f(b.y)}`
    : `C${f((a.out ?? a).x)} ${f((a.out ?? a).y)} ${f((b.in ?? b).x)} ${f((b.in ?? b).y)} ${f(b.x)} ${f(b.y)}`);
  const parts = [`M${f(points[0].x)} ${f(points[0].y)}`];
  for (let i = 1; i < points.length; i++) parts.push(seg(points[i - 1], points[i]));
  if (closed && points.length >= 3) {
    const a = points[points.length - 1], b = points[0];
    if (a.out || b.in) parts.push(seg(a, b));
    parts.push('Z');
  }
  return parts.join(' ');
}

/**
 * A stored `d` back into anchors, for paths drawn before the pen or typed by
 * hand. parsePath() has already turned H/V/S/Q/T/A into lines and cubics, so
 * an old preset opens with real handles. Null when the path is not one
 * editable sub-path (holes, several M, unreadable data): the caller keeps the
 * raw `d` field instead of losing part of the drawing.
 */
export function penFromPathD(d: string): PenPath | null {
  let segs;
  try { segs = parsePath(d).segs; } catch { return null; }
  if (segs.filter((s) => s.c === 'M').length !== 1 || segs[0].c !== 'M') return null;
  const points: PenPoint[] = [];
  let closed = false;
  for (const s of segs) {
    if (s.c === 'M') points.push(cornerPoint(s.x, s.y));
    else if (s.c === 'Z') closed = true;
    else {
      const prev = points[points.length - 1];
      const end = cornerPoint(s.x, s.y);
      if (s.c === 'C') {
        if (!same(prev, { x: s.x1, y: s.y1 })) prev.out = { x: s.x1, y: s.y1 };
        if (!same(end, { x: s.x2, y: s.y2 })) end.in = { x: s.x2, y: s.y2 };
      }
      points.push(end);
    }
  }
  // An explicit segment back to the start (most presets) is the closing
  // segment, not an extra anchor stacked on the first one.
  if (closed && points.length >= 3 && same(points[0], points[points.length - 1])) {
    const dup = points.pop() as PenPoint;
    points[0].in = dup.in;
  }
  if (points.length < 2) return null;
  for (const p of points) {
    if (p.in && p.out) {
      const ax = p.x - p.in.x, ay = p.y - p.in.y, bx = p.out.x - p.x, by = p.out.y - p.y;
      const cross = Math.abs(ax * by - ay * bx);
      const scale = Math.hypot(ax, ay) * Math.hypot(bx, by);
      p.kind = scale > 0 && cross / scale < 0.02 && ax * bx + ay * by > 0 ? 'smooth' : 'corner';
    }
  }
  return { points, closed: closed && points.length >= 3 };
}

/** Exact bounds (cubic extrema included), through the same parser the renderer uses. */
export function penBounds(path: PenPath): Bounds | null {
  const d = penToPathD(path);
  if (!d) return null;
  try { return parsePath(d).bounds; } catch { return null; }
}

/**
 * What a shape layer stores: the `d` plus the box equal to its real bounds,
 * so tracePath() draws it 1:1 where it was drawn. A flat path (a straight
 * horizontal or vertical line) gets a 1px box on that axis, the schema
 * minimum; tracePath() centres it there, hence the half pixel back.
 */
export function penToLayer(path: PenPath): { d: string } & PenBox | null {
  const d = penToPathD(path);
  const b = penBounds(path);
  if (!d || !b) return null;
  const flatX = !(b.width > 1e-9), flatY = !(b.height > 1e-9);
  return {
    d,
    x: flatX ? b.x - 0.5 : b.x,
    y: flatY ? b.y - 0.5 : b.y,
    width: Math.max(1, b.width),
    height: Math.max(1, b.height),
  };
}

/**
 * A stored shape layer back into canvas pixels, applying the same mapping
 * tracePath() renders with (bounds stretched to the box, flat axes centred),
 * so the anchors land exactly on the drawing on screen, even for a preset
 * that was resized since. Null for a path the pen cannot edit.
 */
export function penFromLayer(d: string, box: PenBox): PenPath | null {
  const path = penFromPathD(d);
  if (!path) return null;
  let b: Bounds;
  try { b = parsePath(d).bounds; } catch { return null; }
  const flatX = !(b.width > 1e-9), flatY = !(b.height > 1e-9);
  const kx = flatX ? 1 : box.width / b.width;
  const ky = flatY ? 1 : box.height / b.height;
  const X = (v: number) => box.x + (flatX ? box.width / 2 - b.x + v : (v - b.x) * kx);
  const Y = (v: number) => box.y + (flatY ? box.height / 2 - b.y + v : (v - b.y) * ky);
  const map = (h: PenXY | null) => h && { x: X(h.x), y: Y(h.y) };
  return {
    closed: path.closed,
    points: path.points.map((p) => ({ ...p, x: X(p.x), y: Y(p.y), in: map(p.in), out: map(p.out) })),
  };
}
