import type { Background, Document, ImageLayer, Layer, Paint, ShapeLayer, TextLayer } from './schema';
import { layoutText, fontString, transformText, type Ctx, type TextLayout } from './text';
import { parseColor, mix } from './color';

type AnyCanvas = { width: number; height: number; getContext(type: '2d'): unknown };

export interface RenderEnv {
  createCanvas(width: number, height: number): AnyCanvas;
  /** Returns a loaded image, or undefined while it is still loading. */
  getImage(src: string): CanvasImageSource | undefined;
}

export interface RenderOptions {
  /** Device pixels per canvas unit. */
  scale?: number;
  skip?: Set<string>;
  drawBackground?: boolean;
}

export interface RenderResult {
  text: Map<string, TextLayout>;
  missingImages: string[];
}

const rad = (d: number) => (d * Math.PI) / 180;
const ctxOf = (c: AnyCanvas) => c.getContext('2d') as Ctx;

interface Box { x: number; y: number; w: number; h: number }

function makePaint(ctx: Ctx, paint: Paint, b: Box): string | CanvasGradient {
  if (paint.type === 'solid') return paint.color;
  let g: CanvasGradient;
  if (paint.type === 'linear') {
    const a = rad(paint.angle);
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const half = (Math.abs(b.w * dx) + Math.abs(b.h * dy)) / 2;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  } else {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(b.w, b.h) / 2);
  }
  for (const s of paint.stops) g.addColorStop(s.offset, s.color);
  return g;
}

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function shapePath(ctx: Ctx, l: ShapeLayer) {
  const { width: w, height: h } = l;
  switch (l.shape) {
    case 'rect': roundRectPath(ctx, 0, 0, w, h, l.radius); break;
    case 'ellipse': ctx.beginPath(); ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'triangle':
      ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); break;
    case 'star': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.45 : 1;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = w / 2 + Math.cos(a) * (w / 2) * r;
        const py = h / 2 + Math.sin(a) * (h / 2) * r;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'line': ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); break;
  }
}

function applyShadow(ctx: Ctx, s: { color: string; blur: number; x: number; y: number } | null, scale: number) {
  if (!s) return;
  ctx.shadowColor = s.color;
  ctx.shadowBlur = s.blur * scale;
  ctx.shadowOffsetX = s.x * scale;
  ctx.shadowOffsetY = s.y * scale;
}

