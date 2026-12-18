import { useEffect, useMemo, useRef, useState } from 'react';
import type { Background, ChildLayer, Document, GroupLayer, ImageLayer, Layer, Paint, Shadow, ShapeLayer, TextLayer } from '../../core/schema';
import { BLEND_MODES } from '../../core/schema';
import { isValidPath } from '../../core/path';
import { penEditFromLayer } from '../../core/penEdit';
import type { Operation } from '../../core/ops';
import { renderDocument } from '../../core/render';
import { scaleStyle, type TextStylePreset } from '../../core/presets';
import type { Issue } from '../../core/lint';
import { api, mcpConnectorUrl, type Commit, type Meta } from './api';
import { browserEnv, loadFont } from './browserEnv';
import { ColorField, Seg, Slider, Switch } from './controls';
import { Icons, LayerIcon } from './icons';

export interface Bind<T extends Layer = Layer> {
  layer: T;
  preview(props: Partial<T>): void;
  commit(props: Partial<T>): void;
}

export const swatchesFrom = (meta: Meta) =>
  ['#ffffff', '#000000', '#ffd400', '#e11d2e', '#ff3fd2', '#2563eb', '#16c79a', ...meta.palettes.flatMap((p) => p.colors)].slice(0, 18);

// ------------------------------------------------------------------ paint

export function PaintEditor({ paint, swatches, allowNone, onPreview, onCommit }: {
  paint: Paint | null; swatches: string[]; allowNone?: boolean;
  onPreview: (p: Paint | null) => void; onCommit: (p: Paint | null) => void;
}) {
  const kind = paint?.type ?? 'none';
  const first = paint ? (paint.type === 'solid' ? paint.color : paint.stops[0].color) : '#ffffff';
  const last = paint && paint.type !== 'solid' ? paint.stops[paint.stops.length - 1].color : '#ff3d77';
  const angle = paint?.type === 'linear' ? paint.angle : 90;
  const grad = (a: string, b: string, ang = angle, type: 'linear' | 'radial' = paint?.type === 'radial' ? 'radial' : 'linear'): Paint =>
    type === 'radial'
      ? { type: 'radial', stops: [{ offset: 0, color: a }, { offset: 1, color: b }] }
      : { type: 'linear', angle: ang, stops: [{ offset: 0, color: a }, { offset: 1, color: b }] };
  return (
    <>
      <Seg value={kind} onChange={(k) => onCommit(k === 'none' ? null : k === 'solid' ? { type: 'solid', color: first } : grad(first, last, angle, k as 'linear' | 'radial'))}
        options={[
          ...(allowNone ? [{ value: 'none' as const, label: 'Aucun' }] : []),
          { value: 'solid' as const, label: 'Uni' },
          { value: 'linear' as const, label: 'Dégradé' },
          { value: 'radial' as const, label: 'Radial' },
        ]} />
      {paint?.type === 'solid' && (
        <ColorField value={paint.color} swatches={swatches}
          onPreview={(c) => onPreview({ type: 'solid', color: c })} onCommit={(c) => onCommit({ type: 'solid', color: c })} />
      )}
      {paint && paint.type !== 'solid' && (
        <>
          <ColorField label="Début" value={first} swatches={swatches} onPreview={(c) => onPreview(grad(c, last))} onCommit={(c) => onCommit(grad(c, last))} />
          <ColorField label="Fin" value={last} swatches={swatches} onPreview={(c) => onPreview(grad(first, c))} onCommit={(c) => onCommit(grad(first, c))} />
          {paint.type === 'linear' && (
            <Slider label="Angle" value={angle} min={0} max={360} unit="°"
              onPreview={(a) => onPreview(grad(first, last, a))} onCommit={(a) => onCommit(grad(first, last, a))} />
          )}
        </>
      )}
    </>
  );
}

