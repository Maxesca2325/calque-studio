import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Document, Layer, TextLayer } from '../../core/schema';
import type { Operation } from '../../core/ops';
import { renderDocument } from '../../core/render';
import { hitTest, layerBounds } from '../../core/geometry';
import { getCanvasPreset, genericPreset } from '../../core/presets';
import { browserEnv, onAssetsReady, prepare } from './browserEnv';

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

type Gesture =
  | { kind: 'move'; id: string; start: Layer; px: number; py: number; moved: boolean }
  | { kind: 'resize'; id: string; start: Layer; sx: number; sy: number; ax: number; ay: number; keep: boolean }
  | { kind: 'rotate'; id: string; start: Layer }
  | { kind: 'pinch'; id: string; start: Layer; d0: number; a0: number; c0: { x: number; y: number } }
  | { kind: 'tap-empty' };

interface Props {
  doc: Document;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onTransient: (t: { id: string; props: Record<string, unknown> } | null) => void;
  onCommit: (ops: Operation[]) => void;
  onEditText: (id: string) => void;
  aiFlash: { ids: string[]; key: number };
}

export function Stage({ doc, selectedId, onSelect, onTransient, onCommit, onEditText, aiFlash }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tick, setTick] = useState(0);
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [active, setActive] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef({ id: '', t: 0 });
  const latest = useRef<Partial<Layer> | null>(null);
  /** Screen→canvas mapping frozen for the whole gesture, so a layout change mid-drag can't skew it. */
  const view = useRef<{ ox: number; oy: number; ds: number } | null>(null);

  const W = doc.canvas.width;
  const H = doc.canvas.height;
  const ds = size.w ? Math.min((size.w - 32) / W, (size.h - 32) / H) : 0;
  const ox = (size.w - W * ds) / 2;
  const oy = (size.h - H * ds) / 2;
  const preset = getCanvasPreset(doc.preset) ?? genericPreset(W, H);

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
    const k = ds * dpr;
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

  const emit = (id: string, props: Partial<Layer>) => {
    latest.current = props;
    onTransient({ id, props: props as Record<string, unknown> });
  };

  function snapMove(start: Layer, dx: number, dy: number) {
    const b = layerBounds({ ...start, x: start.x + dx, y: start.y + dy });
    const th = 8 / (view.current?.ds ?? ds);
    const m = preset.margin;
    const xs = [0, m, W / 2, W - m, W];
    const ys = [0, m, H / 2, H - m, H];
    const gv: number[] = [];
    const gh: number[] = [];
    let best = th;
    let sdx = 0;
    for (const t of xs) for (const edge of [b.x, b.x + b.width / 2, b.x + b.width]) {
      const d = t - edge;
      if (Math.abs(d) < best) { best = Math.abs(d); sdx = d; gv.length = 0; gv.push(t); }
    }
    best = th;
    let sdy = 0;
    for (const t of ys) for (const edge of [b.y, b.y + b.height / 2, b.y + b.height]) {
      const d = t - edge;
      if (Math.abs(d) < best) { best = Math.abs(d); sdy = d; gh.length = 0; gh.push(t); }
    }
    setGuides({ v: gv, h: gh });
    return { x: Math.round(start.x + dx + sdx), y: Math.round(start.y + dy + sdy) };
  }

  function onDown(e: RPointerEvent) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (!pointers.current.size) view.current = { ox, oy, ds };
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = toCanvas(e.clientX, e.clientY);

    if (pointers.current.size === 2 && selected && !selected.locked) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        kind: 'pinch', id: selected.id, start: selected,
        d0: Math.hypot(b.x - a.x, b.y - a.y), a0: Math.atan2(b.y - a.y, b.x - a.x),
        c0: { x: selected.x + selected.width / 2, y: selected.y + selected.height / 2 },
      };
      return;
    }
    if (pointers.current.size > 1) return;

    // A selected layer stays grabbable even if another one is on top at that point.
    const inSelected = selected && !selected.locked && hitTest({ ...doc, layers: [selected] }, p.x, p.y);
    const hit = inSelected ? selected : hitTest(doc, p.x, p.y);
    if (!hit) { gesture.current = { kind: 'tap-empty' }; return; }
    const now = performance.now();
    if (hit.type === 'text' && lastTap.current.id === hit.id && now - lastTap.current.t < 320) {
      onEditText(hit.id);
      lastTap.current = { id: '', t: 0 };
      return;
    }
    lastTap.current = { id: hit.id, t: now };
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
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g || g.kind === 'tap-empty') return;
    const p = toCanvas(e.clientX, e.clientY);

    if (g.kind === 'move') {
      const dx = p.x - g.px;
      const dy = p.y - g.py;
      if (!g.moved && Math.hypot(dx, dy) * (view.current?.ds ?? ds) < 4) return;
      if (g.start.locked) return;
      g.moved = true;
      setActive(true);
      emit(g.id, snapMove(g.start, dx, dy));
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
    } else if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const k = Math.max(0.05, Math.hypot(b.x - a.x, b.y - a.y) / g.d0);
      const dRot = ((Math.atan2(b.y - a.y, b.x - a.x) - g.a0) * 180) / Math.PI;
      const s = g.start;
      const w = s.width * k;
      const h = s.height * k;
      const props: Partial<Layer> = {
        width: Math.round(w), height: Math.round(h), x: Math.round(g.c0.x - w / 2), y: Math.round(g.c0.y - h / 2),
        rotation: Math.round((s.rotation + dRot) * 10) / 10,
      };
      if (s.type === 'text') Object.assign(props, scaleText(s, k));
      setActive(true);
      emit(g.id, props);
    }
  }

  function onUp(e: RPointerEvent) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0 && g?.kind !== 'pinch') return;
    if (pointers.current.size > 0) return;
    gesture.current = null;
    view.current = null;
    setGuides({ v: [], h: [] });
    setActive(false);
    if (!g) return;
    if (g.kind === 'tap-empty') { onSelect(null); return; }
    const props = latest.current;
    latest.current = null;
    if (props && (g.kind !== 'move' || g.moved)) onCommit([{ op: 'update', id: g.id, props: props as Record<string, unknown> }]);
    else onTransient(null);
  }

  const box = (l: Layer) => ({
    left: ox + l.x * ds, top: oy + l.y * ds, width: l.width * ds, height: l.height * ds,
    transform: l.rotation ? `rotate(${l.rotation}deg)` : undefined,
  });

  const g = gesture.current;
  const sizeBadge = active && selected && g && (g.kind === 'resize' || g.kind === 'pinch')
    ? `${selected.width}×${selected.height}${selected.type === 'text' ? ` · ${Math.round(selected.fontSize)}px` : ''}` : null;

  return (
    <div className="stage" ref={stageRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <canvas ref={canvasRef} className="doc" style={{ left: ox, top: oy, width: W * ds, height: H * ds }}
        role="img" aria-label={`Design ${doc.name}`} />

      {active && (
        <>
          <div className="margin-box" style={{ left: ox + preset.margin * ds, top: oy + preset.margin * ds, width: (W - 2 * preset.margin) * ds, height: (H - 2 * preset.margin) * ds }} />
          {preset.unsafe.map((z, i) => (
            <div key={i} className="safe-zone" title={z.label} style={{ left: ox + z.x * ds, top: oy + z.y * ds, width: z.width * ds, height: z.height * ds }} />
          ))}
        </>
      )}
      {guides.v.map((x) => <div key={`v${x}`} className="guide v" style={{ left: ox + x * ds, top: oy, bottom: 'auto', height: H * ds }} />)}
      {guides.h.map((y) => <div key={`h${y}`} className="guide h" style={{ top: oy + y * ds, left: ox, right: 'auto', width: W * ds }} />)}

      {aiFlash.ids.map((id) => {
        const l = doc.layers.find((x) => x.id === id);
        return l && l.id !== selectedId ? (
          <div key={`${id}-${aiFlash.key}`} className="sel-box ai" style={box(l)}><span className="ai-tag">IA</span></div>
        ) : null;
      })}

      {selected && selected.visible && (
        <div className={`sel-box ${selected.locked ? 'locked' : ''}`} style={box(selected)}>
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
      {!doc.layers.length && <p className="empty-hint">Ajoute un texte, une image ou une forme — ou demande à ton IA de le faire.</p>}
    </div>
  );
}
