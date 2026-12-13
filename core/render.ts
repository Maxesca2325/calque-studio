import type { Background, Document, GroupLayer, IconLayer, ImageLayer, Layer, Paint, ShapeLayer, TextLayer } from './schema';
import { iconSrc } from './icons';
import { tracePath } from './path';
import { layoutText, spanLayout, fontString, transformText, charFont, type Ctx, type TextLayout, type StyledLine } from './text';
import { parseColor, mix } from './color';
import { childToCanvas, laidOutChildren } from './geometry';
import { buildField, applyMaterial, renderSdfInnerStroke } from './sdf';
import { applyAdjust, resolveAdjust, type Adjust } from './adjust';
import { fillPattern } from './pattern';
import { evalMotion, STILL, type MotionState } from './animation';

type AnyCanvas = { width: number; height: number; getContext(type: '2d'): unknown };

export interface RenderEnv {
  createCanvas(width: number, height: number): AnyCanvas;
  /** Returns a loaded image, or undefined while it is still loading. */
  getImage(src: string): CanvasImageSource | undefined;
}

export interface RenderOptions {
  /** Device pixels per canvas unit. */
  scale?: number;
  /** Time in seconds for animated documents (video frames). Undefined = the still design (every layer at rest). */
  time?: number;
  /** Part of the canvas to draw (a carousel slide); the output canvas is viewport-sized × scale. */
  viewport?: { x: number; y: number; width: number; height: number };
  skip?: Set<string>;
  drawBackground?: boolean;
}

export interface RenderResult {
  text: Map<string, TextLayout>;
  missingImages: string[];
  /** Internal: animation time and canvas size, threaded to every layer. */
  time?: number;
  canvasMin?: number;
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
    case 'path': if (l.d) tracePath(ctx, l.d, w, h); else ctx.beginPath(); break;
  }
}

function applyShadow(ctx: Ctx, s: { color: string; blur: number; x: number; y: number } | null, scale: number) {
  if (!s) return;
  ctx.shadowColor = s.color;
  ctx.shadowBlur = s.blur * scale;
  ctx.shadowOffsetX = s.x * scale;
  ctx.shadowOffsetY = s.y * scale;
}

/** Draws fn several times, once per extra stacked shadow (shadow only: the shape itself is pushed off-canvas). */
function stackShadows(ctx: Ctx, shadows: { color: string; blur: number; x: number; y: number }[] | undefined, scale: number, draw: () => void) {
  if (!shadows?.length) return;
  const far = 100000;
  for (const s of shadows) {
    ctx.save();
    ctx.shadowColor = s.color;
    ctx.shadowBlur = s.blur * scale;
    // Offset in device space: transform-independent, so the shadow lands at x/y even on a rotated layer.
    const m = ctx.getTransform();
    // Move the drawing far away in user space and bring its shadow back with the offset.
    const ux = far, uy = 0;
    const dxDev = m.a * ux + m.c * uy, dyDev = m.b * ux + m.d * uy;
    ctx.shadowOffsetX = s.x * scale - dxDev;
    ctx.shadowOffsetY = s.y * scale - dyDev;
    ctx.translate(ux, uy);
    draw();
    ctx.restore();
  }
}

function clearShadow(ctx: Ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function drawShape(ctx: Ctx, l: ShapeLayer, scale: number, env?: RenderEnv) {
  if (l.shadows?.length && l.shape !== 'line' && (l.fill || l.stroke)) {
    stackShadows(ctx, l.shadows, scale, () => {
      shapePath(ctx, l);
      ctx.fillStyle = '#000';
      if (l.fill) ctx.fill(l.shape === 'path' ? l.fillRule : 'nonzero');
      else if (l.stroke) { ctx.lineWidth = l.stroke.width; ctx.strokeStyle = '#000'; ctx.stroke(); }
    });
  }
  shapePath(ctx, l);
  if (l.shape === 'line') {
    applyShadow(ctx, l.shadow, scale);
    ctx.lineCap = l.stroke?.lineCap ?? 'round';
    ctx.lineWidth = l.height;
    ctx.strokeStyle = l.fill ? makePaint(ctx, l.fill, { x: 0, y: 0, w: l.width, h: l.height }) : '#000';
    ctx.stroke();
    return;
  }
  if (l.fill) {
    applyShadow(ctx, l.shadow, scale);
    ctx.fillStyle = makePaint(ctx, l.fill, { x: 0, y: 0, w: l.width, h: l.height });
    ctx.fill(l.shape === 'path' ? l.fillRule : 'nonzero');
    clearShadow(ctx);
  } else if (l.shadow && l.stroke) {
    applyShadow(ctx, l.shadow, scale);
  }
  if (l.pattern && env) {
    // Texture over the fill (or alone when fill is null), clipped to the shape.
    ctx.save();
    clearShadow(ctx);
    shapePath(ctx, l);
    ctx.clip(l.shape === 'path' ? l.fillRule : 'nonzero');
    fillPattern(ctx as unknown as CanvasRenderingContext2D, l.pattern, l.width, l.height, scale, env.createCanvas);
    ctx.restore();
    shapePath(ctx, l);
  }
  if (l.stroke && l.stroke.width > 0) strokeShape(ctx, l.stroke);
}

/** Strokes the current path; cap/join stay inside save/restore so they never leak to other layers. */
function strokeShape(ctx: Ctx, st: NonNullable<ShapeLayer['stroke']>) {
  ctx.save();
  ctx.lineWidth = st.width;
  ctx.lineCap = st.lineCap ?? 'butt';
  ctx.lineJoin = st.lineJoin ?? 'round';
  ctx.miterLimit = 10;
  ctx.strokeStyle = st.color;
  ctx.stroke();
  ctx.restore();
}

function drawImageFit(
  ctx: Ctx, img: CanvasImageSource, fit: 'cover' | 'contain' | 'fill', w: number, h: number,
  crop: ImageLayer['crop'] = null,
) {
  const fw = (img as { width: number }).width;
  const fh = (img as { height: number }).height;
  if (!fw || !fh) { ctx.drawImage(img, 0, 0, w, h); return; }
  const cx = crop ? Math.min(crop.x, 0.99) * fw : 0;
  const cy = crop ? Math.min(crop.y, 0.99) * fh : 0;
  const iw = crop ? Math.max(1, Math.min(crop.width * fw, fw - cx)) : fw;
  const ih = crop ? Math.max(1, Math.min(crop.height * fh, fh - cy)) : fh;
  if (fit === 'fill') { ctx.drawImage(img, cx, cy, iw, ih, 0, 0, w, h); return; }
  if (fit === 'cover') {
    const k = Math.max(w / iw, h / ih);
    const sw = w / k;
    const sh = h / k;
    ctx.drawImage(img, cx + (iw - sw) / 2, cy + (ih - sh) / 2, sw, sh, 0, 0, w, h);
  } else {
    const k = Math.min(w / iw, h / ih);
    ctx.drawImage(img, cx, cy, iw, ih, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
  }
}

function polygonPath(ctx: Ctx, pts: [number, number][]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function maskPath(ctx: Ctx, mask: ImageLayer['mask'], w: number, h: number) {
  switch (mask) {
    case 'circle': ctx.beginPath(); ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'rounded': roundRectPath(ctx, 0, 0, w, h, Math.min(w, h) * 0.18); break;
    case 'diamond': polygonPath(ctx, [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]); break;
    case 'hexagon': polygonPath(ctx, Array.from({ length: 6 }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 3;
      return [w / 2 + Math.cos(a) * w / 2, h / 2 + Math.sin(a) * h / 2] as [number, number];
    })); break;
    case 'star': polygonPath(ctx, Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 0.45 : 1;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      return [w / 2 + Math.cos(a) * (w / 2) * r, h / 2 + Math.sin(a) * (h / 2) * r] as [number, number];
    })); break;
    default: ctx.beginPath(); ctx.rect(0, 0, w, h);
  }
}

