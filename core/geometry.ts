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

type Group = Extract<Layer, { type: 'group' }>;
type Child = Group['children'][number];

/**
 * Children of a group placed by its auto-layout (row/column), in group-local coordinates. Their stored x/y are
 * ignored; positions come from gap/padding/align/justify. Without a layout the children are returned unchanged.
 */
export function laidOutChildren(g: Group): Child[] {
  if (!g.layout || g.layout === 'none') return g.children;
  const row = g.layout === 'row';
  const pad = g.padding ?? 0;
  const gap = g.gap ?? 0;
  const align = g.align ?? 'start';
  const justify = g.justify ?? 'start';
  const innerMain = (row ? g.width : g.height) - 2 * pad;
  const innerCross = (row ? g.height : g.width) - 2 * pad;
  const kids = g.children.map((c) => ({ ...c }));
  const mainSize = (c: Child) => (row ? c.width : c.height);
  const crossSize = (c: Child) => (row ? c.height : c.width);
  const total = kids.reduce((s, c) => s + mainSize(c), 0) + gap * Math.max(0, kids.length - 1);
  const free = Math.max(0, innerMain - total);
  let pos = pad + (justify === 'center' ? free / 2 : justify === 'end' ? free : 0);
  const between = justify === 'space-between' && kids.length > 1 ? free / (kids.length - 1) : 0;
  for (const c of kids) {
    if (align === 'stretch') { if (row) c.height = innerCross; else c.width = innerCross; }
    const cs = crossSize(c);
    const cross = pad + (align === 'center' ? (innerCross - cs) / 2 : align === 'end' ? innerCross - cs : 0);
    if (row) { c.x = Math.round(pos); c.y = Math.round(cross); } else { c.y = Math.round(pos); c.x = Math.round(cross); }
    pos += mainSize(c) + gap + between;
  }
  return kids;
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
