// Pen creation gesture, as pure state: what a finger (or a mouse) does to a
// path being drawn, with no DOM in it, so the phone behaviour is testable.
//
// Thresholds are in SCREEN pixels and every function takes the camera scale
// (screen px per canvas px): the close target and the drag threshold feel
// the same under the finger at any zoom, instead of shrinking when the
// canvas is zoomed out. Nothing here writes a layer: the editor previews
// the draft freely, then commits once through penDraftLayer(), so drawing
// is one undo step and cancelling leaves nothing behind.

import {
  appendPoint, emptyPenPath, penToLayer, setClosed,
  type PenPath, type PenXY,
} from './pen';

/** Radius of the first anchor's touch target, screen px (60px across). */
export const PEN_CLOSE_PX = 30;
/** Finger travel before a tap becomes a curve drag, screen px. Below it, a shaky tap stays a corner. */
export const PEN_DRAG_PX = 10;
/** A tap this close to the last anchor (screen px) is the same point twice, not a segment. */
export const PEN_SAME_PX = 6;

export interface PenDraft {
  path: PenPath;
  /** Anchor under the finger right now: where it was pressed, and where the finger is. */
  pending: { at: PenXY; drag: PenXY } | null;
}

export const newPenDraft = (): PenDraft => ({ path: emptyPenPath(), pending: null });

const dist = (a: PenXY, b: PenXY) => Math.hypot(b.x - a.x, b.y - a.y);
const safeScale = (scale: number) => (Number.isFinite(scale) && scale > 0 ? scale : 1);

/** True when touching here closes the shape: three anchors at least, inside the first one's target. */
export function penCanClose(draft: PenDraft, at: PenXY, scale: number): boolean {
  const { points, closed } = draft.path;
  return !closed && points.length >= 3 && dist(points[0], at) * safeScale(scale) <= PEN_CLOSE_PX;
}

/**
 * Finger down. On the first anchor it closes the shape (and nothing else:
 * the editor still waits for Terminer, so Annuler can leave nothing).
 * Anywhere else it starts a pending anchor. A closed draft and a second
 * press while one is pending are ignored.
 */
export function penPress(draft: PenDraft, at: PenXY, scale: number): PenDraft {
  if (draft.pending || draft.path.closed) return draft;
  if (penCanClose(draft, at, scale)) return { path: setClosed(draft.path, true), pending: null };
  return { ...draft, pending: { at: { ...at }, drag: { ...at } } };
}

/** Finger moving: the pending anchor's handles follow it. No pending anchor, no change. */
export function penDrag(draft: PenDraft, at: PenXY): PenDraft {
  if (!draft.pending) return draft;
  return { ...draft, pending: { ...draft.pending, drag: { ...at } } };
}

/**
 * Finger up: a tap is a corner, a real drag is a smooth anchor whose
 * handles mirror the drag (appendPoint). Tapping the last anchor again
 * adds nothing, so no zero-length segment reaches the stored path.
 */
export function penRelease(draft: PenDraft, at: PenXY, scale: number): PenDraft {
  if (!draft.pending) return draft;
  const s = safeScale(scale);
  const { at: anchor } = draft.pending;
  const last = draft.path.points[draft.path.points.length - 1];
  if (last && dist(last, anchor) * s < PEN_SAME_PX) return { ...draft, pending: null };
  const curved = dist(anchor, at) * s >= PEN_DRAG_PX;
  return { path: appendPoint(draft.path, anchor, curved ? at : null), pending: null };
}

/**
 * Drop the anchor under the finger, keep the rest. This is the pinch
 * guard: when a second finger lands, the editor cancels the pending
 * anchor and hands the gesture to the camera, so zooming mid-drawing
 * never plants a point.
 */
export function penCancelPending(draft: PenDraft): PenDraft {
  return draft.pending ? { ...draft, pending: null } : draft;
}

/**
 * One step back inside the drawing: a closed shape reopens first (its
 * points stay), then anchors come off one by one. This is draft history,
 * not document undo: nothing was committed yet.
 */
export function penUndoPoint(draft: PenDraft): PenDraft {
  if (draft.pending) return { ...draft, pending: null };
  if (draft.path.closed) return { path: setClosed(draft.path, false), pending: null };
  if (!draft.path.points.length) return draft;
  return { path: { ...draft.path, points: draft.path.points.slice(0, -1) }, pending: null };
}

export const penCanFinish = (draft: PenDraft): boolean => !draft.pending && draft.path.points.length >= 2;

/**
 * What to draw on screen: the path so far, plus the anchor under the
 * finger (its curve forming live), or, with a mouse and no finger down,
 * the segment that would follow the cursor. The drag threshold applies
 * here too, so the preview never promises a curve the release would drop.
 */
export function penPreviewPath(draft: PenDraft, scale: number, hover?: PenXY | null): PenPath {
  const s = safeScale(scale);
  if (draft.pending) {
    const { at, drag } = draft.pending;
    return appendPoint(draft.path, at, dist(at, drag) * s >= PEN_DRAG_PX ? drag : null);
  }
  if (hover && !draft.path.closed && draft.path.points.length && !penCanClose(draft, hover, s)) {
    return appendPoint(draft.path, hover);
  }
  if (hover && penCanClose(draft, hover, s)) return setClosed(draft.path, true);
  return draft.path;
}

/**
 * The shape layer fields Terminer commits, or null when there is nothing
 * to create. Closed: the same yellow fill every added shape starts with.
 * Open: no fill (a fill would invent a closing edge the user never drew),
 * a round-capped stroke thick enough to see on the canvas. Both are plain
 * shape settings, editable afterwards in Couleur and Contour.
 */
export function penDraftLayer(path: PenPath, canvasMin: number) {
  const box = penToLayer(path);
  if (!box) return null;
  const width = Math.max(4, Math.min(16, Math.round((Number.isFinite(canvasMin) ? canvasMin : 1000) * 0.008)));
  return {
    ...box,
    fillRule: 'nonzero' as const,
    fill: path.closed ? { type: 'solid' as const, color: '#ffd400' } : null,
    stroke: path.closed ? null : { color: '#ffd400', width, lineCap: 'round' as const, lineJoin: 'round' as const },
  };
}