function drawPlaceholder(ctx: Ctx, w: number, h: number) {
  ctx.fillStyle = 'rgba(128,128,128,0.35)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(128,128,128,0.8)';
  ctx.lineWidth = Math.max(2, Math.min(w, h) / 100);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.moveTo(w, 0); ctx.lineTo(0, h); ctx.stroke();
}

const imageCache = new Map<string, AnyCanvas>();
const IMAGE_CACHE_MAX = 32;
const MAX_SIDE = 8192;

/** Fades the composite to transparent towards one edge (destination-in keeps the alpha of the gradient). */
function applyFade(c: Ctx, fade: NonNullable<ImageLayer['gradientFade']>, w: number, h: number) {
  const s = fade.start / 100;
  const end = 1 - fade.intensity / 100;
  const [x0, y0, x1, y1] = fade.direction === 'bottom' ? [0, 0, 0, h] : fade.direction === 'top' ? [0, h, 0, 0]
    : fade.direction === 'right' ? [0, 0, w, 0] : [w, 0, 0, 0];
  const g = c.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(Math.min(s, 0.999), 'rgba(0,0,0,1)');
  g.addColorStop(1, `rgba(0,0,0,${end})`);
  c.globalCompositeOperation = 'destination-in';
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

/**
 * The image with its crop, fit, flip, filters, mask and fade baked in, cached by every visual parameter:
 * moving or rotating the layer reuses it, so filters are never recomputed during a drag.
 */
function imageComposite(l: ImageLayer, img: CanvasImageSource, env: RenderEnv, scale: number): AnyCanvas {
  const { width: w, height: h } = l;
  const k = Math.min(scale, MAX_SIDE / Math.max(w, h));
  const maskImg = l.paintMask ? env.getImage(l.paintMask) : undefined;
  const adj = resolveAdjust(l.look, l.adjust);
  const key = JSON.stringify([l.src, w, h, l.fit, l.crop, l.filters, l.mask, l.radius, l.flipX, l.flipY, adj, l.overlay, l.gradientFade, l.paintMask, !!maskImg, Math.round(k * 1000)]);
  const hit = imageCache.get(key);
  if (hit) return hit;

  const f = l.filters;
  const filter = [
    f.brightness !== 1 && `brightness(${f.brightness})`,
    f.contrast !== 1 && `contrast(${f.contrast})`,
    f.saturation !== 1 && `saturate(${f.saturation})`,
    f.blur > 0 && `blur(${f.blur * k}px)`,
    f.grayscale > 0 && `grayscale(${f.grayscale})`,
    f.sepia > 0 && `sepia(${f.sepia})`,
    f.hueRotate > 0 && `hue-rotate(${f.hueRotate}deg)`,
  ].filter(Boolean).join(' ');
  const out = env.createCanvas(Math.max(1, Math.ceil(w * k)), Math.max(1, Math.ceil(h * k)));
  const c = ctxOf(out);
  c.scale(k, k);
  c.save();
  if (l.mask !== 'none') { maskPath(c, l.mask, w, h); c.clip(); }
  else if (l.radius > 0) { roundRectPath(c, 0, 0, w, h, l.radius); c.clip(); }
  if (l.flipX) { c.translate(w, 0); c.scale(-1, 1); }
  if (l.flipY) { c.translate(0, h); c.scale(1, -1); }
  if (filter) c.filter = filter;
  drawImageFit(c, img, l.fit, w, h, l.crop);
  c.restore();
  if (adj) applyAdjust(out, adj, k, env.createCanvas);
  if (l.overlay && l.overlay.opacity > 0) {
    // Colour wash / gradient inside the photo's silhouette: blended on a copy, then kept where the photo is.
    const o = env.createCanvas(out.width, out.height);
    const oc = ctxOf(o);
    oc.drawImage(out as unknown as CanvasImageSource, 0, 0);
    oc.scale(k, k);
    oc.globalAlpha = l.overlay.opacity;
    oc.globalCompositeOperation = (l.overlay.blendMode === 'normal' ? 'source-over' : l.overlay.blendMode) as GlobalCompositeOperation;
    oc.fillStyle = makePaint(oc, l.overlay.fill, { x: 0, y: 0, w, h });
    oc.fillRect(0, 0, w, h);
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.globalAlpha = 1;
    oc.globalCompositeOperation = 'destination-in';
    oc.drawImage(out as unknown as CanvasImageSource, 0, 0);
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, out.width, out.height);
    c.drawImage(o as unknown as CanvasImageSource, 0, 0);
    c.restore();
  }
  if (l.gradientFade && l.gradientFade.intensity > 0) applyFade(c, l.gradientFade, w, h);
  // Painted mask: keep only where the mask image is opaque (hand eraser, or mask_image).
  if (maskImg) {
    c.save();
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(maskImg, 0, 0, w, h);
    c.restore();
  }

  if (imageCache.size >= IMAGE_CACHE_MAX) imageCache.delete(imageCache.keys().next().value as string);
  imageCache.set(key, out);
  return out;
}