export function ShadowEditor({ value, unit, swatches, onPreview, onCommit, defaults }: {
  value: Shadow | null; unit: number; swatches: string[]; defaults: Shadow;
  onPreview: (s: Shadow | null) => void; onCommit: (s: Shadow | null) => void;
}) {
  const s = value ?? defaults;
  const set = (patch: Partial<Shadow>, fn: (s: Shadow) => void) => fn({ ...s, ...patch });
  return (
    <>
      <Switch label="Ombre portée" on={!!value} onChange={(on) => onCommit(on ? defaults : null)} />
      {value && (
        <>
          <ColorField value={s.color} swatches={['rgba(0,0,0,0.6)', '#000000', '#ffffff', ...swatches]}
            onPreview={(c) => set({ color: c }, onPreview)} onCommit={(c) => set({ color: c }, onCommit)} />
          <Slider label="Flou" value={s.blur} min={0} max={Math.max(20, unit)} unit="px" onPreview={(v) => set({ blur: v }, onPreview)} onCommit={(v) => set({ blur: v }, onCommit)} />
          <Slider label="Décalage horizontal" value={s.x} min={-unit} max={unit} unit="px" onPreview={(v) => set({ x: v }, onPreview)} onCommit={(v) => set({ x: v }, onCommit)} />
          <Slider label="Décalage vertical" value={s.y} min={-unit} max={unit} unit="px" onPreview={(v) => set({ y: v }, onPreview)} onCommit={(v) => set({ y: v }, onCommit)} />
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ text

function StyleTile({ preset, text, selected, onPick }: { preset: TextStylePreset; text: string; selected: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const W = 280;
    const H = 152;
    const fontSize = 64;
    const doc: Document = {
      schemaVersion: 1, id: 'tile', name: '', preset: null, version: 0, createdAt: '', updatedAt: '',
      canvas: { width: W, height: H, background: { type: 'solid', color: '#4a5060' } },
      layers: [{
        id: 't', type: 'text', x: 14, y: 10, width: W - 28, height: H - 20, rotation: 0, opacity: 1, visible: true, locked: false,
        blendMode: 'normal', text, fontFamily: 'Inter', fontWeight: 400, fontSize, lineHeight: 1.1, letterSpacing: 0,
        align: 'center', verticalAlign: 'middle', textTransform: 'none', fit: 'shrink', minFontSize: 14,
        fill: { type: 'solid', color: '#fff' }, strokes: [], shadow: null, glow: null, extrude: null, curve: 0, background: null,
        ...scaleStyle(preset.style, fontSize),
      } as TextLayer],
    };
    void loadFont(preset.style.fontFamily!).then(() => {
      const c = ref.current;
      if (!alive || !c) return;
      const k = Math.min(window.devicePixelRatio || 1, 2);
      c.width = W * k;
      c.height = H * k;
      renderDocument(c.getContext('2d')!, doc, browserEnv, { scale: k });
    });
    return () => { alive = false; };
  }, [preset, text]);
  return (
    <button className={`style-tile ${selected ? 'on' : ''}`} onClick={onPick} aria-label={preset.label} title={`${preset.label} — ${preset.use}`}>
      <canvas ref={ref} />
    </button>
  );
}

export function StylesPanel({ b, meta, onOps }: { b: Bind<TextLayer>; meta: Meta; onOps: (ops: Operation[]) => void }) {
  // Non-breaking spaces keep the sample on one line so tiles compare styles, not wrapping.
  const sample = (b.layer.text.trim().split(/\s+/).slice(0, 2).join('\u00a0') || 'Texte').slice(0, 16);
  const current = meta.textStyles.find((p) => p.style.fontFamily === b.layer.fontFamily
    && JSON.stringify(p.style.fill) === JSON.stringify(b.layer.fill));
  return (
    <div className="style-grid">
      {meta.textStyles.map((p) => (
        <StyleTile key={p.id} preset={p} text={sample} selected={current?.id === p.id}
          onPick={() => onOps([{ op: 'apply_text_style', id: b.layer.id, style: p.id }])} />
      ))}
    </div>
  );
}

export function TextPanel({ b }: { b: Bind<TextLayer> }) {
  const l = b.layer;
  const [text, setText] = useState(l.text);
  const timer = useRef<number>();
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (document.activeElement !== area.current) setText(l.text); }, [l.text]);
  useEffect(() => { area.current?.focus(); area.current?.select(); }, [l.id]);
  const flush = (v: string) => { window.clearTimeout(timer.current); if (v !== l.text) b.commit({ text: v }); };
  return (
    <>
      <div className="field">
        <textarea ref={area} value={text} aria-label="Texte" rows={3}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            b.preview({ text: v });
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => flush(v), 700);
          }}
          onBlur={() => flush(text)} />
      </div>
      <Slider label="Taille" value={l.fontSize} min={8} max={Math.max(400, l.fontSize)} unit="px"
        onPreview={(v) => b.preview({ fontSize: v })} onCommit={(v) => b.commit({ fontSize: v })} />
      <Seg label="Alignement" value={l.align} onChange={(v) => b.commit({ align: v })}
        options={[{ value: 'left', label: Icons.alignL, title: 'Gauche' }, { value: 'center', label: Icons.alignC, title: 'Centre' }, { value: 'right', label: Icons.alignR, title: 'Droite' }]} />
      <Seg label="Casse" value={l.textTransform} onChange={(v) => b.commit({ textTransform: v })}
        options={[{ value: 'none', label: 'Aa' }, { value: 'uppercase', label: 'AA' }, { value: 'lowercase', label: 'aa' }]} />
      <Switch label="Réduire pour tenir dans la boîte" on={l.fit === 'shrink'} onChange={(on) => b.commit({ fit: on ? 'shrink' : 'none' })} />
    </>
  );
}

