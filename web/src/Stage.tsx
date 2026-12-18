import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Document, Layer, TextLayer } from '../../core/schema';
import type { Operation } from '../../core/ops';
import { renderDocument } from '../../core/render';
import { hitTest, intersects, layerBounds } from '../../core/geometry';
import { getCanvasPreset, genericPreset } from '../../core/presets';
import { browserEnv, onAssetsReady, prepare } from './browserEnv';
import type { GridSettings } from './panels';
import { penToPathD, type PenPath, type PenXY } from '../../core/pen';
import {
  PEN_CLOSE_PX, newPenDraft, penCancelPending, penCanFinish, penDrag, penPress,
  penPreviewPath, penRelease, penUndoPoint, type PenDraft,
} from '../../core/penDraft';
import {
  penEditCanDelete, penEditCanToggleClosed, penEditConvert, penEditDelete, penEditDragTo,
  penEditFromLayer, penEditLayerProps, penEditPress, penEditRelease, penEditToggleClosed,
  type PenEditDrag,
} from '../../core/penEdit';

const rad = (d: number) => (d * Math.PI) / 180;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Scales a text layer's size-dependent values (used when resizing with a corner). */
export function scaleText(l: TextLayer, k: number): Partial<TextLayer> {
  return {
    fontSize: Math.max(4, r1(l.fontSize * k)),
    minFontSize: Math.max(4, r1(l.minFontSize * k)),
    strokes: l.strokes.map((s) => ({ ...s, width: r1(s.width * k) })),
    shadow: l.shadow && { ...l.shadow, blur: r1(l.shadow.blur * k), x: r1(l.shadow.x * k), y: r1(l.shadow.y * k) },
    glow: l.glow && { ...l.glow, blur: Math.max(1, r1(l.glow.blur * k)) },
    extrude: l.extrude && { ...l.extrude, depth: Math.max(1, r1(l.extrude.depth * k)) },
    background: l.background && {
      ...l.background, paddingX: r1(l.background.paddingX * k), paddingY: r1(l.background.paddingY * k), radius: r1(l.background.radius * k),
    },
  };
}

type Box = { x: number; y: number; width: number; height: number };
export interface Gap { x1: number; y1: number; x2: number; y2: number; value: number; edge: boolean }

/** Distance from a box to the nearest layer (or canvas edge) on each of its four sides. */
export function measureGaps(b: Box, others: Box[], W: number, H: number): Gap[] {
  const out: Gap[] = [];
  const cy = b.y + b.height / 2;
  const cx = b.x + b.width / 2;
  const overlapY = (o: Box) => o.y < b.y + b.height && o.y + o.height > b.y;
  const overlapX = (o: Box) => o.x < b.x + b.width && o.x + o.width > b.x;
  const near = (cands: number[], fallback: number) => {
    const v = cands.filter((c) => c >= 0);
    return v.length ? { gap: Math.min(...v), edge: false } : { gap: fallback, edge: true };
  };
  const left = near(others.filter(overlapY).map((o) => b.x - (o.x + o.width)), b.x);
  const right = near(others.filter(overlapY).map((o) => o.x - (b.x + b.width)), W - b.x - b.width);
  const top = near(others.filter(overlapX).map((o) => b.y - (o.y + o.height)), b.y);
  const bottom = near(others.filter(overlapX).map((o) => o.y - (b.y + b.height)), H - b.y - b.height);
  if (left.gap > 0) out.push({ x1: b.x - left.gap, y1: cy, x2: b.x, y2: cy, value: left.gap, edge: left.edge });
  if (right.gap > 0) out.push({ x1: b.x + b.width, y1: cy, x2: b.x + b.width + right.gap, y2: cy, value: right.gap, edge: right.edge });
  if (top.gap > 0) out.push({ x1: cx, y1: b.y - top.gap, x2: cx, y2: b.y, value: top.gap, edge: top.edge });
  if (bottom.gap > 0) out.push({ x1: cx, y1: b.y + b.height, x2: cx, y2: b.y + b.height + bottom.gap, value: bottom.gap, edge: bottom.edge });
  return out;
}

type Edit = { id: string; props: Partial<Layer> };
type Gesture =
  | { kind: 'move'; id: string; start: Layer; px: number; py: number; moved: boolean }
  | { kind: 'move-many'; starts: Layer[]; px: number; py: number; moved: boolean }
  | { kind: 'resize'; id: string; start: Layer; sx: number; sy: number; ax: number; ay: number; keep: boolean }
  | { kind: 'rotate'; id: string; start: Layer }
  | { kind: 'camera'; startScale: number; startD: number; cpx: number; cpy: number }
  | { kind: 'marquee'; x0: number; y0: number; add: boolean; base: string[] }
  | { kind: 'pen' }
  | { kind: 'pen-edit'; drag: PenEditDrag | null };

