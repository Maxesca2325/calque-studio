// Editing an existing pen path with a finger, as pure state: hit targets,
// one drag gesture, and the point actions, with no DOM in it, so the phone
// behaviour is testable like penDraft.ts.
//
// Commit model, chosen to match the rest of the editor: moving or resizing a
// layer previews transiently and commits once when the finger lifts, and so
// does every edit here. One drag, one insertion, one deletion, one conversion
// is one document commit and therefore one undo step; the undo and redo
// buttons stay live during the session and the anchors simply re-derive from
// the layer. Creation (penDraft) keeps its Terminer/Annuler session because
// nothing exists yet; an existing shape never needs a session to lose.
//
// Targets are in SCREEN pixels and every function takes the camera scale, so
// an anchor is as easy to grab zoomed out as zoomed in. Handles belong to the
// selected anchor only: on a phone, every handle at once is a thicket nobody
// can aim into, and selecting a point first is one tap.
//
// One sub-path only, as in pen.ts: a compound path with holes returns null
// here and stays on the raw `d` field, never half-opened.

import {
  convertPoint, insertPointOnSegment, moveHandle, movePoint, penFromLayer,
  penToLayer, removePoint, setClosed,
  type PenBox, type PenPath, type PenPoint, type PenXY,
} from './pen';

/** Radius of an anchor's touch target, screen px (56px across). */
export const PEN_ANCHOR_PX = 28;
/** Radius of a handle's touch target, screen px. */
export const PEN_HANDLE_PX = 28;
/** A touch this close to the outline (screen px) adds a point on it. */
export const PEN_SEGMENT_PX = 24;
/** Finger travel before a tap becomes a drag, screen px, as for moving a layer. */
export const PEN_EDIT_DRAG_PX = 4;

const dist = (a: PenXY, b: PenXY) => Math.hypot(b.x - a.x, b.y - a.y);
const safeScale = (scale: number) => (Number.isFinite(scale) && scale > 0 ? scale : 1);
const valid = (path: PenPath, i: number | null): i is number =>
  i !== null && Number.isInteger(i) && i >= 0 && i < path.points.length;

/**
 * A stored shape layer as editable anchors in canvas pixels, or null when the
 * pen cannot open it (holes, several sub-paths, unreadable data). A rotated
 * layer has its rotation baked into the points, around the same centre the
 * renderer rotates around, so the anchors land exactly on the drawing; the
 * commit writes rotation 0 back (penEditLayerProps) and nothing jumps.
 */
export function penEditFromLayer(d: string, box: PenBox, rotation = 0): PenPath | null {
  const path = penFromLayer(d, box);
  if (!path || !Number.isFinite(rotation) || !rotation) return path;
  const a = (rotation * Math.PI) / 180;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const turn = (p: PenXY): PenXY => ({
    x: cx + (p.x - cx) * Math.cos(a) - (p.y - cy) * Math.sin(a),
    y: cy + (p.x - cx) * Math.sin(a) + (p.y - cy) * Math.cos(a),
  });
  return {
    closed: path.closed,
    points: path.points.map((p) => ({ ...p, ...turn(p), in: p.in && turn(p.in), out: p.out && turn(p.out) })),
  };
}

/** What one edit commit writes: the `d`, its real box, and rotation baked away. */
export function penEditLayerProps(path: PenPath) {
  const box = penToLayer(path);
  // The schema caps d at 20 000 characters; refuse here rather than fail a commit silently.
  return box && box.d.length <= 20000 ? { ...box, rotation: 0 } : null;
}

export type PenEditTarget =
  | { kind: 'anchor'; index: number }
  | { kind: 'handle'; index: number; side: 'in' | 'out' }
  | { kind: 'segment'; segment: number; t: number; at: PenXY };

const cubicAt = (a: PenPoint, b: PenPoint, t: number): PenXY => {
  const c1 = a.out ?? a;
  const c2 = b.in ?? b;
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  const p = [a, c1, c2, b];
  return {
    x: w.reduce((s, k, i) => s + k * p[i].x, 0),
    y: w.reduce((s, k, i) => s + k * p[i].y, 0),
  };
};

/** Closest parameter on one segment: analytic for a line, sampled then refined for a curve. */
function closestOnSegment(a: PenPoint, b: PenPoint, at: PenXY): { t: number; at: PenXY; d: number } {
  if (!a.out && !b.in) {
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    const t = len2 ? Math.max(0, Math.min(1, ((at.x - a.x) * vx + (at.y - a.y) * vy) / len2)) : 0;
    const p = { x: a.x + vx * t, y: a.y + vy * t };
    return { t, at: p, d: dist(p, at) };
  }
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i <= 48; i++) {
    const d = dist(cubicAt(a, b, i / 48), at);
    if (d < bestD) { bestD = d; best = i / 48; }
  }
  // Narrow around the best sample; distance along that short stretch is well behaved.
  let lo = Math.max(0, best - 1 / 48);
  let hi = Math.min(1, best + 1 / 48);
  for (let i = 0; i < 28; i++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (dist(cubicAt(a, b, m1), at) <= dist(cubicAt(a, b, m2), at)) hi = m2; else lo = m1;
  }
  const t = (lo + hi) / 2;
  const p = cubicAt(a, b, t);
  return { t, at: p, d: dist(p, at) };
}

/**
 * What a touch grabs. The selected anchor's handles and every anchor compete
 * by real distance inside their wide targets, so a finger on an anchor never
 * steals a short handle beside it; only when no point is in reach does the
 * outline itself answer, with the exact place a new point would land.
 */