export function FontPanel({ b, meta }: { b: Bind<TextLayer>; meta: Meta }) {
  const cats = useMemo(() => ['tout', ...new Set(meta.fonts.map((f) => f.category))], [meta]);
  const [cat, setCat] = useState('tout');
  const fonts = meta.fonts.filter((f) => cat === 'tout' || f.category === cat);
  const [, force] = useState(0);
  useEffect(() => {
    let alive = true;
    void Promise.all(fonts.map((f) => loadFont(f.family, f.weights[f.weights.length - 1].weight))).then(() => alive && force((n) => n + 1));
    return () => { alive = false; };
  }, [cat]); // eslint-disable-line react-hooks/exhaustive-deps
  const fam = meta.fonts.find((f) => f.family === b.layer.fontFamily);
  return (
    <>
      <div className="chips" role="tablist">
        {cats.map((c) => <button key={c} className={`chip ${c === cat ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      {fam && fam.weights.length > 1 && (
        <Seg label="Graisse" value={fam.weights.reduce((a, w) => (Math.abs(w.weight - b.layer.fontWeight) < Math.abs(a - b.layer.fontWeight) ? w.weight : a), fam.weights[0].weight)}
          onChange={(w) => b.commit({ fontWeight: w })} options={fam.weights.map((w) => ({ value: w.weight, label: String(w.weight) }))} />
      )}
      <div className="font-list">
        {fonts.map((f) => (
          <button key={f.family} className={`font-item ${f.family === b.layer.fontFamily ? 'on' : ''}`}
            style={{ fontFamily: `"${f.family}"`, fontWeight: f.weights[f.weights.length - 1].weight }}
            onClick={() => b.commit({ fontFamily: f.family, fontWeight: f.weights.some((w) => w.weight === b.layer.fontWeight) ? b.layer.fontWeight : f.weights[f.weights.length - 1].weight })}>
            {f.family}<small>{f.category}</small>
          </button>
        ))}
      </div>
    </>
  );
}

export function OutlinePanel({ b, swatches }: { b: Bind<TextLayer>; swatches: string[] }) {
  const l = b.layer;
  const max = Math.max(10, Math.round(l.fontSize * 0.25));
  const setStroke = (i: number, patch: Partial<TextLayer['strokes'][number]>, fn: (p: Partial<TextLayer>) => void) =>
    fn({ strokes: l.strokes.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const count = l.strokes.length;
  return (
    <>
      <Seg label="Contours" value={count} onChange={(n) => {
        const base = [{ color: '#000000', width: Math.round(l.fontSize * 0.06) }, { color: '#ffffff', width: Math.round(l.fontSize * 0.08) }, { color: '#000000', width: Math.round(l.fontSize * 0.05) }];
        b.commit({ strokes: Array.from({ length: n }, (_, i) => l.strokes[i] ?? base[i]) });
      }} options={[0, 1, 2, 3].map((n) => ({ value: n, label: n === 0 ? 'Aucun' : String(n) }))} />
      {l.strokes.map((s, i) => (
        <div key={i}>
          <ColorField label={count > 1 ? `Contour ${i + 1}${i === 0 ? ' (intérieur)' : i === count - 1 ? ' (extérieur)' : ''}` : 'Couleur'} value={s.color} swatches={swatches}
            onPreview={(c) => setStroke(i, { color: c }, b.preview)} onCommit={(c) => setStroke(i, { color: c }, b.commit)} />
          <Slider label="Épaisseur" value={s.width} min={0} max={max} step={0.5} unit="px"
            onPreview={(v) => setStroke(i, { width: v }, b.preview)} onCommit={(v) => setStroke(i, { width: v }, b.commit)} />
        </div>
      ))}
    </>
  );
}

export function GlowPanel({ b, swatches }: { b: Bind<TextLayer>; swatches: string[] }) {
  const g = b.layer.glow ?? { color: '#ff3fd2', blur: Math.round(b.layer.fontSize * 0.2), strength: 2 };
  const set = (p: Partial<typeof g>, fn: (x: Partial<TextLayer>) => void) => fn({ glow: { ...g, ...p } });
  return (
    <>
      <Switch label="Lueur" on={!!b.layer.glow} onChange={(on) => b.commit({ glow: on ? g : null })} />
      {b.layer.glow && (
        <>
          <ColorField value={g.color} swatches={swatches} onPreview={(c) => set({ color: c }, b.preview)} onCommit={(c) => set({ color: c }, b.commit)} />
          <Slider label="Rayon" value={g.blur} min={1} max={Math.max(40, b.layer.fontSize)} unit="px" onPreview={(v) => set({ blur: v }, b.preview)} onCommit={(v) => set({ blur: v }, b.commit)} />
          <Slider label="Intensité" value={g.strength} min={1} max={5} onPreview={(v) => set({ strength: v }, b.preview)} onCommit={(v) => set({ strength: v }, b.commit)} />
        </>
      )}
    </>
  );
}

export function ExtrudePanel({ b, swatches }: { b: Bind<TextLayer>; swatches: string[] }) {
  const e = b.layer.extrude ?? { depth: Math.round(b.layer.fontSize * 0.1), angle: 45, color: '#000000' };
  const set = (p: Partial<typeof e>, fn: (x: Partial<TextLayer>) => void) => fn({ extrude: { ...e, ...p } });
  const grad = e.gradient ?? { startColor: '#ff6ec7', endColor: '#5a0030' };
  return (
    <>
      <Switch label="Effet 3D" on={!!b.layer.extrude} onChange={(on) => b.commit({ extrude: on ? e : null })} />
      {b.layer.extrude && (
        <>
          <Slider label="Profondeur" value={e.depth} min={1} max={Math.min(80, Math.max(20, Math.round(b.layer.fontSize * 0.4)))} unit="px" onPreview={(v) => set({ depth: v }, b.preview)} onCommit={(v) => set({ depth: v }, b.commit)} />
          <Slider label="Direction" value={e.angle} min={0} max={360} unit="°" onPreview={(v) => set({ angle: v }, b.preview)} onCommit={(v) => set({ angle: v }, b.commit)} />
          <ColorField label="Couleur du relief" value={e.color} swatches={swatches} onPreview={(c) => set({ color: c }, b.preview)} onCommit={(c) => set({ color: c }, b.commit)} />
          <Switch label="Dégradé sur le relief" on={!!e.gradient} onChange={(on) => set({ gradient: on ? grad : null }, b.commit)} />
          {e.gradient && (
            <>
              <ColorField label="Avant (face)" value={grad.startColor} swatches={swatches} onPreview={(c) => set({ gradient: { ...grad, startColor: c } }, b.preview)} onCommit={(c) => set({ gradient: { ...grad, startColor: c } }, b.commit)} />
              <ColorField label="Arrière (fond)" value={grad.endColor} swatches={swatches} onPreview={(c) => set({ gradient: { ...grad, endColor: c } }, b.preview)} onCommit={(c) => set({ gradient: { ...grad, endColor: c } }, b.commit)} />
            </>
          )}
          <Slider label="Ombrage" value={e.shading ?? 0} min={0} max={1} step={0.05} onPreview={(v) => set({ shading: v }, b.preview)} onCommit={(v) => set({ shading: v }, b.commit)} />
        </>
      )}
    </>
  );
}

export function BevelPanel({ b, swatches }: { b: Bind<TextLayer>; swatches: string[] }) {
  const bv = b.layer.bevel ?? { depth: Math.max(1, Math.round(b.layer.fontSize * 0.08)), angle: 135, highlightColor: 'rgba(255,255,255,0.85)', shadowColor: 'rgba(0,0,0,0.6)', softness: Math.max(1, Math.round(b.layer.fontSize * 0.05)), style: 'inner' as const };
  const set = (p: Partial<typeof bv>, fn: (x: Partial<TextLayer>) => void) => fn({ bevel: { ...bv, ...p } });
  return (
    <>
      <Switch label="Biseau / chrome" on={!!b.layer.bevel} onChange={(on) => b.commit({ bevel: on ? bv : null })} />
      {b.layer.bevel && (
        <>
          <Seg label="Style" value={bv.style ?? 'inner'} onChange={(v) => set({ style: v }, b.commit)} options={[{ value: 'inner', label: 'Intérieur' }, { value: 'emboss', label: 'Estampé' }]} />
          <Slider label="Profondeur" value={bv.depth} min={1} max={30} unit="px" onPreview={(v) => set({ depth: v }, b.preview)} onCommit={(v) => set({ depth: v }, b.commit)} />
          <Slider label="Direction lumière" value={bv.angle ?? 135} min={0} max={360} unit="°" onPreview={(v) => set({ angle: v }, b.preview)} onCommit={(v) => set({ angle: v }, b.commit)} />
          <Slider label="Adoucissement" value={bv.softness ?? 4} min={0} max={20} unit="px" onPreview={(v) => set({ softness: v }, b.preview)} onCommit={(v) => set({ softness: v }, b.commit)} />
          <ColorField label="Lumière" value={bv.highlightColor ?? 'rgba(255,255,255,0.85)'} swatches={swatches} onPreview={(c) => set({ highlightColor: c }, b.preview)} onCommit={(c) => set({ highlightColor: c }, b.commit)} />
          <ColorField label="Ombre" value={bv.shadowColor ?? 'rgba(0,0,0,0.6)'} swatches={swatches} onPreview={(c) => set({ shadowColor: c }, b.preview)} onCommit={(c) => set({ shadowColor: c }, b.commit)} />
        </>
      )}
    </>
  );
}

export function InnerStrokePanel({ b, swatches }: { b: Bind<TextLayer>; swatches: string[] }) {
  const is = b.layer.innerStroke ?? { color: '#ffffff', width: Math.max(0.5, Math.round(b.layer.fontSize * 0.02)), inset: Math.max(1, Math.round(b.layer.fontSize * 0.06)), dash: undefined as number[] | undefined, opacity: 1 };
  const set = (p: Partial<typeof is>, fn: (x: Partial<TextLayer>) => void) => fn({ innerStroke: { ...is, ...p } });
  const stitch = is.dash && is.dash.length ? is.dash : [8, 5];
  return (
    <>
      <Switch label="Contour intérieur" on={!!b.layer.innerStroke} onChange={(on) => b.commit({ innerStroke: on ? is : null })} />
      {b.layer.innerStroke && (
        <>
          <ColorField value={is.color} swatches={swatches} onPreview={(c) => set({ color: c }, b.preview)} onCommit={(c) => set({ color: c }, b.commit)} />
          <Slider label="Épaisseur" value={is.width} min={0.5} max={20} step={0.5} unit="px" onPreview={(v) => set({ width: v }, b.preview)} onCommit={(v) => set({ width: v }, b.commit)} />
          <Slider label="Décalage intérieur" value={is.inset ?? 4} min={0} max={40} unit="px" onPreview={(v) => set({ inset: v }, b.preview)} onCommit={(v) => set({ inset: v }, b.commit)} />
          <Switch label="Couture (pointillés)" on={!!(is.dash && is.dash.length)} onChange={(on) => set({ dash: on ? stitch : undefined }, b.commit)} />
        </>
      )}
    </>
  );
}

export function BandPanel({ b, swatches }: { b: Bind<TextLayer>; swatches: string[] }) {
  const k = b.layer.fontSize / 100;
  const bg = b.layer.background ?? { color: '#e11d2e', paddingX: Math.round(22 * k), paddingY: Math.round(10 * k), radius: Math.round(6 * k) };
  const set = (p: Partial<typeof bg>, fn: (x: Partial<TextLayer>) => void) => fn({ background: { ...bg, ...p } });
  return (
    <>
      <Switch label="Bandeau derrière le texte" on={!!b.layer.background} onChange={(on) => b.commit({ background: on ? bg : null })} />
      {b.layer.background && (
        <>
          <ColorField value={bg.color} swatches={swatches} onPreview={(c) => set({ color: c }, b.preview)} onCommit={(c) => set({ color: c }, b.commit)} />
          <Slider label="Marge horizontale" value={bg.paddingX} min={0} max={Math.max(40, b.layer.fontSize)} unit="px" onPreview={(v) => set({ paddingX: v }, b.preview)} onCommit={(v) => set({ paddingX: v }, b.commit)} />
          <Slider label="Marge verticale" value={bg.paddingY} min={0} max={Math.max(30, b.layer.fontSize * 0.6)} unit="px" onPreview={(v) => set({ paddingY: v }, b.preview)} onCommit={(v) => set({ paddingY: v }, b.commit)} />
          <Slider label="Arrondi" value={bg.radius} min={0} max={Math.max(30, b.layer.fontSize * 0.6)} unit="px" onPreview={(v) => set({ radius: v }, b.preview)} onCommit={(v) => set({ radius: v }, b.commit)} />
        </>
      )}
    </>
  );
}

export function SpacingPanel({ b }: { b: Bind<TextLayer> }) {
  return (
    <>
      <Slider label="Espacement des lettres" value={b.layer.letterSpacing} min={-0.1} max={0.5} step={0.005}
        format={(v) => `${Math.round(v * 1000) / 1000} em`} onPreview={(v) => b.preview({ letterSpacing: v })} onCommit={(v) => b.commit({ letterSpacing: v })} />
      <Slider label="Interligne" value={b.layer.lineHeight} min={0.7} max={2} step={0.01}
        onPreview={(v) => b.preview({ lineHeight: v })} onCommit={(v) => b.commit({ lineHeight: v })} />
      <Seg label="Position verticale" value={b.layer.verticalAlign} onChange={(v) => b.commit({ verticalAlign: v })}
        options={[{ value: 'top', label: 'Haut' }, { value: 'middle', label: 'Milieu' }, { value: 'bottom', label: 'Bas' }]} />
    </>
  );
}

// ------------------------------------------------------------------ shape / image

/** Ready-made paths on a 0 0 100 100 grid. */
export const PATH_PRESETS: { id: string; label: string; d: string; fillRule?: 'evenodd' }[] = [
  { id: 'heart', label: 'Cœur', d: 'M50 88 C20 66 6 48 6 32 C6 18 17 8 30 8 C39 8 46 13 50 21 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 48 80 66 50 88 Z' },
  { id: 'arrow', label: 'Flèche', d: 'M4 38 H58 V16 L96 50 L58 84 V62 H4 Z' },
  { id: 'bubble', label: 'Bulle', d: 'M14 8 H86 Q96 8 96 18 V60 Q96 70 86 70 H40 L20 92 L24 70 H14 Q4 70 4 60 V18 Q4 8 14 8 Z' },
  { id: 'bolt', label: 'Éclair', d: 'M58 2 L14 56 H46 L38 98 L86 40 H54 Z' },
  { id: 'badge', label: 'Badge', d: 'M50 2 L61 14 L77 10 L80 26 L95 33 L88 48 L96 62 L81 69 L79 86 L62 83 L50 96 L38 83 L21 86 L19 69 L4 62 L12 48 L5 33 L20 26 L23 10 L39 14 Z' },
  { id: 'ring', label: 'Anneau', fillRule: 'evenodd', d: 'M50 2 A48 48 0 1 1 49.99 2 Z M50 26 A24 24 0 1 0 50.01 26 Z' },
];

export function ShapeKindPanel({ b, onPenEdit }: { b: Bind<ShapeLayer>; onPenEdit?: () => void }) {
  const l = b.layer;
  const [draft, setDraft] = useState(l.d ?? '');
  useEffect(() => setDraft(l.d ?? ''), [l.d]);
  const valid = isValidPath(draft);
  return (
    <>
      <Seg value={l.shape} onChange={(v) => b.commit(v === 'path' ? { shape: v, d: l.d ?? PATH_PRESETS[0].d } : { shape: v })}
        options={[{ value: 'rect', label: '▭' }, { value: 'ellipse', label: '◯' }, { value: 'triangle', label: '△' }, { value: 'star', label: '☆' }, { value: 'line', label: '—' }, { value: 'path', label: '✎', title: 'Tracé' }]} />
      <div className="field-label" style={{ marginTop: 14 }}><span>Formes tracées</span></div>
      <div className="row">
        {PATH_PRESETS.map((p) => (
          <button key={p.id} className={`btn path-btn ${l.shape === 'path' && l.d === p.d ? 'on' : ''}`} title={p.label} aria-label={p.label}
            onClick={() => b.commit({ shape: 'path', d: p.d, fillRule: p.fillRule ?? 'nonzero' })}>
            <svg viewBox="0 0 100 100"><path d={p.d} fillRule={p.fillRule} /></svg>
          </button>
        ))}
      </div>
      {l.shape === 'path' && l.d && onPenEdit && !l.locked && (
        penEditFromLayer(l.d, l, l.rotation)
          ? <button className="btn pen-start" style={{ marginTop: 14 }} onClick={onPenEdit}>{Icons.pen}<span><b>Modifier le tracé au doigt</b><small>Déplacer les points et les courbes, en ajouter, en retirer</small></span></button>
          : <p className="hint" style={{ marginTop: 14 }}>Ce tracé a un trou ou plusieurs morceaux : la plume ne l’ouvre pas, pour ne rien perdre. Il se modifie dans le champ Tracé SVG ci-dessous.</p>
      )}
      {l.shape === 'path' && (
        <div className="field">
          <label htmlFor="path-d">Tracé SVG (d) — grille conseillée 0 0 100 100</label>
          <textarea id="path-d" rows={3} spellCheck={false} value={draft} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => { if (valid && draft !== l.d) b.commit({ d: draft }); }} />
          {!valid && <p className="hint" style={{ color: 'var(--danger)' }}>Tracé invalide : commence par M, puis des commandes M L H V C S Q T A Z suivies de leurs nombres.</p>}
          <Switch label="Trous (pair-impair)" on={l.fillRule === 'evenodd'} onChange={(on) => b.commit({ fillRule: on ? 'evenodd' : 'nonzero' })} />
        </div>
      )}
    </>
  );
}

export function StrokePanel({ b, swatches }: { b: Bind<ShapeLayer | ImageLayer>; swatches: string[] }) {
  const s = b.layer.stroke ?? { color: '#ffffff', width: 8 };
  const set = (p: Partial<typeof s>, fn: (x: Partial<ShapeLayer>) => void) => fn({ stroke: { ...s, ...p } });
  return (
    <>
      <Switch label="Contour" on={!!b.layer.stroke} onChange={(on) => b.commit({ stroke: on ? s : null })} />
      {b.layer.stroke && (
        <>
          <ColorField value={s.color} swatches={swatches} onPreview={(c) => set({ color: c }, b.preview)} onCommit={(c) => set({ color: c }, b.commit)} />
          <Slider label="Épaisseur" value={s.width} min={0} max={60} unit="px" onPreview={(v) => set({ width: v }, b.preview)} onCommit={(v) => set({ width: v }, b.commit)} />
          {b.layer.type === 'shape' && (() => {
            const st = b.layer.stroke as NonNullable<ShapeLayer['stroke']>;
            const put = (p: Partial<typeof st>) => b.commit({ stroke: { ...st, ...p } } as Partial<ShapeLayer>);
            return (
              <>
                <Seg label="Bouts" value={st.lineCap ?? 'butt'} onChange={(v) => put({ lineCap: v })}
                  options={[{ value: 'butt', label: 'Plats' }, { value: 'round', label: 'Ronds' }, { value: 'square', label: 'Carrés' }]} />
                <Seg label="Angles" value={st.lineJoin ?? 'round'} onChange={(v) => put({ lineJoin: v })}
                  options={[{ value: 'miter', label: 'Pointus' }, { value: 'round', label: 'Ronds' }, { value: 'bevel', label: 'Coupés' }]} />
              </>
            );
          })()}
        </>
      )}
    </>
  );
}

export function RadiusPanel({ b }: { b: Bind<ShapeLayer | ImageLayer> }) {
  return (
    <Slider label="Arrondi des coins" value={b.layer.radius} min={0} max={Math.round(Math.min(b.layer.width, b.layer.height) / 2)} unit="px"
      onPreview={(v) => b.preview({ radius: v })} onCommit={(v) => b.commit({ radius: v })} />
  );
}

export function AdjustPanel({ b }: { b: Bind<ImageLayer> }) {
  const f = b.layer.filters;
  const set = (p: Partial<typeof f>, fn: (x: Partial<ImageLayer>) => void) => fn({ filters: { ...f, ...p } });
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <>
      <Slider label="Luminosité" value={f.brightness} min={0} max={2} step={0.01} format={pct} onPreview={(v) => set({ brightness: v }, b.preview)} onCommit={(v) => set({ brightness: v }, b.commit)} />
      <Slider label="Contraste" value={f.contrast} min={0} max={2} step={0.01} format={pct} onPreview={(v) => set({ contrast: v }, b.preview)} onCommit={(v) => set({ contrast: v }, b.commit)} />
      <Slider label="Saturation" value={f.saturation} min={0} max={2} step={0.01} format={pct} onPreview={(v) => set({ saturation: v }, b.preview)} onCommit={(v) => set({ saturation: v }, b.commit)} />
      <Slider label="Flou" value={f.blur} min={0} max={40} unit="px" onPreview={(v) => set({ blur: v }, b.preview)} onCommit={(v) => set({ blur: v }, b.commit)} />
      <Slider label="Noir et blanc" value={f.grayscale} min={0} max={1} step={0.01} format={pct} onPreview={(v) => set({ grayscale: v }, b.preview)} onCommit={(v) => set({ grayscale: v }, b.commit)} />
      <Slider label="Sépia" value={f.sepia} min={0} max={1} step={0.01} format={pct} onPreview={(v) => set({ sepia: v }, b.preview)} onCommit={(v) => set({ sepia: v }, b.commit)} />
      <Slider label="Teinte" value={f.hueRotate} min={0} max={360} unit="°" onPreview={(v) => set({ hueRotate: v }, b.preview)} onCommit={(v) => set({ hueRotate: v }, b.commit)} />
      <div className="row">
        <button className="btn" onClick={() => b.commit({ filters: { brightness: 1, contrast: 1, saturation: 1, blur: 0, grayscale: 0, sepia: 0, hueRotate: 0 } })}>Réinitialiser</button>
      </div>
      <Seg label="Cadrage" value={b.layer.fit} onChange={(v) => b.commit({ fit: v })}
        options={[{ value: 'cover', label: 'Remplir' }, { value: 'contain', label: 'Entière' }, { value: 'fill', label: 'Étirer' }]} />
    </>
  );
}

const MASKS: { value: ImageLayer['mask']; label: string; title: string }[] = [
  { value: 'none', label: '▭', title: 'Aucun' }, { value: 'circle', label: '◯', title: 'Cercle' },
  { value: 'rounded', label: '▢', title: 'Arrondi' }, { value: 'diamond', label: '◇', title: 'Losange' },
  { value: 'hexagon', label: '⬡', title: 'Hexagone' }, { value: 'star', label: '☆', title: 'Étoile' },
];

export function MaskPanel({ b }: { b: Bind<ImageLayer> }) {
  const square = () => {
    const s = Math.min(b.layer.width, b.layer.height);
    b.commit({ x: Math.round(b.layer.x + (b.layer.width - s) / 2), y: Math.round(b.layer.y + (b.layer.height - s) / 2), width: s, height: s });
  };
  return (
    <>
      <Seg value={b.layer.mask} onChange={(v) => b.commit({ mask: v })} options={MASKS} />
      <p className="hint">{MASKS.find((m) => m.value === b.layer.mask)?.title}. Le masque suit la boîte de l’image : rends-la carrée pour un cercle parfait.</p>
      {b.layer.width !== b.layer.height && <button className="btn" onClick={square}>Rendre carré</button>}
      {b.layer.paintMask && (
        <>
          <p className="hint" style={{ marginTop: 14 }}>Masque personnalisé appliqué (détourage ou <code>mask_image</code> de l’IA).</p>
          <button className="btn" onClick={() => b.commit({ paintMask: null })}>Retirer le masque</button>
        </>
      )}
    </>
  );
}

export function CropPanel({ b }: { b: Bind<ImageLayer> }) {
  const c = b.layer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const edges = { left: c.x, top: c.y, right: 1 - c.x - c.width, bottom: 1 - c.y - c.height };
  const make = (e: typeof edges): ImageLayer['crop'] => {
    const left = Math.min(e.left, 0.95 - e.right);
    const top = Math.min(e.top, 0.95 - e.bottom);
    const crop = { x: left, y: top, width: Math.max(0.05, 1 - left - e.right), height: Math.max(0.05, 1 - top - e.bottom) };
    return crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1 ? null : crop;
  };
  const slider = (key: keyof typeof edges, label: string) => (
    <Slider label={label} value={edges[key]} min={0} max={0.9} step={0.005} format={(v) => `${Math.round(v * 100)} %`}
      onPreview={(v) => b.preview({ crop: make({ ...edges, [key]: v }) })} onCommit={(v) => b.commit({ crop: make({ ...edges, [key]: v }) })} />
  );
  return (
    <>
      {slider('left', 'Gauche')}{slider('right', 'Droite')}{slider('top', 'Haut')}{slider('bottom', 'Bas')}
      <div className="row">
        <button className="btn" disabled={!b.layer.crop} onClick={() => b.commit({ crop: null })}>Annuler le recadrage</button>
      </div>
    </>
  );
}

export function GradientTextPanel({ b, swatches }: { b: Bind<TextLayer>; swatches: string[] }) {
  const g = b.layer.gradientFill;
  const first = g?.stops[0].color ?? '#ffd400';
  const last = g?.stops[g.stops.length - 1].color ?? '#ff3d77';
  const make = (p: { type?: 'linear' | 'radial'; angle?: number; a?: string; z?: string }): TextLayer['gradientFill'] => ({
    type: p.type ?? g?.type ?? 'linear', angle: p.angle ?? g?.angle ?? 90,
    stops: [{ offset: 0, color: p.a ?? first }, { offset: 1, color: p.z ?? last }],
  });
  return (
    <>
      <Switch label="Dégradé sur les lettres" on={!!g} onChange={(on) => b.commit({ gradientFill: on ? make({}) : null })} />
      {g && (
        <>
          <Seg value={g.type} onChange={(v) => b.commit({ gradientFill: make({ type: v }) })}
            options={[{ value: 'linear', label: 'Linéaire' }, { value: 'radial', label: 'Radial' }]} />
          <ColorField label="Début" value={first} swatches={swatches} onPreview={(c) => b.preview({ gradientFill: make({ a: c }) })} onCommit={(c) => b.commit({ gradientFill: make({ a: c }) })} />
          <ColorField label="Fin" value={last} swatches={swatches} onPreview={(c) => b.preview({ gradientFill: make({ z: c }) })} onCommit={(c) => b.commit({ gradientFill: make({ z: c }) })} />
          {g.type === 'linear' && (
            <Slider label="Angle" value={g.angle} min={0} max={360} unit="°"
              onPreview={(v) => b.preview({ gradientFill: make({ angle: v }) })} onCommit={(v) => b.commit({ gradientFill: make({ angle: v }) })} />
          )}
          <p className="hint">Le dégradé remplace la couleur des lettres ; contours, ombre, lueur et 3D restent actifs.</p>
        </>
      )}
    </>
  );
}

export function GroupPanel({ group, onOps }: { group: GroupLayer; onOps: (ops: Operation[]) => void }) {
  return (
    <>
      <p className="hint">{group.children.length} calques groupés : ils se déplacent, se redimensionnent, tournent et se verrouillent ensemble.</p>
      <div className="group-list">
        {[...group.children].reverse().map((c) => (
          <div key={c.id} className="group-item"><span className="ltype"><LayerIcon type={c.type} /></span><span>{layerName(c)}</span></div>
        ))}
      </div>
      {(() => {
        const mask = group.children[0];
        const can = group.children.length >= 2 && mask.type === 'shape' && mask.shape !== 'line';
        return (
          <>
            <Switch label="Découper par la forme du dessous" on={!!group.clip} onChange={(on) => can && onOps([{ op: 'update', id: group.id, props: { clip: on } }])} />
            <p className="hint">{can
              ? `Les autres calques sont découpés par la silhouette de « ${layerName(mask)} » (rayures, texture ou photo dans un écusson). Son contour reste par-dessus.`
              : 'Pour découper, le calque tout en bas du groupe doit être une forme (rectangle, ellipse, triangle, étoile ou tracé).'}</p>
          </>
        );
      })()}
      <button className="btn" onClick={() => onOps([{ op: 'ungroup', id: group.id }])}>{Icons.ungroup}Dégrouper</button>
    </>
  );
}

export interface GridSettings { show: boolean; size: number; snapGrid: boolean; smart: boolean; distances: boolean; safeZones: boolean }
export const DEFAULT_GRID: GridSettings = { show: false, size: 40, snapGrid: false, smart: true, distances: true, safeZones: false };

export function GridPanel({ grid, onChange }: { grid: GridSettings; onChange: (g: GridSettings) => void }) {
  const set = (p: Partial<GridSettings>) => onChange({ ...grid, ...p });
  return (
    <>
      <Switch label="Zones de sécurité du format (jamais exportées)" on={grid.safeZones} onChange={(v) => set({ safeZones: v })} />
      <Switch label="Afficher la grille" on={grid.show} onChange={(v) => set({ show: v })} />
      <Slider label="Taille des cases" value={grid.size} min={8} max={200} step={1} unit="px" onPreview={(v) => set({ size: v })} onCommit={(v) => set({ size: v })} />
      <Seg value={grid.size} onChange={(v) => set({ size: v })}
        options={[16, 24, 32, 48, 64, 96].map((n) => ({ value: n, label: String(n) }))} />
      <Switch label="Aimanter à la grille" on={grid.snapGrid} onChange={(v) => set({ snapGrid: v })} />
      <Switch label="Guides intelligents (bords et centres des autres calques)" on={grid.smart} onChange={(v) => set({ smart: v })} />
      <Switch label="Afficher les distances" on={grid.distances} onChange={(v) => set({ distances: v })} />
    </>
  );
}

// ------------------------------------------------------------------ layer / document

export function LayerPanel({ layer, onOps, onUpdate, onPreview, onCopy }: {
  layer: Layer; onOps: (ops: Operation[]) => void; onUpdate: (p: Partial<Layer>) => void; onPreview: (p: Partial<Layer>) => void; onCopy: () => void;
}) {
  const BLEND_LABELS: Record<string, string> = {
    normal: 'Normal', screen: 'Superposition claire (écran)', multiply: 'Produit (assombrir)', overlay: 'Incrustation', 'soft-light': 'Lumière douce',
    'hard-light': 'Lumière crue', darken: 'Assombrir', lighten: 'Éclaircir', 'color-dodge': 'Densité couleur −', 'color-burn': 'Densité couleur +',
    difference: 'Différence', exclusion: 'Exclusion', hue: 'Teinte', saturation: 'Saturation', color: 'Couleur', luminosity: 'Luminosité',
  };
  return (
    <>
      <Slider label="Opacité" value={layer.opacity} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)} %`}
        onPreview={(v) => onPreview({ opacity: v })} onCommit={(v) => onUpdate({ opacity: v })} />
      <div className="field">
        <label htmlFor="blend">Mode de fusion</label>
        <select id="blend" value={layer.blendMode} onChange={(e) => onUpdate({ blendMode: e.target.value as Layer['blendMode'] })}>
          {BLEND_MODES.map((m) => <option key={m} value={m}>{BLEND_LABELS[m] ?? m}</option>)}
        </select>
      </div>
      <Slider label="Rotation" value={layer.rotation} min={-180} max={180} unit="°"
        onPreview={(v) => onPreview({ rotation: v })} onCommit={(v) => onUpdate({ rotation: v })} />
      <Slider label="Flou du calque" value={layer.blur ?? 0} min={0} max={60} unit="px"
        onPreview={(v) => onPreview({ blur: v })} onCommit={(v) => onUpdate({ blur: v })} />
      <Slider label="Verre dépoli (flou de l’arrière-plan)" value={layer.backdropBlur ?? 0} min={0} max={60} unit="px"
        onPreview={(v) => onPreview({ backdropBlur: v })} onCommit={(v) => onUpdate({ backdropBlur: v })} />
      <div className="field">
        <div className="field-label"><span>Ordre</span></div>
        <div className="row">
          <button className="btn" onClick={() => onOps([{ op: 'move', id: layer.id, to: 'front' }])}>Premier plan</button>
          <button className="btn icon" aria-label="Avancer" onClick={() => onOps([{ op: 'move', id: layer.id, to: 'forward' }])}>{Icons.up}</button>
          <button className="btn icon" aria-label="Reculer" onClick={() => onOps([{ op: 'move', id: layer.id, to: 'backward' }])}>{Icons.down}</button>
          <button className="btn" onClick={() => onOps([{ op: 'move', id: layer.id, to: 'back' }])}>Arrière-plan</button>
        </div>
      </div>
      <div className="field">
        <div className="field-label"><span>Centrer dans la zone sûre</span></div>
        <div className="row">
          <button className="btn" onClick={() => onOps([{ op: 'align', ids: [layer.id], to: 'safe_area', horizontal: 'center' }])}>Horizontalement</button>
          <button className="btn" onClick={() => onOps([{ op: 'align', ids: [layer.id], to: 'safe_area', vertical: 'middle' }])}>Verticalement</button>
        </div>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn" onClick={onCopy}>{Icons.copy}Copier</button>
        <button className="btn" onClick={() => onOps([{ op: 'duplicate', id: layer.id, dx: 24, dy: 24 }])}>{Icons.duplicate}Dupliquer</button>
        <button className="btn" onClick={() => onUpdate({ locked: !layer.locked })}>{layer.locked ? Icons.unlock : Icons.lock}{layer.locked ? 'Déverrouiller' : 'Verrouiller'}</button>
        <button className="btn danger" onClick={() => onOps([{ op: 'remove', id: layer.id }])}>{Icons.trash}Supprimer</button>
      </div>
    </>
  );
}

export function BackgroundPanel({ doc, swatches, onCommit, onPreview, onUpload }: {
  doc: Document; swatches: string[]; onCommit: (bg: Background) => void; onPreview: (bg: Background) => void; onUpload: () => void;
}) {
  const bg = doc.canvas.background;
  return (
    <>
      <Seg value={bg.type === 'image' ? 'image' : 'paint'} onChange={(v) => (v === 'image' ? onUpload() : onCommit({ type: 'solid', color: '#ffffff' }))}
        options={[{ value: 'paint', label: 'Couleur / dégradé' }, { value: 'image', label: 'Photo' }]} />
      {bg.type === 'image' ? (
        <>
          <Slider label="Assombrir" value={bg.dim} min={0} max={0.9} step={0.01} format={(v) => `${Math.round(v * 100)} %`}
            onPreview={(v) => onPreview({ ...bg, dim: v })} onCommit={(v) => onCommit({ ...bg, dim: v })} />
          <Slider label="Flou" value={bg.blur} min={0} max={80} unit="px"
            onPreview={(v) => onPreview({ ...bg, blur: v })} onCommit={(v) => onCommit({ ...bg, blur: v })} />
          <button className="btn" onClick={onUpload}>{Icons.image}Changer la photo</button>
        </>
      ) : (
        <PaintEditor paint={bg} swatches={swatches} onPreview={(p) => p && onPreview(p)} onCommit={(p) => p && onCommit(p)} />
      )}
    </>
  );
}

const timeAgo = (iso: string) => {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
};

export const layerName = (l: Layer | ChildLayer): string => l.name ?? (
  l.type === 'text' ? l.text.replace(/\s+/g, ' ').slice(0, 40) || 'Texte vide'
    : l.type === 'image' ? 'Image'
    : l.type === 'group' ? `Groupe (${l.children.length})`
    : l.type === 'icon' ? `Icône ${l.iconName}`
    : `Forme (${l.shape})`);

export function LayersPanel({ doc, selectedId, onSelect, onUpdate, onOps, projectId }: {
  doc: Document; selectedId: string | null; onSelect: (id: string) => void;
  onUpdate: (id: string, p: Partial<Layer>) => void; onOps: (ops: Operation[]) => void; projectId: string;
}) {
  const [log, setLog] = useState<Commit[]>([]);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => { api.log(projectId).then(setLog).catch(() => undefined); }, [projectId, doc.version]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const groupable = picked.filter((id) => doc.layers.some((l) => l.id === id && l.type !== 'group'));
  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}>
        <button className={`btn ${picking ? 'on' : ''}`} onClick={() => { setPicking(!picking); setPicked([]); }}>{Icons.select}{picking ? 'Terminer' : 'Sélection multiple'}</button>
        {picking && (
          <button className="btn primary" disabled={groupable.length < 2}
            onClick={() => { onOps([{ op: 'group', ids: groupable }]); setPicking(false); setPicked([]); }}>
            {Icons.group}Grouper {groupable.length >= 2 ? `(${groupable.length})` : ''}
          </button>
        )}
      </div>
      {picking && <p className="hint">Coche au moins deux calques (pas déjà groupés), puis « Grouper ».</p>}
      {[...doc.layers].reverse().map((l, i) => (
        <div key={l.id}>
          <div className={`layer-row ${l.id === selectedId ? 'on' : ''} ${l.visible ? '' : 'hidden'}`}>
            {picking && (
              <input type="checkbox" className="pick" aria-label={`Choisir ${layerName(l)}`} checked={picked.includes(l.id)}
                disabled={l.type === 'group'} onChange={() => toggle(l.id)} />
            )}
            <button className="lname" onClick={() => (picking ? l.type !== 'group' && toggle(l.id) : onSelect(l.id))}>
              <span className="ltype"><LayerIcon type={l.type} /></span><span>{layerName(l)}</span>
            </button>
            {!picking && (
              <>
                {l.type === 'group' && <button className="btn ghost icon" aria-label="Dégrouper" onClick={() => onOps([{ op: 'ungroup', id: l.id }])}>{Icons.ungroup}</button>}
                <button className="btn ghost icon" aria-label="Monter" disabled={i === 0} onClick={() => onOps([{ op: 'move', id: l.id, to: 'forward' }])}>{Icons.up}</button>
                <button className="btn ghost icon" aria-label={l.visible ? 'Masquer' : 'Afficher'} onClick={() => onUpdate(l.id, { visible: !l.visible })}>{l.visible ? Icons.eye : Icons.eyeOff}</button>
                <button className="btn ghost icon" aria-label={l.locked ? 'Déverrouiller' : 'Verrouiller'} onClick={() => onUpdate(l.id, { locked: !l.locked })}>{l.locked ? Icons.lock : Icons.unlock}</button>
              </>
            )}
          </div>
          {l.type === 'group' && [...l.children].reverse().map((c) => (
            <div key={c.id} className="layer-row child">
              <span className="ltype"><LayerIcon type={c.type} /></span><span className="cname">{layerName(c)}</span>
            </div>
          ))}
        </div>
      ))}
      {!doc.layers.length && <p style={{ color: 'var(--text-3)' }}>Aucun calque pour l’instant.</p>}
      <h4 style={{ margin: '24px 0 4px', fontSize: 13, color: 'var(--text-2)' }}>Activité</h4>
      {log.slice(0, 30).map((c) => (
        <div key={`${c.version}-${c.at}`} className="log-item">
          <span className={`who ${c.origin}`}>{c.origin === 'agent' ? 'IA' : 'Toi'}</span>
          <span>{c.summary.join(' · ')}</span>
          <time>{timeAgo(c.at)}</time>
        </div>
      ))}
    </>
  );
}