function clearShadow(ctx: Ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function drawShape(ctx: Ctx, l: ShapeLayer, scale: number) {
  shapePath(ctx, l);
  if (l.shape === 'line') {
    applyShadow(ctx, l.shadow, scale);
    ctx.lineCap = 'round';
    ctx.lineWidth = l.height;
    ctx.strokeStyle = l.fill ? makePaint(ctx, l.fill, { x: 0, y: 0, w: l.width, h: l.height }) : '#000';
    ctx.stroke();
    return;
  }
  if (l.fill) {
    applyShadow(ctx, l.shadow, scale);
    ctx.fillStyle = makePaint(ctx, l.fill, { x: 0, y: 0, w: l.width, h: l.height });
    ctx.fill();
    clearShadow(ctx);
  } else if (l.shadow && l.stroke) {
    applyShadow(ctx, l.shadow, scale);
  }
  if (l.stroke && l.stroke.width > 0) {
    ctx.lineWidth = l.stroke.width;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = l.stroke.color;
    ctx.stroke();
  }
}

function drawImageFit(
  ctx: Ctx, img: CanvasImageSource, fit: 'cover' | 'contain' | 'fill', w: number, h: number,
) {
  const iw = (img as { width: number }).width;
  const ih = (img as { height: number }).height;
  if (!iw || !ih || fit === 'fill') { ctx.drawImage(img, 0, 0, w, h); return; }
  if (fit === 'cover') {
    const k = Math.max(w / iw, h / ih);
    const sw = w / k;
    const sh = h / k;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
  } else {
    const k = Math.min(w / iw, h / ih);
    ctx.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
  }
}

function drawPlaceholder(ctx: Ctx, w: number, h: number) {
  ctx.fillStyle = 'rgba(128,128,128,0.35)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(128,128,128,0.8)';
  ctx.lineWidth = Math.max(2, Math.min(w, h) / 100);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.moveTo(w, 0); ctx.lineTo(0, h); ctx.stroke();
}

function drawImageLayer(ctx: Ctx, l: ImageLayer, env: RenderEnv, scale: number, missing: string[]) {
  const img = env.getImage(l.src);
  const { width: w, height: h } = l;
  if (!img) { missing.push(l.src); drawPlaceholder(ctx, w, h); return; }
  const f = l.filters;
  const filter = [
    f.brightness !== 1 && `brightness(${f.brightness})`,
    f.contrast !== 1 && `contrast(${f.contrast})`,
    f.saturation !== 1 && `saturate(${f.saturation})`,
    f.blur > 0 && `blur(${f.blur * scale}px)`,
  ].filter(Boolean).join(' ');
  const clipped = l.radius > 0;
  if (l.shadow) {
    ctx.save();
    applyShadow(ctx, l.shadow, scale);
    if (clipped) { roundRectPath(ctx, 0, 0, w, h, l.radius); ctx.fillStyle = '#000'; ctx.fill(); }
    else drawImageFit(ctx, img, l.fit, w, h);
    ctx.restore();
  }
  ctx.save();
  if (clipped) { roundRectPath(ctx, 0, 0, w, h, l.radius); ctx.clip(); }
  if (l.flipX) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  if (filter) ctx.filter = filter;
  drawImageFit(ctx, img, l.fit, w, h);
  ctx.restore();
  if (l.stroke && l.stroke.width > 0) {
    roundRectPath(ctx, 0, 0, w, h, l.radius);
    ctx.lineWidth = l.stroke.width;
    ctx.strokeStyle = l.stroke.color;
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- text

interface PlacedLine { text: string; width: number; x: number; y: number }

function placeLines(l: TextLayer, lay: TextLayout): PlacedLine[] {
  const firstBox = lay.fontSize * Math.max(1, Math.min(l.lineHeight, 1.2));
  const top = l.verticalAlign === 'top' ? 0
    : l.verticalAlign === 'bottom' ? l.height - lay.contentHeight
    : (l.height - lay.contentHeight) / 2;
  return lay.lines.map((line, i) => ({
    text: line.text,
    width: line.width,
    x: l.align === 'left' ? 0 : l.align === 'right' ? l.width - line.width : (l.width - line.width) / 2,
    y: top + firstBox / 2 + i * lay.lineHeightPx,
  }));
}

/** Canvas-space rectangle actually covered by the glyphs (unrotated layers; box bounds otherwise). */
export function textContentRect(l: TextLayer, lay: TextLayout) {
  if (l.rotation || l.curve) {
    const r = layerBoundsOf(l);
    return r;
  }
  const lines = placeLines(l, lay);
  if (!lines.length) return { x: l.x, y: l.y, width: 0, height: 0 };
  const minX = Math.min(...lines.map((ln) => ln.x));
  const maxX = Math.max(...lines.map((ln) => ln.x + ln.width));
  const top = lines[0].y - lay.fontSize / 2;
  return { x: l.x + minX, y: l.y + top, width: maxX - minX, height: lay.contentHeight };
}

function layerBoundsOf(l: TextLayer) {
  const a = rad(l.rotation);
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const w = l.width * c + l.height * s;
  const h = l.width * s + l.height * c;
  return { x: l.x + l.width / 2 - w / 2, y: l.y + l.height / 2 - h / 2, width: w, height: h };
}

type GlyphMode = 'fill' | 'stroke';

function drawGlyphs(ctx: Ctx, l: TextLayer, size: number, line: PlacedLine, mode: GlyphMode) {
  const draw = (s: string, x: number, y: number) => (mode === 'fill' ? ctx.fillText(s, x, y) : ctx.strokeText(s, x, y));
  const ls = l.letterSpacing * size;
  if (l.curve !== 0) {
    const bend = l.curve / 100;
    const R = l.width / (Math.abs(bend) * Math.PI);
    const L = line.width;
    const sag = R * (1 - Math.cos(Math.min(Math.PI, L / (2 * R))));
    const up = bend > 0;
    const cx = l.width / 2;
    const yMid = line.y + (up ? -sag / 2 : sag / 2);
    const cy = up ? yMid + R : yMid - R;
    let s = -L / 2;
    for (const ch of Array.from(line.text)) {
      const adv = ctx.measureText(ch).width + ls;
      const phi = (s + adv / 2) / R;
      ctx.save();
      if (up) { ctx.translate(cx + R * Math.sin(phi), cy - R * Math.cos(phi)); ctx.rotate(phi); }
      else { ctx.translate(cx + R * Math.sin(phi), cy + R * Math.cos(phi)); ctx.rotate(-phi); }
      ctx.textAlign = 'center';
      draw(ch, 0, 0);
      ctx.restore();
      s += adv;
    }
    return;
  }
  if (!ls) { draw(line.text, line.x, line.y); return; }
  let x = line.x;
  for (const ch of Array.from(line.text)) {
    draw(ch, x, line.y);
    x += ctx.measureText(ch).width + ls;
  }
}

function textPad(l: TextLayer, size: number) {
  const strokes = l.strokes.reduce((a, s) => a + s.width, 0);
  const ext = l.extrude ? l.extrude.depth : 0;
  const glow = l.glow ? l.glow.blur * 2 : 0;
  const sh = l.shadow ? l.shadow.blur * 2 + Math.max(Math.abs(l.shadow.x), Math.abs(l.shadow.y)) : 0;
  const bg = l.background ? Math.max(l.background.paddingX, l.background.paddingY) : 0;
  const curve = l.curve ? l.width / 2 : 0;
  return Math.ceil(strokes + ext + Math.max(glow, sh) + bg + curve + size * 0.6 + 4);
}

const cache = new Map<string, AnyCanvas>();
const CACHE_MAX = 96;

/** Must be called when fonts finish loading (cached text was drawn with fallback fonts). */
export function clearRenderCache() { cache.clear(); }

function renderTextComposite(l: TextLayer, lay: TextLayout, env: RenderEnv, scale: number) {
  const pad = textPad(l, lay.fontSize);
  const key = JSON.stringify([l.text, l.fontFamily, l.fontWeight, lay.fontSize, l.lineHeight, l.letterSpacing,
    l.align, l.verticalAlign, l.textTransform, l.fill, l.strokes, l.shadow, l.glow, l.extrude, l.curve,
    l.background, l.width, l.height, scale]);
  const hit = cache.get(key);
  if (hit) return { canvas: hit, pad };

  const W = Math.max(1, Math.ceil((l.width + pad * 2) * scale));
  const H = Math.max(1, Math.ceil((l.height + pad * 2) * scale));
  const glyphs = env.createCanvas(W, H);
  const g = ctxOf(glyphs);
  g.scale(scale, scale);
  g.translate(pad, pad);
  g.font = fontString(l.fontWeight, lay.fontSize, l.fontFamily);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.lineJoin = 'round';
  g.miterLimit = 2;

  const lines = placeLines(l, lay);
  const size = lay.fontSize;

  if (l.background) {
    const b = l.background;
    g.fillStyle = b.color;
    for (const ln of lines) {
      const lx = l.curve ? (l.width - ln.width) / 2 : ln.x;
      roundRectPath(g, lx - b.paddingX, ln.y - size * 0.55 - b.paddingY, ln.width + b.paddingX * 2, size * 1.1 + b.paddingY * 2, b.radius);
      g.fill();
    }
  }

  const radii: number[] = [];
  l.strokes.reduce((acc, s) => { radii.push(acc + s.width); return acc + s.width; }, 0);
  const outer = radii.length ? radii[radii.length - 1] : 0;

  if (l.extrude) {
    const e = l.extrude;
    const dx = Math.cos(rad(e.angle));
    const dy = Math.sin(rad(e.angle));
    const base = parseColor(e.color);
    const black = { r: 0, g: 0, b: 0, a: base.a };
    const steps = Math.ceil(e.depth * Math.min(scale, 2));
    for (let i = steps; i >= 1; i--) {
      const d = (i / steps) * e.depth;
      const c = mix(base, black, 0.35 * (i / steps));
      const col = `rgba(${c.r | 0},${c.g | 0},${c.b | 0},${c.a})`;
      g.save();
      g.translate(dx * d, dy * d);
      if (outer > 0) { g.lineWidth = outer * 2; g.strokeStyle = col; for (const ln of lines) drawGlyphs(g, l, size, ln, 'stroke'); }
      g.fillStyle = col;
      for (const ln of lines) drawGlyphs(g, l, size, ln, 'fill');
      g.restore();
    }
  }

  for (let i = radii.length - 1; i >= 0; i--) {
    g.lineWidth = radii[i] * 2;
    g.strokeStyle = l.strokes[i].color;
    for (const ln of lines) drawGlyphs(g, l, size, ln, 'stroke');
  }

  const minX = Math.min(...lines.map((ln) => (l.curve ? (l.width - ln.width) / 2 : ln.x)));
  const top = lines.length ? lines[0].y - size / 2 : 0;
  g.fillStyle = makePaint(g, l.fill, { x: minX, y: top, w: lay.contentWidth || l.width, h: lay.contentHeight || l.height });
  for (const ln of lines) drawGlyphs(g, l, size, ln, 'fill');

  let out = glyphs;
  if (l.glow || l.shadow) {
    out = env.createCanvas(W, H);
    const c = ctxOf(out);
    const far = W + 1000;
    const castShadow = (color: string, blur: number, ox: number, oy: number) => {
      c.save();
      c.shadowColor = color;
      c.shadowBlur = blur * scale;
      c.shadowOffsetX = ox * scale + far;
      c.shadowOffsetY = oy * scale;
      c.drawImage(glyphs as unknown as CanvasImageSource, -far, 0);
      c.restore();
    };
    if (l.glow) for (let i = 0; i < l.glow.strength; i++) castShadow(l.glow.color, l.glow.blur, 0, 0);
    if (l.shadow) castShadow(l.shadow.color, l.shadow.blur, l.shadow.x, l.shadow.y);
    c.drawImage(glyphs as unknown as CanvasImageSource, 0, 0);
  }

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return { canvas: out, pad };
}

function drawText(ctx: Ctx, l: TextLayer, env: RenderEnv, scale: number, results: RenderResult) {
  const lay = layoutText(ctx, l);
  results.text.set(l.id, lay);
  if (!transformText(l.text, l.textTransform).trim()) return;
  const { canvas, pad } = renderTextComposite(l, lay, env, scale);
  ctx.drawImage(canvas as unknown as CanvasImageSource, -pad, -pad, l.width + pad * 2, l.height + pad * 2);
}

// ---------------------------------------------------------------- document

function drawBackground(ctx: Ctx, bg: Background, w: number, h: number, env: RenderEnv, missing: string[]) {
  if (bg.type === 'image') {
    const img = env.getImage(bg.src);
    if (img) drawImageFit(ctx, img, 'cover', w, h);
    else { missing.push(bg.src); ctx.fillStyle = '#222'; ctx.fillRect(0, 0, w, h); }
    if (bg.dim > 0) { ctx.fillStyle = `rgba(0,0,0,${bg.dim})`; ctx.fillRect(0, 0, w, h); }
    return;
  }
  ctx.fillStyle = makePaint(ctx, bg, { x: 0, y: 0, w, h });
  ctx.fillRect(0, 0, w, h);
}

export function renderLayer(ctx: Ctx, layer: Layer, env: RenderEnv, scale: number, results: RenderResult) {
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = (layer.blendMode === 'normal' ? 'source-over' : layer.blendMode) as GlobalCompositeOperation;
  ctx.translate(layer.x + layer.width / 2, layer.y + layer.height / 2);
  if (layer.rotation) ctx.rotate(rad(layer.rotation));
  ctx.translate(-layer.width / 2, -layer.height / 2);
  if (layer.type === 'shape') drawShape(ctx, layer, scale);
  else if (layer.type === 'image') drawImageLayer(ctx, layer, env, scale, results.missingImages);
  else drawText(ctx, layer, env, scale, results);
  ctx.restore();
}

export function renderDocument(ctx: Ctx, doc: Document, env: RenderEnv, opts: RenderOptions = {}): RenderResult {
  const scale = opts.scale ?? 1;
  const results: RenderResult = { text: new Map(), missingImages: [] };
  ctx.save();
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, doc.canvas.width, doc.canvas.height);
  if (opts.drawBackground !== false) drawBackground(ctx, doc.canvas.background, doc.canvas.width, doc.canvas.height, env, results.missingImages);
  for (const layer of doc.layers) {
    if (!layer.visible || opts.skip?.has(layer.id)) continue;
    renderLayer(ctx, layer, env, scale, results);
  }
  ctx.restore();
  return results;
}

/** Every image src the document needs, so environments can preload them. */
export function imageSources(doc: Document): string[] {
  const out = new Set<string>();
  if (doc.canvas.background.type === 'image') out.add(doc.canvas.background.src);
  for (const l of doc.layers) if (l.type === 'image') out.add(l.src);
  return [...out];
}

/** Every font face (family + weight) the document needs. */
export function fontFaces(doc: Document): { family: string; weight: number }[] {
  const seen = new Map<string, { family: string; weight: number }>();
  for (const l of doc.layers) {
    if (l.type === 'text') seen.set(`${l.fontFamily}|${l.fontWeight}`, { family: l.fontFamily, weight: l.fontWeight });
  }
  return [...seen.values()];
}