interface Props {
  doc: Document;
  selectedId: string | null;
  selectedIds: string[];
  onSelect: (id: string | null) => void;
  onToggle: (id: string) => void;
  onSelectMany: (ids: string[]) => void;
  onTransient: (t: Edit | Edit[] | null) => void;
  onCommit: (ops: Operation[]) => void;
  onEditText: (id: string) => void;
  aiFlash: { ids: string[]; key: number };
  grid: GridSettings;
  /** Pen creation mode: the stage owns the draft, the editor commits or drops it. */
  pen: boolean;
  onPenFinish: (path: PenPath) => void;
  onPenCancel: () => void;
  /** Existing path being edited by its anchors, or null. Every gesture commits once, like moving a layer. */
  penEditId: string | null;
  onPenEditDone: () => void;
  onError: (m: string) => void;
}

/** Union bounding box of several layers (axis-aligned, rotation included). */
function unionBounds(layers: Layer[]): Box {
  const bs = layers.map(layerBounds);
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return { x, y, width: Math.max(...bs.map((b) => b.x + b.width)) - x, height: Math.max(...bs.map((b) => b.y + b.height)) - y };
}

export function Stage({ doc, selectedId, selectedIds, onSelect, onToggle, onSelectMany, onTransient, onCommit, onEditText, aiFlash, grid, pen, onPenFinish, onPenCancel, penEditId, onPenEditDone, onError }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tick, setTick] = useState(0);
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [dists, setDists] = useState<Gap[]>([]);
  const [active, setActive] = useState(false);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [draft, setDraft] = useState<PenDraft>(newPenDraft);
  const [penHover, setPenHover] = useState<PenXY | null>(null);
  // Every entry into pen mode starts a blank draft; leaving it drops the preview.
  useEffect(() => { setDraft(newPenDraft()); setPenHover(null); }, [pen]);
  const [editSelected, setEditSelected] = useState<number | null>(null);
  const [editPreview, setEditPreview] = useState<PenPath | null>(null);
  useEffect(() => { setEditSelected(null); setEditPreview(null); }, [penEditId]);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef({ id: '', t: 0 });
  const latest = useRef<Edit[] | null>(null);
  /** Screen→canvas mapping frozen for the whole gesture, so a layout change mid-drag can't skew it. */
  const view = useRef<{ ox: number; oy: number; ds: number } | null>(null);

  // Camera: null = fit the canvas to the stage. Once the user zooms or pans, it holds screen = canvas*scale + (tx,ty).
  const [cam, setCam] = useState<{ scale: number; tx: number; ty: number } | null>(null);

  const W = doc.canvas.width;
  const H = doc.canvas.height;
  const fitScale = size.w ? Math.min((size.w - 32) / W, (size.h - 32) / H) : 0;
  const fitOx = (size.w - W * fitScale) / 2;
  const fitOy = (size.h - H * fitScale) / 2;
  // Effective view (keeps the names ds/ox/oy used everywhere else).
  const ds = cam ? cam.scale : fitScale;
  const ox = cam ? cam.tx : fitOx;
  const oy = cam ? cam.ty : fitOy;
  const preset = getCanvasPreset(doc.preset) ?? genericPreset(W, H);

  const clampCam = (c: { scale: number; tx: number; ty: number }) => {
    const scale = Math.max(fitScale * 0.5, Math.min(fitScale * 10, c.scale));
    const cw = W * scale;
    const ch = H * scale;
    // Keep the canvas centre reachable anywhere on the stage, so it can never fly fully off-screen.
    const cx = Math.max(0, Math.min(size.w, c.tx + cw / 2));
    const cy = Math.max(0, Math.min(size.h, c.ty + ch / 2));
    return { scale, tx: cx - cw / 2, ty: cy - ch / 2 };
  };
  const zoomBy = (factor: number, fx = size.w / 2, fy = size.h / 2) => {
    const scale = Math.max(fitScale * 0.5, Math.min(fitScale * 10, ds * factor));
    const cpx = (fx - ox) / ds;
    const cpy = (fy - oy) / ds;
    setCam(clampCam({ scale, tx: fx - cpx * scale, ty: fy - cpy * scale }));
  };
  const zoomPct = Math.round((ds / (fitScale || 1)) * 100);

  // Refit when the canvas format changes.
  useEffect(() => { setCam(null); }, [W, H]);

  // Non-passive wheel: pinch-zoom (ctrl/⌘) zooms toward the cursor, plain wheel pans.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
      else setCam(clampCam({ scale: ds, tx: ox - e.deltaX, ty: oy - e.deltaY }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  useLayoutEffect(() => {
    const el = stageRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => onAssetsReady(() => setTick((t) => t + 1)), []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !ds) return;
    prepare(doc);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // Cap the bitmap so a deep zoom never allocates a huge canvas.
    const k = Math.min(ds * dpr, 4096 / W, 4096 / H);
    const raf = requestAnimationFrame(() => {
      c.width = Math.round(W * k);
      c.height = Math.round(H * k);
      renderDocument(c.getContext('2d')!, doc, browserEnv, { scale: k });
    });
    return () => cancelAnimationFrame(raf);
  }, [doc, ds, W, H, tick]);

  const toCanvas = (cx: number, cy: number) => {
    const r = stageRef.current!.getBoundingClientRect();
    const v = view.current ?? { ox, oy, ds };
    return { x: (cx - r.left - v.ox) / v.ds, y: (cy - r.top - v.oy) / v.ds };
  };

  const selected = doc.layers.find((l) => l.id === selectedId) ?? null;
  const selectedLayers = selectedIds.map((id) => doc.layers.find((l) => l.id === id)).filter((l): l is Layer => !!l);
  const multi = selectedLayers.length >= 2;

  // The anchors re-derive from the layer on every render, so an undo, a redo or
  // an agent edit during the session lands under the finger instead of being
  // overwritten by a stale copy. Only the gesture in progress is local.
  const editLayer = penEditId ? doc.layers.find((l) => l.id === penEditId) : undefined;
  const editBase = editLayer?.type === 'shape' && editLayer.shape === 'path' && editLayer.d && !editLayer.locked
    ? penEditFromLayer(editLayer.d, editLayer, editLayer.rotation) : null;
  const editing = !!(editLayer && editBase);
  const editPath = editPreview ?? editBase;
  const editIndex = editPath && editSelected !== null && editSelected < editPath.points.length ? editSelected : null;
  // Deleted, locked, or undone back to a compound path: leave cleanly rather than edit a ghost.
  useEffect(() => { if (penEditId && !editing) onPenEditDone(); }, [penEditId, editing, onPenEditDone]);
  const commitEdit = (path: PenPath | null) => {
    const props = path && penEditLayerProps(path);
    if (editLayer && props) onCommit([{ op: 'update', id: editLayer.id, props }]);
    else {
      onTransient(null);
      if (path) onError('Tracé trop détaillé pour être enregistré : retire quelques points.');
    }
  };

  const emit = (id: string, props: Partial<Layer>) => emitMany([{ id, props }]);
  const emitMany = (edits: Edit[]) => {
    latest.current = edits;
    onTransient(edits);
  };

  /** Snap the union box of several moving layers to canvas lines and to layers outside the selection. */
  function snapMany(starts: Layer[], dx: number, dy: number) {
    const union = unionBounds(starts.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy })));
    const th = 8 / (view.current?.ds ?? ds);
    const m = preset.margin;
    const moving = new Set(starts.map((l) => l.id));
    const others = doc.layers.filter((l) => !moving.has(l.id) && l.visible).map((l) => layerBounds(l));
    const xs = [0, m, W / 2, W - m, W];
    const ys = [0, m, H / 2, H - m, H];
    if (grid.smart) for (const o of others) { xs.push(o.x, o.x + o.width / 2, o.x + o.width); ys.push(o.y, o.y + o.height / 2, o.y + o.height); }
    const axis = (targets: number[], pos: number, len: number) => {
      let best = th; let d = 0; let line: number | null = null;
      for (const t of targets) for (const edge of [pos, pos + len / 2, pos + len]) {
        if (Math.abs(t - edge) < best) { best = Math.abs(t - edge); d = t - edge; line = t; }
      }
      return { d, line };
    };
    const sx = axis(xs, union.x, union.width);
    const sy = axis(ys, union.y, union.height);
    setGuides({ v: sx.line === null ? [] : [sx.line], h: sy.line === null ? [] : [sy.line] });
    return { sdx: sx.d, sdy: sy.d };
  }

  function snapMove(start: Layer, dx: number, dy: number) {
    const b = layerBounds({ ...start, x: start.x + dx, y: start.y + dy });
    const th = 8 / (view.current?.ds ?? ds);
    const m = preset.margin;
    const others = grid.smart || grid.distances
      ? doc.layers.filter((l) => l.id !== start.id && l.visible).map((l) => layerBounds(l)) : [];
    const xs = [0, m, W / 2, W - m, W];
    const ys = [0, m, H / 2, H - m, H];
    if (grid.smart) for (const o of others) { xs.push(o.x, o.x + o.width / 2, o.x + o.width); ys.push(o.y, o.y + o.height / 2, o.y + o.height); }

    const snapAxis = (targets: number[], pos: number, size: number) => {
      let best = th;
      let d = 0;
      let line: number | null = null;
      for (const t of targets) for (const edge of [pos, pos + size / 2, pos + size]) {
        if (Math.abs(t - edge) < best) { best = Math.abs(t - edge); d = t - edge; line = t; }
      }
      if (line === null && grid.snapGrid) {
        const g = grid.size;
        const cands = [Math.round(pos / g) * g - pos, Math.round((pos + size) / g) * g - (pos + size)];
        const c = cands.reduce((a, v) => (Math.abs(v) < Math.abs(a) ? v : a));
        if (Math.abs(c) < th * 1.5) d = c;
      }
      return { d, line };
    };
    const sx = snapAxis(xs, b.x, b.width);
    const sy = snapAxis(ys, b.y, b.height);
    setGuides({ v: sx.line === null ? [] : [sx.line], h: sy.line === null ? [] : [sy.line] });

    const nb = { x: b.x + sx.d, y: b.y + sy.d, width: b.width, height: b.height };
    setDists(grid.distances ? measureGaps(nb, others, W, H) : []);
    return { x: Math.round(start.x + dx + sx.d), y: Math.round(start.y + dy + sy.d) };
  }

  function onDown(e: RPointerEvent) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (!pointers.current.size) view.current = { ox, oy, ds };
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = toCanvas(e.clientX, e.clientY);

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const r = stageRef.current!.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - r.left;
      const my = (a.y + b.y) / 2 - r.top;
      gesture.current = { kind: 'camera', startScale: ds, startD: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), cpx: (mx - ox) / ds, cpy: (my - oy) / ds };
      // A second finger means zoom or pan, never a pen point: drop the anchor under the first finger.
      setDraft(penCancelPending);
      setPenHover(null);
      setEditPreview(null); // and never a half-pulled anchor: the edit gesture is dropped, uncommitted
      onTransient(null);
      latest.current = null;
      setActive(false);
      setMarquee(null);
      return;
    }
    if (pointers.current.size > 1) return;

    if (pen) {
      gesture.current = { kind: 'pen' };
      setPenHover(null);
      setDraft((d) => penPress(d, p, view.current?.ds ?? ds));
      return;
    }

    if (editing && editBase && editLayer) {
      const press = penEditPress(editBase, editIndex, p, view.current?.ds ?? ds);
      setEditSelected(press.selected);
      gesture.current = { kind: 'pen-edit', drag: press.drag };
      if (press.drag?.inserted) {
        // The new point is on screen at once, in the real shape, before the finger lifts.
        setEditPreview(press.drag.path);
        const props = penEditLayerProps(press.drag.path);
        if (props) onTransient({ id: editLayer.id, props });
      }
      return;
    }

    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    // A selected layer stays grabbable even if another one is on top at that point.
    const underSel = !additive ? [...selectedLayers].reverse().find((l) => !l.locked && hitTest({ ...doc, layers: [l] }, p.x, p.y)) : undefined;
    const hit = underSel ?? hitTest(doc, p.x, p.y);
    if (!hit) {
      gesture.current = { kind: 'marquee', x0: p.x, y0: p.y, add: additive, base: additive ? selectedIds : [] };
      setMarquee({ x: p.x, y: p.y, width: 0, height: 0 });
      return;
    }
    const now = performance.now();
    if (additive) { onToggle(hit.id); gesture.current = null; return; }
    if (hit.type === 'text' && !multi && lastTap.current.id === hit.id && now - lastTap.current.t < 320) {
      onEditText(hit.id);
      lastTap.current = { id: '', t: 0 };
      return;
    }
    lastTap.current = { id: hit.id, t: now };
    if (multi && selectedIds.includes(hit.id)) {
      const starts = selectedLayers.filter((l) => !l.locked);
      gesture.current = { kind: 'move-many', starts, px: p.x, py: p.y, moved: false };
      return;
    }
    onSelect(hit.id);
    gesture.current = { kind: 'move', id: hit.id, start: hit, px: p.x, py: p.y, moved: false };
  }

  function onHandleDown(e: RPointerEvent, sx: number, sy: number) {
    e.stopPropagation();
    if (!selected) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    view.current = { ox, oy, ds };
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (sx === 9) { gesture.current = { kind: 'rotate', id: selected.id, start: selected }; setActive(true); return; }
    const a = rad(selected.rotation);
    const lx = (-sx * selected.width) / 2;
    const ly = (-sy * selected.height) / 2;
    const cx = selected.x + selected.width / 2;
    const cy = selected.y + selected.height / 2;
    gesture.current = {
      kind: 'resize', id: selected.id, start: selected, sx, sy,
      ax: cx + lx * Math.cos(a) - ly * Math.sin(a), ay: cy + lx * Math.sin(a) + ly * Math.cos(a),
      keep: sx !== 0 && sy !== 0 && selected.type !== 'shape',
    };
    setActive(true);
  }

  function onMove(e: RPointerEvent) {
    // Mouse with no button down: show the segment that would follow the cursor.
    if (pen && e.pointerType === 'mouse' && !pointers.current.size) { setPenHover(toCanvas(e.clientX, e.clientY)); return; }
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;

    if (g.kind === 'camera') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const r = stageRef.current!.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - r.left;
      const my = (a.y + b.y) / 2 - r.top;
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const scale = Math.max(fitScale * 0.5, Math.min(fitScale * 10, g.startScale * (dist / g.startD)));
      setCam(clampCam({ scale, tx: mx - g.cpx * scale, ty: my - g.cpy * scale }));
      return;
    }

    const p = toCanvas(e.clientX, e.clientY);

    if (g.kind === 'pen') {
      setDraft((d) => penDrag(d, p));
    } else if (g.kind === 'pen-edit') {
      if (!g.drag || !editLayer) return;
      g.drag = penEditDragTo(g.drag, p, view.current?.ds ?? ds);
      if (g.drag.moved || g.drag.inserted) {
        setEditPreview(g.drag.path);
        const props = penEditLayerProps(g.drag.path);
        if (props) onTransient({ id: editLayer.id, props });
      } else { setEditPreview(null); onTransient(null); }
    } else if (g.kind === 'marquee') {
      setMarquee({ x: Math.min(g.x0, p.x), y: Math.min(g.y0, p.y), width: Math.abs(p.x - g.x0), height: Math.abs(p.y - g.y0) });
    } else if (g.kind === 'move') {
      const dx = p.x - g.px;
      const dy = p.y - g.py;
      if (!g.moved && Math.hypot(dx, dy) * (view.current?.ds ?? ds) < 4) return;
      if (g.start.locked) return;
      g.moved = true;
      setActive(true);
      emit(g.id, snapMove(g.start, dx, dy));
    } else if (g.kind === 'move-many') {
      const dx = p.x - g.px;
      const dy = p.y - g.py;
      if (!g.moved && Math.hypot(dx, dy) * (view.current?.ds ?? ds) < 4) return;
      g.moved = true;
      setActive(true);
      const { sdx, sdy } = snapMany(g.starts, dx, dy);
      emitMany(g.starts.map((l) => ({ id: l.id, props: { x: Math.round(l.x + dx + sdx), y: Math.round(l.y + dy + sdy) } })));
    } else if (g.kind === 'rotate') {
      const s = g.start;
      const cx = s.x + s.width / 2;
      const cy = s.y + s.height / 2;
      let deg = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
      deg = ((deg + 540) % 360) - 180;
      for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(deg - snap) < 4) deg = snap;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      emit(g.id, { rotation: Math.round(deg * 10) / 10 });
    } else if (g.kind === 'resize') {
      const s = g.start;
      const a = rad(s.rotation);
      const vx = p.x - g.ax;
      const vy = p.y - g.ay;
      const lx = vx * Math.cos(-a) - vy * Math.sin(-a);
      const ly = vx * Math.sin(-a) + vy * Math.cos(-a);
      let w = g.sx ? Math.max(8, lx * g.sx) : s.width;
      let h = g.sy ? Math.max(8, ly * g.sy) : s.height;
      let k = 1;
      if (g.keep) {
        k = Math.max(w / s.width, h / s.height);
        w = s.width * k;
        h = s.height * k;
      }
      const hx = (g.sx * w) / 2;
      const hy = (g.sy * h) / 2;
      const cx = g.ax + hx * Math.cos(a) - hy * Math.sin(a);
      const cy = g.ay + hx * Math.sin(a) + hy * Math.cos(a);
      const props: Partial<Layer> = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), width: Math.round(w), height: Math.round(h) };
      if (g.keep && s.type === 'text') Object.assign(props, scaleText(s, k));
      emit(g.id, props);
    }
  }

  function onUp(e: RPointerEvent, cancelled = false) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === 'camera') {
      gesture.current = null;
      setGuides({ v: [], h: [] });
      setActive(false);
      if (pointers.current.size === 0) view.current = null;
      return;
    }
    if (pointers.current.size > 0) return;
    const end = toCanvas(e.clientX, e.clientY);
    const scale = view.current?.ds ?? ds;
    gesture.current = null;
    view.current = null;
    setGuides({ v: [], h: [] });
    setDists([]);
    setActive(false);
    setMarquee(null);
    if (!g) return;
    if (g.kind === 'pen') {
      // A cancelled pointer (the system took the touch) plants nothing.
      setDraft((d) => (cancelled ? penCancelPending(d) : penRelease(d, end, scale)));
      return;
    }
    if (g.kind === 'pen-edit') {
      setEditPreview(null);
      // One commit when the finger lifts, none for a tap or a cancelled touch.
      commitEdit(!cancelled && g.drag ? penEditRelease(g.drag) : null);
      return;
    }
    if (g.kind === 'marquee') {
      const r = { x: Math.min(g.x0, end.x), y: Math.min(g.y0, end.y), width: Math.abs(end.x - g.x0), height: Math.abs(end.y - g.y0) };
      if (r.width * scale < 4 && r.height * scale < 4) {
        if (!g.add) onSelect(null);
        return;
      }
      const inside = doc.layers.filter((l) => l.visible && !l.locked && intersects(layerBounds(l), r)).map((l) => l.id);
      onSelectMany([...new Set([...g.base, ...inside])]);
      return;
    }
    const edits = latest.current;
    latest.current = null;
    const moved = g.kind === 'move' || g.kind === 'move-many' ? g.moved : true;
    if (edits && moved) onCommit(edits.map((e) => ({ op: 'update', id: e.id, props: e.props as Record<string, unknown> })));
    else onTransient(null);
  }

  const box = (l: Layer) => ({
    left: ox + l.x * ds, top: oy + l.y * ds, width: l.width * ds, height: l.height * ds,
    transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined,
  });

  const penPath = pen ? penPreviewPath(draft, ds || 1, penHover) : null;
  const penHint = draft.path.closed
    ? 'Forme fermée. Touche Terminer pour la créer, ou Retirer un point pour la rouvrir.'
    : !draft.path.points.length
      ? 'Touche le dessin pour poser le premier point. Touche et glisse pour partir en courbe.'
      : draft.path.points.length < 3
        ? 'Touche pour un coin. Touche et glisse pour une courbe.'
        : 'Continue ton tracé, ou touche le premier point entouré pour fermer la forme.';

  const editPoint = editPath && editIndex !== null ? editPath.points[editIndex] : null;
  const editHint = editPoint
    ? `Point ${(editIndex as number) + 1} sur ${editPath?.points.length}, ${editPoint.kind === 'smooth' ? 'doux' : 'en coin'}. ${editPoint.in || editPoint.out ? 'Glisse-le, ou glisse ses poignées pour courber le trait.' : 'Glisse-le, ou touche Rendre doux pour le courber.'}`
    : 'Touche un point pour le choisir et le glisser. Touche le trait pour ajouter un point à cet endroit, sans changer le dessin.';

  const g = gesture.current;
  const sizeBadge = active && selected && g && g.kind === 'resize'
    ? `${selected.width}×${selected.height}${selected.type === 'text' ? ` · ${Math.round(selected.fontSize)}px` : ''}` : null;

  return (
    <div className={`stage ${pen || editing ? 'pen-mode' : ''}`} ref={stageRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={(e) => onUp(e, true)} onPointerLeave={() => setPenHover(null)}>
      <canvas ref={canvasRef} className="doc" style={{ left: ox, top: oy, width: W * ds, height: H * ds }}
        role="img" aria-label={`Design ${doc.name}`} />
      {grid.show && grid.size * ds >= 3 && (
        <div className="grid-overlay" style={{ left: ox, top: oy, width: W * ds, height: H * ds, backgroundSize: `${grid.size * ds}px ${grid.size * ds}px` }} />
      )}

      {(active || grid.safeZones) && (
        <>
          <div className="margin-box" style={{ left: ox + preset.margin * ds, top: oy + preset.margin * ds, width: (W - 2 * preset.margin) * ds, height: (H - 2 * preset.margin) * ds }} />
          {preset.unsafe.map((z, i) => (
            <div key={i} className="safe-zone" title={z.label} style={{ left: ox + z.x * ds, top: oy + z.y * ds, width: z.width * ds, height: z.height * ds }}>
              {grid.safeZones && z.width * ds > 48 && z.height * ds > 14 && <span>{z.label}</span>}
            </div>
          ))}
        </>
      )}
      {guides.v.map((x) => <div key={`v${x}`} className="guide v" style={{ left: ox + x * ds, top: oy, bottom: 'auto', height: H * ds }} />)}
      {guides.h.map((y) => <div key={`h${y}`} className="guide h" style={{ top: oy + y * ds, left: ox, right: 'auto', width: W * ds }} />)}
      {dists.map((d, i) => {
        const horiz = d.y1 === d.y2;
        return (
          <div key={i} className={`gap ${horiz ? 'h' : 'v'} ${d.edge ? 'edge' : ''}`} style={{
            left: ox + Math.min(d.x1, d.x2) * ds, top: oy + Math.min(d.y1, d.y2) * ds,
            width: horiz ? Math.abs(d.x2 - d.x1) * ds : 0, height: horiz ? 0 : Math.abs(d.y2 - d.y1) * ds,
          }}>
            <span>{Math.round(d.value)}</span>
          </div>
        );
      })}

      {aiFlash.ids.map((id) => {
        const l = doc.layers.find((x) => x.id === id);
        return l && l.id !== selectedId ? (
          <div key={`${id}-${aiFlash.key}`} className="sel-box ai" style={box(l)}><span className="ai-tag">IA</span></div>
        ) : null;
      })}

      {marquee && (
        <div className="marquee" style={{ left: ox + marquee.x * ds, top: oy + marquee.y * ds, width: marquee.width * ds, height: marquee.height * ds }} />
      )}

      {!editing && multi && (() => {
        const u = unionBounds(selectedLayers);
        return (
          <div className="sel-box multi" style={{ left: ox + u.x * ds, top: oy + u.y * ds, width: u.width * ds, height: u.height * ds }}>
            {selectedLayers.map((l) => (
              <div key={l.id} className="child-box" style={{
                left: (layerBounds(l).x - u.x) * ds, top: (layerBounds(l).y - u.y) * ds,
                width: layerBounds(l).width * ds, height: layerBounds(l).height * ds,
              }} />
            ))}
            <span className="badge-size" style={{ left: '50%', top: '100%' }}>{selectedLayers.length} calques</span>
          </div>
        );
      })()}

      {!editing && selected && selected.visible && (
        <div className={`sel-box ${selected.locked ? 'locked' : ''} ${selected.type === 'group' ? 'group' : ''}`} style={box(selected)}>
          {selected.type === 'group' && selected.children.map((c) => (
            <div key={c.id} className="child-box" style={{
              left: c.x * ds, top: c.y * ds, width: c.width * ds, height: c.height * ds,
              transform: c.rotation ? `rotate(${c.rotation}deg)` : undefined,
            }} />
          ))}
          {!selected.locked && (
            <>
              <div className="rot-stem" />
              <div className="handle rot" style={{ left: '50%', top: -40 }} onPointerDown={(e) => onHandleDown(e, 9, 9)} aria-label="Tourner" />
              {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => (
                <div key={`${sx}${sy}`} className="handle" style={{ left: `${(sx + 1) * 50}%`, top: `${(sy + 1) * 50}%` }}
                  onPointerDown={(e) => onHandleDown(e, sx, sy)} />
              ))}
              {(selected.type === 'text' || selected.type === 'shape') && [[-1, 0], [1, 0]].map(([sx, sy]) => (
                <div key={`s${sx}`} className="handle edge" style={{ left: `${(sx + 1) * 50}%`, top: '50%' }}
                  onPointerDown={(e) => onHandleDown(e, sx, sy)} />
              ))}
              {selected.type === 'shape' && [[0, -1], [0, 1]].map(([sx, sy]) => (
                <div key={`t${sy}`} className="handle edge" style={{ left: '50%', top: `${(sy + 1) * 50}%`, transform: 'rotate(90deg)' }}
                  onPointerDown={(e) => onHandleDown(e, sx, sy)} />
              ))}
            </>
          )}
          {sizeBadge && <span className="badge-size" style={{ left: '50%', top: '100%' }}>{sizeBadge}</span>}
        </div>
      )}
      {pen && penPath && ds > 0 && (
        <svg className="pen-overlay" width={size.w} height={size.h} aria-hidden="true">
          <g transform={`translate(${ox} ${oy}) scale(${ds})`}>
            {penToPathD(penPath) && (
              <path d={penToPathD(penPath)} className={penPath.closed ? 'pen-shape closed' : 'pen-shape'} vectorEffect="non-scaling-stroke" />
            )}
            {!draft.path.closed && draft.path.points.length >= 3 && (
              <circle cx={draft.path.points[0].x} cy={draft.path.points[0].y} r={PEN_CLOSE_PX / ds} className="pen-close-target" vectorEffect="non-scaling-stroke" />
            )}
            {penPath.points.map((q, i) => {
              // Handles only where they help: the anchor being drawn and the one before it.
              const showHandles = i >= penPath.points.length - 2;
              return (
                <g key={i}>
                  {showHandles && [q.in, q.out].map((h, j) => h && (
                    <g key={j}>
                      <line x1={q.x} y1={q.y} x2={h.x} y2={h.y} className="pen-handle-line" vectorEffect="non-scaling-stroke" />
                      <circle cx={h.x} cy={h.y} r={5.5 / ds} className="pen-handle" vectorEffect="non-scaling-stroke" />
                    </g>
                  ))}
                  <circle cx={q.x} cy={q.y} r={(i === 0 && draft.path.points.length >= 3 && !draft.path.closed ? 9 : 7) / ds}
                    className={q.kind === 'smooth' ? 'pen-anchor smooth' : 'pen-anchor'} vectorEffect="non-scaling-stroke" />
                </g>
              );
            })}
          </g>
        </svg>
      )}

      {pen && (
        <div className="pen-bar" onPointerDown={(e) => e.stopPropagation()}>
          <p className="pen-hint" aria-live="polite"><b>Plume</b> {penHint}<span>Deux doigts pour zoomer ou déplacer la vue, même au milieu du tracé.</span></p>
          <div className="pen-actions">
            <button className="btn" onClick={onPenCancel}>Annuler</button>
            <button className="btn" disabled={!draft.path.points.length} onClick={() => setDraft(penUndoPoint)}>Retirer un point</button>
            <button className="btn primary" disabled={!penCanFinish(draft)} onClick={() => onPenFinish(draft.path)}>Terminer</button>
          </div>
        </div>
      )}

      {editing && editPath && ds > 0 && (
        <svg className="pen-overlay" width={size.w} height={size.h} aria-hidden="true">
          <g transform={`translate(${ox} ${oy}) scale(${ds})`}>
            {penToPathD(editPath) && <path d={penToPathD(editPath)} className="pen-shape" vectorEffect="non-scaling-stroke" />}
            {editPoint && [editPoint.in, editPoint.out].map((h, j) => h && (
              <g key={j}>
                <line x1={editPoint.x} y1={editPoint.y} x2={h.x} y2={h.y} className="pen-handle-line" vectorEffect="non-scaling-stroke" />
                <circle cx={h.x} cy={h.y} r={8 / ds} className="pen-handle" vectorEffect="non-scaling-stroke" />
              </g>
            ))}
            {editPath.points.map((q, i) => (
              <g key={i}>
                {i === editIndex && <circle cx={q.x} cy={q.y} r={17 / ds} className="pen-close-target" vectorEffect="non-scaling-stroke" />}
                <circle cx={q.x} cy={q.y} r={(i === editIndex ? 10 : 7.5) / ds}
                  className={`pen-anchor ${q.kind === 'smooth' ? 'smooth' : ''} ${i === editIndex ? 'selected' : ''}`} vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </g>
        </svg>
      )}

      {editing && editPath && (
        <div className="pen-bar" onPointerDown={(e) => e.stopPropagation()}>
          <p className="pen-hint" aria-live="polite"><b>Tracé</b> {editHint}<span>Deux doigts pour zoomer ou déplacer la vue. Chaque geste est enregistré et s’annule avec la flèche Annuler en haut.</span></p>
          <div className="pen-actions wrap">
            <button className="btn" disabled={!editPoint}
              onClick={() => commitEdit(penEditConvert(editPath, editIndex))}>
              {editPoint?.kind === 'smooth' ? 'Faire un coin' : 'Rendre doux'}
            </button>
            <button className="btn" disabled={!penEditCanDelete(editPath, editIndex)}
              onClick={() => { const r = penEditDelete(editPath, editIndex); if (r) { setEditSelected(r.selected); commitEdit(r.path); } }}>
              Supprimer le point
            </button>
            <button className="btn" disabled={!penEditCanToggleClosed(editPath)}
              onClick={() => commitEdit(penEditToggleClosed(editPath))}>
              {editPath.closed ? 'Rouvrir la forme' : 'Fermer la forme'}
            </button>
            <button className="btn primary" onClick={onPenEditDone}>Terminé</button>
          </div>
        </div>
      )}

      {!pen && !editing && !doc.layers.length && <p className="empty-hint">Ajoute un texte, une image ou une forme — ou demande à ton IA de le faire.</p>}

      <div className="zoom-ctl" onPointerDown={(e) => e.stopPropagation()}>
        <button className="btn ghost icon" aria-label="Dézoomer" onClick={() => zoomBy(1 / 1.25)}>−</button>
        <button className="btn ghost" aria-label="Ajuster à l’écran" title="Ajuster" onClick={() => setCam(null)}>{cam ? `${zoomPct}%` : 'Ajuster'}</button>
        <button className="btn ghost icon" aria-label="Zoomer" onClick={() => zoomBy(1.25)}>+</button>
      </div>
    </div>
  );
}