function drawImageLayer(ctx: Ctx, l: ImageLayer, env: RenderEnv, scale: number, missing: string[]) {
  const img = env.getImage(l.src);
  const { width: w, height: h } = l;
  if (!img) { missing.push(l.src); drawPlaceholder(ctx, w, h); return; }
  const comp = imageComposite(l, img, env, scale) as unknown as CanvasImageSource;
  stackShadows(ctx, l.shadows, scale, () => ctx.drawImage(comp, 0, 0, w, h));
  // The shadow follows the composite's alpha: it hugs a cut-out subject and fades with gradientFade.
  if (l.shadow) {
    ctx.save();
    applyShadow(ctx, l.shadow, scale);
    ctx.drawImage(comp, 0, 0, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(comp, 0, 0, w, h);
  }
  const outline = () => (l.mask !== 'none' ? maskPath(ctx, l.mask, w, h) : roundRectPath(ctx, 0, 0, w, h, l.radius));
  if (l.stroke && l.stroke.width > 0) {
    outline();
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
  if (l.warp && l.warp.amount !== 0) { drawWarped(ctx, l, size, line, draw, ls); return; }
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

/** Kittl-style text transforms: each glyph placed (and tilted) along a wave, a rising line, a flag or a circle. */
function drawWarped(ctx: Ctx, l: TextLayer, size: number, line: PlacedLine, draw: (s: string, x: number, y: number) => void, ls: number) {
  const w = l.warp!;
  const k = w.amount / 100;
  const chars = Array.from(line.text);
  const adv = chars.map((ch) => ctx.measureText(ch).width + ls);
  if (w.type === 'circle') {
    // Text on a ring centred in the box; the line's distance from the box centre sets the ring radius.
    const cx = l.width / 2, cy = l.height / 2;
    const R = Math.max(size, Math.min(l.width, l.height) / 2 - size * 0.6) * (0.6 + 0.4 * Math.abs(k));
    const total = adv.reduce((a, b) => a + b, 0);
    const inside = k < 0;
    let s = -total / 2;
    chars.forEach((ch, i) => {
      const phi = (s + adv[i] / 2) / R;
      ctx.save();
      if (!inside) { ctx.translate(cx + R * Math.sin(phi), cy - R * Math.cos(phi)); ctx.rotate(phi); }
      else { ctx.translate(cx - R * Math.sin(phi), cy + R * Math.cos(phi)); ctx.rotate(-phi); }
      ctx.textAlign = 'center';
      draw(ch, 0, 0);
      ctx.restore();
      s += adv[i];
    });
    return;
  }
  let x = line.x;
  chars.forEach((ch, i) => {
    const xc = x + adv[i] / 2;
    const u = l.width > 0 ? xc / l.width : 0.5; // 0..1 across the box
    let dy = 0, rot = 0, sy = 1;
    if (w.type === 'wave') { dy = Math.sin(u * Math.PI * 2) * size * 0.35 * k; }
    else if (w.type === 'flag') {
      const amp = size * 0.45 * k * (0.3 + 0.7 * u);
      dy = Math.sin(u * Math.PI * 2.2) * amp;
      rot = Math.atan(Math.cos(u * Math.PI * 2.2) * amp * Math.PI * 2.2 / Math.max(1, l.width)) ;
    } else if (w.type === 'rise') { dy = -(u - 0.5) * size * 1.2 * k; rot = Math.atan(-size * 1.2 * k / Math.max(1, l.width)); }
    else if (w.type === 'bulge') { sy = 1 + 0.6 * k * Math.sin(u * Math.PI); }
    ctx.save();
    ctx.translate(xc, line.y + dy);
    if (rot) ctx.rotate(rot);
    if (sy !== 1) ctx.scale(1, sy);
    draw(ch, -adv[i] / 2 + ls / 2, 0);
    ctx.restore();
    x += adv[i];
  });
}

function textPad(l: TextLayer, size: number) {
  const strokes = l.strokes.reduce((a, s) => a + s.width, 0);
  const ext = l.extrude ? l.extrude.depth : 0;
  const glow = l.glow ? l.glow.blur * 2 : 0;
  const sh = l.shadow ? l.shadow.blur * 2 + Math.max(Math.abs(l.shadow.x), Math.abs(l.shadow.y)) : 0;
  const bg = l.background ? Math.max(l.background.paddingX, l.background.paddingY) : 0;
  const curve = l.curve || l.warp?.type === 'circle' ? l.width / 2 : l.warp ? size * 0.8 * Math.abs(l.warp.amount) / 100 + size * 0.3 : 0;
  return Math.ceil(strokes + ext + Math.max(glow, sh) + bg + curve + size * 0.6 + 4);
}

const cache = new Map<string, AnyCanvas>();
const CACHE_MAX = 96;

/** Must be called when fonts finish loading (cached text was drawn with fallback fonts). */
export function clearRenderCache() { cache.clear(); imageCache.clear(); bgCache.clear(); }

// ---- Studio text effects (texture, bevel, inner stroke): all clipped to the glyph silhouette ----

/** The glyph silhouette, solid, on its own device-space canvas (same scale/translate as the composite). */
function glyphMask(env: RenderEnv, W: number, H: number, scale: number, pad: number, l: TextLayer, lines: PlacedLine[], size: number): AnyCanvas {
  const m = env.createCanvas(W, H);
  const c = ctxOf(m);
  c.scale(scale, scale);
  c.translate(pad, pad);
  c.font = fontString(l.fontWeight, size, l.fontFamily);
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.lineJoin = 'round';
  c.fillStyle = '#000';
  for (const ln of lines) drawGlyphs(c, l, size, ln, 'fill');
  return m;
}

/** A soft coloured crescent on one edge of the silhouette (bevel highlight or inner shadow), kept inside the glyphs. */
function bevelBand(env: RenderEnv, W: number, H: number, scale: number, mask: AnyCanvas, tx: number, ty: number, color: string, soft: number): AnyCanvas {
  const s = env.createCanvas(W, H);
  const c = ctxOf(s);
  c.drawImage(mask as unknown as CanvasImageSource, 0, 0);
  c.globalCompositeOperation = 'destination-out';
  c.drawImage(mask as unknown as CanvasImageSource, tx * scale, ty * scale); // crescent on the edge opposite the shift
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = color;
  c.fillRect(0, 0, W, H);
  const b = env.createCanvas(W, H);
  const bc = ctxOf(b);
  if (soft > 0) bc.filter = `blur(${soft * scale}px)`;
  bc.drawImage(s as unknown as CanvasImageSource, 0, 0);
  bc.filter = 'none';
  bc.globalCompositeOperation = 'destination-in'; // reclip the blur to the silhouette
  bc.drawImage(mask as unknown as CanvasImageSource, 0, 0);
  return b;
}

/** An image texture tiled to cover the text and clipped to the glyph silhouette. */
function textureInGlyphs(env: RenderEnv, W: number, H: number, scale: number, pad: number, mask: AnyCanvas, tf: NonNullable<TextLayer['textureFill']>, ink: { x: number; y: number; w: number; h: number }): AnyCanvas | null {
  const img = env.getImage(tf.src);
  if (!img) return null;
  const iw = (img as { width: number }).width;
  const ih = (img as { height: number }).height;
  if (!iw || !ih) return null;
  const s = env.createCanvas(W, H);
  const c = ctxOf(s);
  c.scale(scale, scale);
  c.translate(pad, pad);
  const cover = Math.max(ink.w / iw, ink.h / ih) * (tf.scale ?? 1);
  const tw = Math.max(1, iw * cover);
  const th = Math.max(1, ih * cover);
  const ox = tf.offsetX ?? 0;
  const oy = tf.offsetY ?? 0;
  const startX = ink.x + ((((ox % tw) + tw) % tw)) - tw;
  const startY = ink.y + ((((oy % th) + th) % th)) - th;
  for (let y = startY; y < ink.y + ink.h + th; y += th)
    for (let x = startX; x < ink.x + ink.w + tw; x += tw) c.drawImage(img, x, y, tw, th);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'destination-in';
  c.drawImage(mask as unknown as CanvasImageSource, 0, 0);
  return s;
}

function renderTextComposite(l: TextLayer, lay: TextLayout, env: RenderEnv, scale: number) {
  const pad = textPad(l, lay.fontSize);
  const key = JSON.stringify([l.text, l.fontFamily, l.fontWeight, lay.fontSize, l.lineHeight, l.letterSpacing,
    l.align, l.verticalAlign, l.textTransform, l.fill, l.strokes, l.shadow, l.glow, l.extrude, l.curve, l.warp,
    l.background, l.gradientFill, l.textureFill, l.bevel, l.innerStroke, l.material3d, l.width, l.height, scale]);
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
    const gFront = e.gradient ? parseColor(e.gradient.startColor) : null;
    const gBack = e.gradient ? parseColor(e.gradient.endColor) : null;
    const shade = e.shading ?? 0;
    const steps = Math.ceil(e.depth * Math.min(scale, 2));
    for (let i = steps; i >= 1; i--) {
      const d = (i / steps) * e.depth;
      // tFront: 1 at the slice nearest the face (i=1), 0 at the back (i=steps).
      const tFront = steps > 1 ? (steps - i) / (steps - 1) : 1;
      let c = gFront && gBack ? mix(gBack, gFront, tFront) : mix(base, black, 0.35 * (i / steps));
      if (shade > 0) { const k = 1 - shade * (i / steps); c = { r: c.r * k, g: c.g * k, b: c.b * k, a: c.a }; }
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
  const inkBox = { x: minX, y: top, w: lay.contentWidth || l.width, h: lay.contentHeight || l.height };
  if (l.gradientFill) {
    // Glyphs alone on a scratch canvas, gradient kept only where they are, then composited over the outlines.
    const ink = env.createCanvas(W, H);
    const k = ctxOf(ink);
    k.scale(scale, scale);
    k.translate(pad, pad);
    k.font = g.font;
    k.textBaseline = 'middle';
    k.textAlign = 'left';
    k.fillStyle = '#000';
    for (const ln of lines) drawGlyphs(k, l, size, ln, 'fill');
    k.globalCompositeOperation = 'source-in';
    const gf = l.gradientFill;
    k.fillStyle = makePaint(k, gf.type === 'linear' ? { type: 'linear', angle: gf.angle, stops: gf.stops } : { type: 'radial', stops: gf.stops }, inkBox);
    k.fillRect(-pad, -pad, l.width + pad * 2, l.height + pad * 2);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(ink as unknown as CanvasImageSource, 0, 0);
    g.restore();
  } else {
    g.fillStyle = makePaint(g, l.fill, inkBox);
    for (const ln of lines) drawGlyphs(g, l, size, ln, 'fill');
  }

  // Studio effects inside the glyph silhouette, over the fill, before the shadow/glow is cast from `glyphs`.
  if (l.textureFill || l.bevel || l.innerStroke || l.material3d) {
    const mask = glyphMask(env, W, H, scale, pad, l, lines, size);
    const stamp = (c: AnyCanvas | null, blend?: string, alpha = 1) => {
      if (!c) return;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (blend) g.globalCompositeOperation = blend as GlobalCompositeOperation;
      g.globalAlpha = alpha;
      g.drawImage(c as unknown as CanvasImageSource, 0, 0);
      g.restore();
    };
    if (l.textureFill) stamp(textureInGlyphs(env, W, H, scale, pad, mask, l.textureFill, inkBox), l.textureFill.blendMode, l.textureFill.opacity ?? 1);
    if (l.bevel) {
      const bv = l.bevel;
      const a = rad(bv.angle ?? 135);
      const dx = Math.cos(a);
      const dy = -Math.sin(a);
      const emb = bv.style === 'emboss' ? 1.4 : 1;
      const d = bv.depth * emb;
      stamp(bevelBand(env, W, H, scale, mask, dx * d, dy * d, bv.shadowColor ?? 'rgba(0,0,0,0.65)', bv.softness ?? 4));
      stamp(bevelBand(env, W, H, scale, mask, -dx * d, -dy * d, bv.highlightColor ?? 'rgba(255,255,255,0.75)', bv.softness ?? 4));
    }

    // SDF-based relief (material3d) and inner contour share one distance field built from the glyph alpha mask.
    if (l.material3d || l.innerStroke) {
      const field = buildField(ctxOf(mask).getImageData(0, 0, W, H).data, W, H);
      if (l.material3d) {
        // The base colour face (fill / gradientFill) clipped to the glyphs, relit by the distance field, stamped over `g`.
        const face = env.createCanvas(W, H);
        const fc = ctxOf(face);
        fc.scale(scale, scale);
        fc.translate(pad, pad);
        fc.font = g.font;
        fc.textBaseline = 'middle';
        fc.textAlign = 'left';
        fc.fillStyle = '#000';
        for (const ln of lines) drawGlyphs(fc, l, size, ln, 'fill');
        fc.globalCompositeOperation = 'source-in';
        fc.fillStyle = l.gradientFill
          ? makePaint(fc, l.gradientFill.type === 'linear' ? { type: 'linear', angle: l.gradientFill.angle, stops: l.gradientFill.stops } : { type: 'radial', stops: l.gradientFill.stops }, inkBox)
          : makePaint(fc, l.fill, inkBox);
        fc.fillRect(-pad, -pad, l.width + pad * 2, l.height + pad * 2);
        fc.globalCompositeOperation = 'source-over';
        const img = fc.getImageData(0, 0, W, H);
        applyMaterial(img, field, l.material3d, scale);
        fc.putImageData(img, 0, 0);
        stamp(face);
      }
      if (l.innerStroke) {
        const is = l.innerStroke;
        let dashData: Uint8ClampedArray | null = null;
        if (is.dash && is.dash.length) {
          const dash = env.createCanvas(W, H);
          const dc = ctxOf(dash);
          dc.scale(scale, scale);
          dc.translate(pad, pad);
          dc.font = g.font;
          dc.textBaseline = 'middle';
          dc.textAlign = 'left';
          dc.lineWidth = (is.inset ?? 4) * 2 + is.width + 4;
          dc.strokeStyle = '#000';
          dc.lineJoin = 'round';
          dc.setLineDash(is.dash);
          for (const ln of lines) drawGlyphs(dc, l, size, ln, 'stroke');
          dc.setLineDash([]);
          dashData = dc.getImageData(0, 0, W, H).data;
        }
        const col = parseColor(is.color);
        const gc = ctxOf(glyphs);
        const comp = gc.getImageData(0, 0, W, H);
        renderSdfInnerStroke(comp, field, { r: col.r, g: col.g, b: col.b, a: col.a }, is.width * scale, (is.inset ?? 4) * scale, dashData, is.opacity ?? 1);
        gc.putImageData(comp, 0, 0);
      }
    }
  }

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

interface PlacedStyledLine { line: StyledLine; x: number; cy: number }
function placeStyledLines(l: TextLayer, sl: StyledLine[]): PlacedStyledLine[] {
  const total = sl.reduce((h, ln) => h + ln.size * l.lineHeight, 0);
  const top = l.verticalAlign === 'top' ? 0 : l.verticalAlign === 'bottom' ? l.height - total : (l.height - total) / 2;
  let cum = 0;
  return sl.map((line) => {
    const lh = line.size * l.lineHeight;
    const cy = top + cum + lh / 2;
    cum += lh;
    const x = l.align === 'left' ? 0 : l.align === 'right' ? l.width - line.width : (l.width - line.width) / 2;
    return { line, x, cy };
  });
}

function drawStyledLine(g: Ctx, pl: PlacedStyledLine, ls: number, mode: GlyphMode, fill: string | CanvasGradient) {
  let x = pl.x;
  for (const c of pl.line.chars) {
    g.font = charFont(c);
    const adv = g.measureText(c.ch).width + ls * c.size;
    if (mode === 'fill') { g.fillStyle = c.color ?? fill; g.fillText(c.ch, x, pl.cy); }
    else g.strokeText(c.ch, x, pl.cy);
    x += adv;
  }
}

function renderSpanComposite(l: TextLayer, sl: StyledLine[], lay: TextLayout, env: RenderEnv, scale: number) {
  const maxSize = Math.max(l.fontSize, ...sl.map((s) => s.size));
  const pad = textPad(l, maxSize);
  const key = JSON.stringify(['spans', l.spans, l.fontFamily, l.fontWeight, l.fontSize, l.lineHeight, l.letterSpacing,
    l.align, l.verticalAlign, l.textTransform, l.fill, l.strokes, l.shadow, l.glow, l.background, l.width, l.height, scale]);
  const hit = cache.get(key);
  if (hit) return { canvas: hit, pad };

  const W = Math.max(1, Math.ceil((l.width + pad * 2) * scale));
  const H = Math.max(1, Math.ceil((l.height + pad * 2) * scale));
  const glyphs = env.createCanvas(W, H);
  const g = ctxOf(glyphs);
  g.scale(scale, scale);
  g.translate(pad, pad);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.lineJoin = 'round';
  g.miterLimit = 2;
  const placed = placeStyledLines(l, sl);
  const ls = l.letterSpacing;

  if (l.background) {
    const b = l.background;
    g.fillStyle = b.color;
    for (const p of placed) {
      roundRectPath(g, p.x - b.paddingX, p.cy - p.line.size * 0.55 - b.paddingY, p.line.width + b.paddingX * 2, p.line.size * 1.1 + b.paddingY * 2, b.radius);
      g.fill();
    }
  }
  const radii: number[] = [];
  l.strokes.reduce((acc, s) => { radii.push(acc + s.width); return acc + s.width; }, 0);
  for (let i = radii.length - 1; i >= 0; i--) {
    g.lineWidth = radii[i] * 2;
    g.strokeStyle = l.strokes[i].color;
    for (const p of placed) drawStyledLine(g, p, ls, 'stroke', '#000');
  }
  const inkBox = { x: 0, y: 0, w: lay.contentWidth || l.width, h: lay.contentHeight || l.height };
  const fill = makePaint(g, l.fill, inkBox);
  for (const p of placed) drawStyledLine(g, p, ls, 'fill', fill);
  // Underlines, per underlined char.
  for (const p of placed) {
    let x = p.x;
    for (const c of p.line.chars) {
      g.font = charFont(c);
      const adv = g.measureText(c.ch).width + ls * c.size;
      if (c.underline && c.ch.trim()) { g.fillStyle = c.color ?? (typeof fill === 'string' ? fill : '#fff'); g.fillRect(x, p.cy + c.size * 0.34, adv, Math.max(1, c.size * 0.06)); }
      x += adv;
    }
  }

  let out = glyphs;
  if (l.glow || l.shadow) {
    out = env.createCanvas(W, H);
    const c = ctxOf(out);
    const far = W + 1000;
    const cast = (color: string, blur: number, ox: number, oy: number) => {
      c.save(); c.shadowColor = color; c.shadowBlur = blur * scale; c.shadowOffsetX = ox * scale + far; c.shadowOffsetY = oy * scale;
      c.drawImage(glyphs as unknown as CanvasImageSource, -far, 0); c.restore();
    };
    if (l.glow) for (let i = 0; i < l.glow.strength; i++) cast(l.glow.color, l.glow.blur, 0, 0);
    if (l.shadow) cast(l.shadow.color, l.shadow.blur, l.shadow.x, l.shadow.y);
    c.drawImage(glyphs as unknown as CanvasImageSource, 0, 0);
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return { canvas: out, pad };
}

function drawText(ctx: Ctx, l: TextLayer, env: RenderEnv, scale: number, results: RenderResult) {
  // Rich text: a different layout/draw path (several styles in one block), but not with curve/extrude.
  if (l.spans && l.spans.length && !l.curve && !l.extrude && !l.warp) {
    const { lay, lines } = spanLayout(ctx, l);
    results.text.set(l.id, lay);
    if (!lines.some((ln) => ln.text.trim())) return;
    const { canvas, pad } = renderSpanComposite(l, lines, lay, env, scale);
    ctx.drawImage(canvas as unknown as CanvasImageSource, -pad, -pad, l.width + pad * 2, l.height + pad * 2);
    return;
  }
  const lay = layoutText(ctx, l);
  results.text.set(l.id, lay);
  if (!transformText(l.text, l.textTransform).trim()) return;
  const { canvas, pad } = renderTextComposite(l, lay, env, scale);
  ctx.drawImage(canvas as unknown as CanvasImageSource, -pad, -pad, l.width + pad * 2, l.height + pad * 2);
}

// ---------------------------------------------------------------- document

const bgCache = new Map<string, AnyCanvas>();
/** The background photo with its look/adjustments baked in (cached). */
function adjustedBackground(img: CanvasImageSource, src: string, adj: Adjust, env: RenderEnv, w: number, h: number, scale: number): CanvasImageSource {
  const k = Math.min(scale, MAX_SIDE / Math.max(w, h));
  const key = JSON.stringify([src, adj, w, h, Math.round(k * 1000)]);
  let c = bgCache.get(key);
  if (!c) {
    c = env.createCanvas(Math.max(1, Math.ceil(w * k)), Math.max(1, Math.ceil(h * k)));
    const x = ctxOf(c);
    x.scale(k, k);
    drawImageFit(x, img, 'cover', w, h);
    applyAdjust(c, adj, k, env.createCanvas);
    if (bgCache.size > 8) bgCache.delete(bgCache.keys().next().value as string);
    bgCache.set(key, c);
  }
  return c as unknown as CanvasImageSource;
}

function drawBackground(ctx: Ctx, bg: Background, w: number, h: number, env: RenderEnv, missing: string[], scale = 1) {
  if (bg.type === 'image') {
    const raw = env.getImage(bg.src);
    const adj = raw ? resolveAdjust(bg.look, bg.adjust) : null;
    const img = raw && adj ? adjustedBackground(raw, bg.src, adj, env, w, h, scale) : raw;
    if (img) {
      if (bg.blur > 0) {
        // Oversize + clip so the blur doesn't leak transparent edges into the canvas border.
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
        ctx.filter = `blur(${bg.blur}px)`;
        const o = bg.blur * 2;
        ctx.translate(-o, -o);
        drawImageFit(ctx, img, 'cover', w + o * 2, h + o * 2);
        ctx.filter = 'none';
        ctx.restore();
      } else {
        drawImageFit(ctx, img, 'cover', w, h);
      }
    } else { missing.push(bg.src); ctx.fillStyle = '#222'; ctx.fillRect(0, 0, w, h); }
    if (bg.dim > 0) { ctx.fillStyle = `rgba(0,0,0,${bg.dim})`; ctx.fillRect(0, 0, w, h); }
    return;
  }
  ctx.fillStyle = makePaint(ctx, bg, { x: 0, y: 0, w, h });
  ctx.fillRect(0, 0, w, h);
}

/** A text layer cut to its first characters (typewriter), keeping the font size of the full text. */
function typed(ctx: Ctx, l: TextLayer, frac: number): TextLayer {
  if (frac >= 1) return l;
  const full = layoutText(ctx, l);
  const chars = Array.from(l.text);
  const n = Math.floor(chars.length * frac);
  return { ...l, text: chars.slice(0, n).join(''), spans: undefined, fit: 'none', fontSize: full.fontSize };
}

export function renderLayer(ctx: Ctx, layer: Layer, env: RenderEnv, scale: number, results: RenderResult) {
  const m: MotionState = results.time !== undefined && layer.animation
    ? evalMotion(layer.animation, results.time, results.canvasMin ?? 1080) : STILL;
  if (m.opacity <= 0.001 || (m.reveal && m.reveal.amount <= 0.001) || m.scale <= 0.001) return;
  ctx.save();
  ctx.globalAlpha = layer.opacity * m.opacity;
  ctx.globalCompositeOperation = (layer.blendMode === 'normal' ? 'source-over' : layer.blendMode) as GlobalCompositeOperation;
  ctx.translate(layer.x + layer.width / 2 + m.dx, layer.y + layer.height / 2 + m.dy);
  if (layer.rotation || m.rotate) ctx.rotate(rad(layer.rotation + m.rotate));
  if (m.scale !== 1) ctx.scale(m.scale, m.scale);
  ctx.translate(-layer.width / 2, -layer.height / 2);
  if (m.blur > 0.2) ctx.filter = `blur(${m.blur * scale}px)`;
  if (m.reveal) {
    ctx.beginPath();
    if (m.reveal.dir === 'right') ctx.rect(-layer.width, -layer.height, layer.width * (1 + m.reveal.amount), layer.height * 3);
    else ctx.rect(-layer.width, layer.height * (1 - m.reveal.amount), layer.width * 3, layer.height * 2);
    ctx.clip();
  }
  if (m.chars < 1 && layer.type === 'text') { drawText(ctx, typed(ctx, layer, m.chars), env, scale, results); ctx.restore(); return; }
  if (layer.type === 'shape') drawShape(ctx, layer, scale, env);
  else if (layer.type === 'image') drawImageLayer(ctx, layer, env, scale, results.missingImages);
  else if (layer.type === 'group') drawGroup(ctx, layer, env, scale, results);
  else if (layer.type === 'icon') drawIcon(ctx, layer, env, scale, results.missingImages);
  else drawText(ctx, layer, env, scale, results);
  ctx.restore();
}

/** The SVG is drawn into its box ("contain", centered); browsers and Skia rasterize it at the drawn size. */
function drawIcon(ctx: Ctx, l: IconLayer, env: RenderEnv, scale: number, missing: string[]) {
  const src = iconSrc(l);
  const img = env.getImage(src);
  if (!img) { missing.push(src); drawPlaceholder(ctx, l.width, l.height); return; }
  stackShadows(ctx, l.shadows, scale, () => drawImageFit(ctx, img, 'contain', l.width, l.height));
  ctx.save();
  applyShadow(ctx, l.shadow, scale);
  drawImageFit(ctx, img, 'contain', l.width, l.height);
  ctx.restore();
}

function drawGroup(ctx: Ctx, g: GroupLayer, env: RenderEnv, scale: number, results: RenderResult) {
  const kids = laidOutChildren(g);
  const mask = kids[0];
  if (g.clip && kids.length >= 2 && mask.type === 'shape' && mask.shape !== 'line') {
    drawClippedGroup(ctx, g, mask, kids, env, scale, results);
    return;
  }
  for (const child of kids) {
    if (child.visible) renderLayer(ctx, child, env, scale, results);
  }
}

/**
 * clip: the first child is drawn (fill + shadow), its silhouette clips the other children, then its stroke is
 * drawn on top so the frame stays crisp. Without fill and stroke it is an invisible mask.
 */
function drawClippedGroup(ctx: Ctx, g: GroupLayer, mask: ShapeLayer, kids: GroupLayer['children'], env: RenderEnv, scale: number, results: RenderResult) {
  if (mask.visible && mask.fill) renderLayer(ctx, { ...mask, stroke: null }, env, scale, results);
  ctx.save();
  // The path is built in the mask's own frame; the clip region is fixed when clip() runs, so the transform
  // can be undone first and the other children are drawn in the group frame.
  ctx.save();
  ctx.translate(mask.x + mask.width / 2, mask.y + mask.height / 2);
  if (mask.rotation) ctx.rotate(rad(mask.rotation));
  ctx.translate(-mask.width / 2, -mask.height / 2);
  shapePath(ctx, mask);
  ctx.restore();
  ctx.clip(mask.shape === 'path' ? mask.fillRule : 'nonzero');
  for (const child of kids.slice(1)) {
    if (child.visible) renderLayer(ctx, child, env, scale, results);
  }
  ctx.restore();
  if (mask.visible && mask.stroke && mask.stroke.width > 0) {
    renderLayer(ctx, { ...mask, fill: null, shadow: null }, env, scale, results);
  }
}

/** Top-level layers plus group children placed where they really are on the canvas. */
export function flattenLayers(layers: Layer[]): Exclude<Layer, GroupLayer>[] {
  const out: Exclude<Layer, GroupLayer>[] = [];
  for (const l of layers) {
    if (l.type !== 'group') { out.push(l); continue; }
    if (!l.visible) continue;
    for (const c of laidOutChildren(l)) out.push({ ...c, ...childToCanvas(l, c) });
  }
  return out;
}

export function renderDocument(ctx: Ctx, doc: Document, env: RenderEnv, opts: RenderOptions = {}): RenderResult {
  const scale = opts.scale ?? 1;
  const results: RenderResult = { text: new Map(), missingImages: [], time: opts.time, canvasMin: Math.min(doc.canvas.width / (doc.slides ?? 1), doc.canvas.height) };
  ctx.save();
  ctx.scale(scale, scale);
  if (opts.viewport) {
    ctx.clearRect(0, 0, opts.viewport.width, opts.viewport.height);
    ctx.translate(-opts.viewport.x, -opts.viewport.y);
  }
  ctx.clearRect(0, 0, doc.canvas.width, doc.canvas.height);
  if (opts.drawBackground !== false) drawBackground(ctx, doc.canvas.background, doc.canvas.width, doc.canvas.height, env, results.missingImages, scale);
  for (const layer of doc.layers) {
    if (!layer.visible || opts.skip?.has(layer.id)) continue;
    paintLayer(ctx, layer, env, scale, results, doc.canvas.width, doc.canvas.height);
  }
  ctx.restore();
  return results;
}

/** Renders a top-level layer, applying its backdrop blur (frosted glass) and whole-layer blur. */
function paintLayer(ctx: Ctx, layer: Layer, env: RenderEnv, scale: number, results: RenderResult, W: number, H: number) {
  if (layer.backdropBlur && layer.backdropBlur > 0) drawBackdropBlur(ctx, layer, env, scale);
  const blur = layer.blur ?? 0;
  if (blur <= 0) { renderLayer(ctx, layer, env, scale, results); return; }
  // Render the layer alone on a full-size buffer, then composite it back blurred (device space, so the radius is exact).
  const off = env.createCanvas(Math.max(1, Math.ceil(W * scale)), Math.max(1, Math.ceil(H * scale)));
  const octx = ctxOf(off);
  octx.scale(scale, scale);
  renderLayer(octx, layer, env, scale, results);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = `blur(${blur * scale}px)`;
  ctx.drawImage(off as unknown as CanvasImageSource, 0, 0);
  ctx.filter = 'none';
  ctx.restore();
}

/** Clips to a layer's silhouette in its own (already translated/rotated) frame. */
function clipLayerRegion(ctx: Ctx, l: Layer) {
  if (l.type === 'shape') { shapePath(ctx, l); ctx.clip(l.shape === 'path' ? l.fillRule : 'nonzero'); return; }
  if (l.type === 'image') { if (l.mask !== 'none') maskPath(ctx, l.mask, l.width, l.height); else roundRectPath(ctx, 0, 0, l.width, l.height, l.radius); ctx.clip(); return; }
  ctx.beginPath(); ctx.rect(0, 0, l.width, l.height); ctx.clip();
}

/** Frosted glass: blur what has been drawn so far, shown only inside the layer's shape. */
function drawBackdropBlur(ctx: Ctx, layer: Layer, env: RenderEnv, scale: number) {
  const cnv = ctx.canvas as unknown as AnyCanvas;
  const snap = env.createCanvas(cnv.width, cnv.height);
  ctxOf(snap).drawImage(cnv as unknown as CanvasImageSource, 0, 0);
  ctx.save();
  ctx.translate(layer.x + layer.width / 2, layer.y + layer.height / 2);
  if (layer.rotation) ctx.rotate(rad(layer.rotation));
  ctx.translate(-layer.width / 2, -layer.height / 2);
  clipLayerRegion(ctx, layer);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = `blur(${(layer.backdropBlur ?? 0) * scale}px)`;
  ctx.drawImage(snap as unknown as CanvasImageSource, 0, 0);
  ctx.filter = 'none';
  ctx.restore();
}

/** Every image src the document needs, so environments can preload them. */
export function imageSources(doc: Document): string[] {
  const out = new Set<string>();
  if (doc.canvas.background.type === 'image') out.add(doc.canvas.background.src);
  for (const l of flattenLayers(doc.layers)) {
    if (l.type === 'image') { out.add(l.src); if (l.paintMask) out.add(l.paintMask); }
    if (l.type === 'text' && l.textureFill) out.add(l.textureFill.src);
    if (l.type === 'icon') out.add(iconSrc(l));
  }
  return [...out];
}

/** Every font face (family + weight) the document needs. */
export function fontFaces(doc: Document): { family: string; weight: number }[] {
  const seen = new Map<string, { family: string; weight: number }>();
  for (const l of flattenLayers(doc.layers)) {
    if (l.type === 'text') seen.set(`${l.fontFamily}|${l.fontWeight}`, { family: l.fontFamily, weight: l.fontWeight });
  }
  return [...seen.values()];
}