export function penEditHit(path: PenPath, selected: number | null, at: PenXY, scale: number): PenEditTarget | null {
  const s = safeScale(scale);
  let target: PenEditTarget | null = null;
  let best = Infinity;
  const offer = (t: PenEditTarget, p: PenXY, radius: number) => {
    const d = dist(p, at) * s;
    if (d <= radius && d < best) { best = d; target = t; }
  };
  if (valid(path, selected)) {
    const p = path.points[selected];
    for (const side of ['in', 'out'] as const) if (p[side]) offer({ kind: 'handle', index: selected, side }, p[side] as PenXY, PEN_HANDLE_PX);
  }
  path.points.forEach((p, i) => offer({ kind: 'anchor', index: i }, p, PEN_ANCHOR_PX));
  if (target) return target;

  const n = path.points.length;
  const segments = path.closed && n >= 3 ? n : n - 1;
  let seg: PenEditTarget | null = null;
  let segD = Infinity;
  for (let i = 0; i < segments; i++) {
    const c = closestOnSegment(path.points[i], path.points[(i + 1) % n], at);
    if (c.d * s <= PEN_SEGMENT_PX && c.d < segD) { segD = c.d; seg = { kind: 'segment', segment: i, t: c.t, at: c.at }; }
  }
  return seg;
}

export interface PenEditDrag {
  /** The path the gesture started from, insertion included. Every move recomputes from it. */
  base: PenPath;
  /** The path under the finger right now. */
  path: PenPath;
  index: number;
  grab: 'anchor' | 'in' | 'out';
  /** Finger minus grabbed point, so a wide target never makes the point jump to the finger. */
  offset: PenXY;
  press: PenXY;
  inserted: boolean;
  moved: boolean;
}

/**
 * Finger down. An anchor selects itself and starts its drag, a handle of the
 * selected anchor starts its own, the outline inserts a point exactly there
 * (de Casteljau, the drawing does not change) and hands it to the same
 * gesture, so tap-to-add and add-then-pull are one motion. Empty canvas only
 * clears the selection: it never adds or moves anything.
 */
export function penEditPress(
  path: PenPath, selected: number | null, at: PenXY, scale: number,
): { selected: number | null; drag: PenEditDrag | null } {
  const hit = penEditHit(path, selected, at, scale);
  if (!hit) return { selected: null, drag: null };
  if (hit.kind === 'segment') {
    const base = insertPointOnSegment(path, hit.segment, hit.t);
    const index = hit.segment + 1;
    if (base.points.length !== path.points.length + 1) return { selected, drag: null };
    const p = base.points[index];
    return {
      selected: index,
      drag: { base, path: base, index, grab: 'anchor', offset: { x: at.x - p.x, y: at.y - p.y }, press: { ...at }, inserted: true, moved: false },
    };
  }
  const p = path.points[hit.index];
  const grabbed = hit.kind === 'handle' ? (p[hit.side] as PenXY) : p;
  return {
    selected: hit.index,
    drag: {
      base: path, path, index: hit.index, grab: hit.kind === 'handle' ? hit.side : 'anchor',
      offset: { x: at.x - grabbed.x, y: at.y - grabbed.y }, press: { ...at }, inserted: false, moved: false,
    },
  };
}

/**
 * Finger moving. Below the drag threshold the path is the base again, so a
 * tap that shakes, or a drag brought back to its start, commits nothing.
 * A smooth anchor keeps its handles on one line (moveHandle); breaking that
 * symmetry is the corner conversion, not a hidden gesture.
 */
export function penEditDragTo(drag: PenEditDrag, at: PenXY, scale: number): PenEditDrag {
  if (dist(drag.press, at) * safeScale(scale) < PEN_EDIT_DRAG_PX) {
    return drag.moved ? { ...drag, path: drag.base, moved: false } : drag;
  }
  const to = { x: at.x - drag.offset.x, y: at.y - drag.offset.y };
  const path = drag.grab === 'anchor'
    ? movePoint(drag.base, drag.index, to)
    : moveHandle(drag.base, drag.index, drag.grab, to);
  return { ...drag, path, moved: true };
}

/** Finger up: the path to commit, or null when the gesture changed nothing (a plain tap). */
export const penEditRelease = (drag: PenEditDrag): PenPath | null =>
  drag.inserted || drag.moved ? drag.path : null;

/** A closed shape keeps three anchors and an open one two: deleting never makes the shape vanish. */
export const penEditCanDelete = (path: PenPath, index: number | null): boolean =>
  valid(path, index) && path.points.length > (path.closed ? 3 : 2);

export function penEditDelete(path: PenPath, index: number | null): { path: PenPath; selected: number | null } | null {
  if (!penEditCanDelete(path, index) || !valid(path, index)) return null;
  const next = removePoint(path, index);
  return { path: next, selected: Math.min(index, next.points.length - 1) };
}

/**
 * Coin <-> doux for the selected anchor. Smoothing derives handles from the
 * neighbours, a corner drops both handles so both sides go straight; the
 * anchor itself never moves.
 */
export function penEditConvert(path: PenPath, index: number | null): PenPath | null {
  if (!valid(path, index)) return null;
  const p = path.points[index];
  const next = convertPoint(path, index, p.kind === 'smooth' ? 'corner' : 'smooth');
  return next.points[index].kind === p.kind && !p.in && !p.out ? null : next;
}

export const penEditCanToggleClosed = (path: PenPath): boolean => path.closed || path.points.length >= 3;

/**
 * Close or reopen. Reopening drops the closing segment from the stored `d`,
 * so handles that only faced it do not survive a later re-close: the closing
 * edge comes back straight, ready to be pulled again.
 */
export function penEditToggleClosed(path: PenPath): PenPath | null {
  return penEditCanToggleClosed(path) ? setClosed(path, !path.closed) : null;
}