export function ExportPanel({ doc, meta, onSelect }: { doc: Document; meta: Meta; onSelect: (id: string) => void }) {
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [scale, setScale] = useState(1);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => api.issues(doc.id).then(setIssues).catch(() => setIssues(null)), 400);
    return () => window.clearTimeout(t);
  }, [doc.id, doc.version]);

  async function download() {
    setBusy(true);
    try {
      const c = document.createElement('canvas');
      c.width = Math.round(doc.canvas.width * scale);
      c.height = Math.round(doc.canvas.height * scale);
      renderDocument(c.getContext('2d')!, doc, browserEnv, { scale });
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, `image/${format}`, 0.92));
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${doc.name.replace(/[^\w\- ]+/g, '').trim() || 'design'}.${format === 'jpeg' ? 'jpg' : format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } finally { setBusy(false); }
  }

  const errors = issues?.filter((i) => i.severity === 'error').length ?? 0;
  return (
    <>
      <Seg label="Format" value={format} onChange={setFormat}
        options={[{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPG' }, { value: 'webp', label: 'WebP' }]} />
      <Seg label={`Taille — ${Math.round(doc.canvas.width * scale)}×${Math.round(doc.canvas.height * scale)} px`} value={scale} onChange={setScale}
        options={[{ value: 0.5, label: '0,5×' }, { value: 1, label: '1×' }, { value: 2, label: '2×' }]} />
      <button className="btn primary" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={download}>
        {Icons.export}{busy ? 'Préparation…' : 'Télécharger'}
      </button>

      <button className="btn" style={{ width: '100%', marginTop: 8 }} onClick={() => api.downloadStak(doc.id).catch(() => undefined)}>
        {Icons.copy}Fichier .stak (projet modifiable)
      </button>
      <p className="hint">Le .stak garde tous les calques et réglages : on peut le rouvrir ici avec « Importer un .stak », ou le donner à une IA.</p>

      <h4 style={{ margin: '24px 0 4px', fontSize: 13, color: 'var(--text-2)' }}>
        Vérification {issues && (errors ? `— ${errors} problème${errors > 1 ? 's' : ''} à corriger` : '— tout est bon')}
      </h4>
      {issues?.map((i, n) => (
        <div key={n} className="issue">
          <span className={`sev ${i.severity}`} aria-label={i.severity} />
          <span>{i.message} {i.layerId && <button onClick={() => onSelect(i.layerId!)}>voir</button>}</span>
        </div>
      ))}

      <h4 style={{ margin: '24px 0 4px', fontSize: 13, color: 'var(--text-2)' }}>Connecter une IA</h4>
      <p style={{ fontSize: 13, color: 'var(--text-2)', margin: 0 }}>
        Ajoute ce serveur MCP dans Claude, ChatGPT ou Cursor, puis demande-lui de modifier « {doc.name} » (projet <code>{doc.id}</code>) :
      </p>
      <p><code style={{ wordBreak: 'break-all' }}>{mcpConnectorUrl(meta)}</code></p>
    </>
  );
}
