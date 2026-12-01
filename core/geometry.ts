import type { Document, Layer } from './schema';
import type { Rect } from './presets';

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Axis-aligned bounding box of a (possibly rotated) layer. */
export function layerBounds(l: Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation'>): Rect {
  if (!l.rotation) return { x: l.x, y: l.y, width: l.width, height: l.height };
  const cx = l.x + l.width / 2;
  const cy = l.y + l.height / 2;
  const c = Math.abs(Math.cos(rad(l.rotation)));
  const s = Math.abs(Math.sin(rad(l.rotation)));
  const w = l.width * c + l.height * s;
  const h = l.width * s + l.height * c;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

/** Point in the layer's local, unrotated box coordinates. */
export function toLocal(l: Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation'>, px: number, py: number) {
  const cx = l.x + l.width / 2;
  const cy = l.y + l.height / 2;
  const a = -rad(l.rotation);
  const dx = px - cx;
  const dy = py - cy;
  return {
    x: dx * Math.cos(a) - dy * Math.sin(a) + l.width / 2,
    y: dx * Math.sin(a) + dy * Math.cos(a) + l.height / 2,
  };
}

type Box = Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation'>;

/**
 * Where a group child really is on the canvas: its center turned around the group center by the group's
 * rotation, and the two rotations added. Children are stored relative to the unrotated group box.
 */
export function childToCanvas(group: Box, child: Box) {
  const a = rad(group.rotation);
  const lx = child.x + child.width / 2 - group.width / 2;
  const ly = child.y + child.height / 2 - group.height / 2;
  const cx = group.x + group.width / 2 + lx * Math.cos(a) - ly * Math.sin(a);
  const cy = group.y + group.height / 2 + lx * Math.sin(a) + ly * Math.cos(a);
  let rotation = child.rotation + group.rotation;
  rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
  const r = (n: number) => Math.round(n * 100) / 100;
  return { x: r(cx - child.width / 2), y: r(cy - child.height / 2), rotation: r(rotation) };
}

export function hitTest(doc: Document, px: number, py: number, includeLocked = false): Layer | undefined {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i];
    if (!l.visible || (l.locked && !includeLocked)) continue;
    const p = toLocal(l, px, py);
    if (p.x >= 0 && p.y >= 0 && p.x <= l.width && p.y <= l.height) return l;
  }
  return undefined;
}

export const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

export const intersection = (a: Rect, b: Rect): Rect | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width);
  const bt = Math.min(a.y + a.height, b.y + b.height);
  return r > x && bt > y ? { x, y, width: r - x, height: bt - y } : null;
};
