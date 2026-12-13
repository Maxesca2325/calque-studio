import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import type { Document } from '../core/schema';
import { renderDocument, imageSources, type RenderEnv, type RenderResult } from '../core/render';
import { lintDocument, type Issue, type CutEdges } from '../core/lint';
import { resolveNiche } from '../core/niches';
import { getCanvasPreset, genericPreset, type Rect } from '../core/presets';
import { textContentRect, flattenLayers } from '../core/render';
import { layerBounds } from '../core/geometry';
import { registerFonts, KNOWN_FONTS } from './fonts';
import { carouselIssues } from '../core/carousel';
import type { Assets } from './assets';
import type { Ctx } from '../core/text';
import type { RGBA } from '../core/color';

registerFonts();

// One runtime per process, so the renderer reads images from the runtime's asset store.
let assets: Assets | null = null;
export function useAssets(a: Assets) { assets = a; }
const preloadImages = async (srcs: string[]) => { await assets?.preload(srcs); };

export const serverEnv: RenderEnv = {
  createCanvas: (w, h) => createCanvas(w, h) as never,
  getImage: (src) => assets?.get(src) as unknown as CanvasImageSource | undefined,
};

export type ImageFormat = 'png' | 'jpeg' | 'webp';

/** Catalogue fonts plus the fonts uploaded to this design (import_font). */
function fontsOf(doc: Document) {
  if (!doc.fonts?.length) return KNOWN_FONTS;
  const m = new Map(KNOWN_FONTS);
  for (const f of doc.fonts) m.set(f.family, [...new Set([...(m.get(f.family) ?? []), f.weight])]);
  return m;
}

const registeredFonts = new Set<string>();
/** Registers the design's uploaded fonts with the native canvas (once per process). */
export async function ensureDocFonts(doc: Document) {
  for (const f of doc.fonts ?? []) {
    if (registeredFonts.has(f.src)) continue;
    const buf = await assets?.getBuffer(f.src);
    if (!buf) continue;
    try { GlobalFonts.register(buf, f.family); registeredFonts.add(f.src); } catch { /* reported as unknown_font */ }
  }
}

export interface RenderExtra {
  /** Animation time in seconds (video frame). */
  time?: number;
  /** Carousel slide index (0-based): renders only that slide. */
  slide?: number;
}

export async function renderToBuffer(doc: Document, scale: number, format: ImageFormat = 'png', quality = 92, extra: RenderExtra = {}) {
  await preloadImages(imageSources(doc));
  await ensureDocFonts(doc);
  const slides = doc.slides ?? 1;
  const slideW = doc.canvas.width / slides;
  const viewport = extra.slide !== undefined ? { x: Math.min(slides - 1, Math.max(0, extra.slide)) * slideW, y: 0, width: slideW, height: doc.canvas.height } : undefined;
  const vw = viewport ? viewport.width : doc.canvas.width;
  const canvas = createCanvas(Math.max(1, Math.round(vw * scale)), Math.max(1, Math.round(doc.canvas.height * scale)));
  const ctx = canvas.getContext('2d') as unknown as Ctx;
  const result = renderDocument(ctx, doc, serverEnv, { scale, time: extra.time, viewport });
  const buffer = format === 'png' ? await canvas.encode('png') : await canvas.encode(format, quality);
  return { buffer, result, canvas };
}

/**
 * Pixels of the design behind a text layer: everything stacked below it, sampled only under the text's own glyphs
 * (rendered alone on a transparent canvas). A rotated word on a round badge, or a short word in a wide box, is
 * then judged against what is really behind its letters, not against the corners of its box. Falls back to the
 * whole rect when the glyph mask is empty (e.g. a layer that is not text).
 */
function makeSampler(doc: Document) {
  const flat = flattenLayers(doc.layers);
  const W = doc.canvas.width, H = doc.canvas.height;
  const base = Math.min(1, 360 / Math.max(W, H));
  return (id: string, rect: Rect): RGBA[] => {
    const idx = flat.findIndex((l) => l.id === id);
    const layer = idx >= 0 ? flat[idx] : undefined;
    // Small text needs enough pixels for its glyph mask: at least ~16 px tall at the sampling scale.
    const fs = layer?.type === 'text' ? layer.fontSize : 0;
    const k = fs ? Math.min(0.6, Math.max(base, 16 / fs)) : base;
    const cw = Math.ceil(W * k), chh = Math.ceil(H * k);
    const shot = (d: Document) => {
      const c = createCanvas(cw, chh);
      const ctx = c.getContext('2d') as unknown as Ctx;
      renderDocument(ctx, d, serverEnv, { scale: k });
      return c;
    };
    const below = shot({ ...doc, layers: flat.slice(0, Math.max(0, idx)) });
    const region = layer ? union(rect, layerBounds(layer)) : rect;
    const x0 = Math.max(0, Math.floor(region.x * k)), y0 = Math.max(0, Math.floor(region.y * k));
    const x1 = Math.min(cw, Math.ceil((region.x + region.width) * k)), y1 = Math.min(chh, Math.ceil((region.y + region.height) * k));
    if (x1 <= x0 || y1 <= y0) return [];
    const w = x1 - x0, h = y1 - y0;
    const data = below.getContext('2d').getImageData(x0, y0, w, h).data;
    const px = (i: number): RGBA => {
      const a = data[i + 3] / 255;
      // Transparent export areas are judged against white.
      return { r: data[i] * a + 255 * (1 - a), g: data[i + 1] * a + 255 * (1 - a), b: data[i + 2] * a + 255 * (1 - a), a: 1 };
    };

    if (layer?.type === 'text') {
      const alone = shot({
        ...doc, canvas: { ...doc.canvas, background: { type: 'solid', color: 'rgba(0,0,0,0)' } },
        layers: [{ ...layer, opacity: 1, shadow: null, glow: null, blendMode: 'normal' }],
      });
      const mask = alone.getContext('2d').getImageData(x0, y0, w, h).data;
      const idxs: number[] = [];
      for (let i = 0; i < mask.length; i += 4) if (mask[i + 3] > 96) idxs.push(i);
      if (idxs.length >= 6) {
        const step = Math.max(1, Math.floor(idxs.length / 400));
        const out: RGBA[] = [];
        for (let j = 0; j < idxs.length; j += step) out.push(px(idxs[j]));
        return out;
      }
    }

    // Fallback: the whole content rect.
    const rx0 = Math.max(x0, Math.floor(rect.x * k)) - x0, ry0 = Math.max(y0, Math.floor(rect.y * k)) - y0;
    const rx1 = Math.min(x1, Math.ceil((rect.x + rect.width) * k)) - x0, ry1 = Math.min(y1, Math.ceil((rect.y + rect.height) * k)) - y0;
    if (rx1 <= rx0 || ry1 <= ry0) return [];
    const step = Math.max(1, Math.floor(Math.sqrt(((rx1 - rx0) * (ry1 - ry0)) / 160)));
    const out: RGBA[] = [];
    for (let y = ry0; y < ry1; y += step) for (let x = rx0; x < rx1; x += step) out.push(px((y * w + x) * 4));
    return out;
  };
}

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/**
 * Pixels a layer changes over everything stacked below it. Rendered at a resolution where the layer is at least
 * ~24 px, so small icons are not missed; only the layer's box is compared.
 */
function makeDrawnCounter(doc: Document) {
  const flat = flattenLayers(doc.layers);
  const W = doc.canvas.width;
  const H = doc.canvas.height;
  let budget = 60;
  return (id: string): number => {
    const idx = flat.findIndex((l) => l.id === id);
    if (idx < 0 || budget-- <= 0) return -1;
    const b = layerBounds(flat[idx]);
    const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(W, b.x + b.width), y1 = Math.min(H, b.y + b.height);
    if (x1 <= x0 || y1 <= y0) return 0;
    const k = Math.min(1, Math.max(360 / Math.max(W, H), 24 / Math.max(1, Math.min(x1 - x0, y1 - y0))));
    const shot = (layers: typeof flat) => {
      const c = createCanvas(Math.ceil(W * k), Math.ceil(H * k));
      const ctx = c.getContext('2d');
      renderDocument(ctx as unknown as Ctx, { ...doc, layers }, serverEnv, { scale: k });
      return ctx.getImageData(Math.floor(x0 * k), Math.floor(y0 * k), Math.max(1, Math.ceil((x1 - x0) * k)), Math.max(1, Math.ceil((y1 - y0) * k))).data;
    };
    const before = shot(flat.slice(0, idx));
    const after = shot(flat.slice(0, idx + 1));
    let n = 0;
    for (let i = 0; i < after.length; i += 4) {
      if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) + Math.abs(after[i + 3] - before[i + 3]) > 12) n++;
    }
    return n;
  };
}

/** Tight bounding box (canvas coords) of the opaque pixels a layer paints over everything below it, or null. */
function makeInkBox(doc: Document) {
  const flat = flattenLayers(doc.layers);
  const W = doc.canvas.width;
  const H = doc.canvas.height;
  let budget = 40;
  return (id: string): Rect | null => {
    const idx = flat.findIndex((l) => l.id === id);
    if (idx < 0 || budget-- <= 0) return null;
    const b = layerBounds(flat[idx]);
    const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y)), x1 = Math.min(W, Math.ceil(b.x + b.width)), y1 = Math.min(H, Math.ceil(b.y + b.height));
    if (x1 <= x0 || y1 <= y0) return null;
    const k = Math.min(1, Math.max(360 / Math.max(W, H), 24 / Math.max(1, Math.min(x1 - x0, y1 - y0))));
    const rw = Math.max(1, Math.ceil((x1 - x0) * k)), rh = Math.max(1, Math.ceil((y1 - y0) * k));
    const shot = (layers: typeof flat) => {
      const c = createCanvas(Math.ceil(W * k), Math.ceil(H * k));
      const ctx = c.getContext('2d');
      renderDocument(ctx as unknown as Ctx, { ...doc, layers }, serverEnv, { scale: k });
      return ctx.getImageData(Math.floor(x0 * k), Math.floor(y0 * k), rw, rh).data;
    };
    const before = shot(flat.slice(0, idx));
    const after = shot(flat.slice(0, idx + 1));
    let minX = rw, minY = rh, maxX = -1, maxY = -1;
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const i = (y * rw + x) * 4;
      if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) + Math.abs(after[i + 3] - before[i + 3]) > 12) {
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    return { x: x0 + minX / k, y: y0 + minY / k, width: (maxX - minX + 1) / k, height: (maxY - minY + 1) / k };
  };
}

/**
 * How straight each side of a layer's silhouette is: the layer is rendered alone (no shadow, no background) and, on
 * each side of its opaque box, we measure the share of that side that is opaque in its outermost rows. A cut-out
 * person ends in a curve on top (head) but in a straight cut at the bottom when the photo framed the body: that
 * straight side reads as a hard edge if it stops inside the canvas.
 */
function makeCutEdges(doc: Document) {
  const flat = flattenLayers(doc.layers);
  const W = doc.canvas.width;
  const H = doc.canvas.height;
  let budget = 12;
  return (id: string): CutEdges | null => {
    const layer = flat.find((l) => l.id === id);
    if (!layer || budget-- <= 0) return null;
    const b = layerBounds(layer);
    const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y));
    const x1 = Math.min(W, Math.ceil(b.x + b.width)), y1 = Math.min(H, Math.ceil(b.y + b.height));
    if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    const k = Math.min(1, 480 / Math.max(x1 - x0, y1 - y0));
    const c = createCanvas(Math.ceil(W * k), Math.ceil(H * k));
    const ctx = c.getContext('2d');
    const alone = { ...layer, shadow: null } as typeof layer;
    renderDocument(ctx as unknown as Ctx, { ...doc, layers: [alone] }, serverEnv, { scale: k, drawBackground: false });
    const rx = Math.floor(x0 * k), ry = Math.floor(y0 * k);
    const rw = Math.max(1, Math.min(c.width - rx, Math.ceil((x1 - x0) * k))), rh = Math.max(1, Math.min(c.height - ry, Math.ceil((y1 - y0) * k)));
    const data = ctx.getImageData(rx, ry, rw, rh).data;
    const op = (x: number, y: number) => data[(y * rw + x) * 4 + 3] >= 140;
    let minX = rw, minY = rh, maxX = -1, maxY = -1;
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) if (op(x, y)) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    if (maxX < 0) return null;
    const iw = maxX - minX + 1, ih = maxY - minY + 1;
    const row = (y: number) => { let n = 0; for (let x = minX; x <= maxX; x++) if (op(x, y)) n++; return n / iw; };
    const col = (x: number) => { let n = 0; for (let y = minY; y <= maxY; y++) if (op(x, y)) n++; return n / ih; };
    const depth = Math.max(1, Math.round(Math.min(iw, ih) * 0.01));
    const side = (f: (i: number) => number, from: number, dir: 1 | -1) => {
      let best = 0;
      for (let i = 0; i <= depth; i++) best = Math.max(best, f(from + dir * i));
      return best;
    };
    return {
      ink: { x: (rx + minX) / k, y: (ry + minY) / k, width: iw / k, height: ih / k },
      top: side(row, minY, 1), bottom: side(row, maxY, -1), left: side(col, minX, 1), right: side(col, maxX, -1),
    };
  };
}

/**
 * For an image asset: on each side, the share of the outermost rows/columns that is fully opaque. A matted subject
 * keeps soft, partly transparent edges where its own outline is, but stays fully opaque where the photo frame
 * sliced it: those sides are cuts. Cached per asset.
 */
const sourceEdgeCache = new Map<string, { top: number; bottom: number; left: number; right: number } | null>();
function sourceEdges(src: string) {
  if (sourceEdgeCache.has(src)) return sourceEdgeCache.get(src)!;
  const img = assets?.get(src) as unknown as { width?: number; height?: number } | undefined;
  if (!img?.width || !img.height) return null;
  const k = Math.min(1, 1200 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.drawImage(img as never, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const full = (x: number, y: number) => d[(y * w + x) * 4 + 3] >= 250;
  const row = (y: number) => { let n = 0; for (let x = 0; x < w; x++) if (full(x, y)) n++; return n / w; };
  const col = (x: number) => { let n = 0; for (let y = 0; y < h; y++) if (full(x, y)) n++; return n / h; };
  const r = {
    top: Math.max(row(0), row(Math.min(1, h - 1))), bottom: Math.max(row(h - 1), row(Math.max(0, h - 2))),
    left: Math.max(col(0), col(Math.min(1, w - 1))), right: Math.max(col(w - 1), col(Math.max(0, w - 2))),
  };
  sourceEdgeCache.set(src, r);
  return r;
}

/** Pixels of the whole design (all layers) inside a rect, from one low-resolution render reused for every call. */
function makeFullSampler(doc: Document) {
  const k = Math.min(1, 360 / Math.max(doc.canvas.width, doc.canvas.height));
  let data: Uint8ClampedArray | null = null;
  let cw = 0, chh = 0;
  return (rect: Rect): RGBA[] => {
    if (!data) {
      const c = createCanvas(Math.ceil(doc.canvas.width * k), Math.ceil(doc.canvas.height * k));
      const ctx = c.getContext('2d');
      renderDocument(ctx as unknown as Ctx, doc, serverEnv, { scale: k });
      cw = c.width; chh = c.height;
      data = ctx.getImageData(0, 0, cw, chh).data as unknown as Uint8ClampedArray;
    }
    const x0 = Math.max(0, Math.floor(rect.x * k)), y0 = Math.max(0, Math.floor(rect.y * k));
    const x1 = Math.min(cw, Math.max(x0 + 1, Math.ceil((rect.x + rect.width) * k)));
    const y1 = Math.min(chh, Math.max(y0 + 1, Math.ceil((rect.y + rect.height) * k)));
    if (x1 <= x0 || y1 <= y0) return [];
    const w = x1 - x0, h = y1 - y0;
    const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 2000)));
    const out: RGBA[] = [];
    for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
      const i = (y * cw + x) * 4;
      out.push({ r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] / 255 });
    }
    return out;
  };
}

export const imageSize = (src: string) => {
  const img = assets?.get(src) as unknown as { width?: number; height?: number } | undefined;
  return img && img.width && img.height ? { width: img.width, height: img.height } : null;
};

/** Laplacian energy of the sharpest tiles (90th percentile) of a grey image. */
function tileSharpness(data: Uint8ClampedArray, w: number, h: number) {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3] / 255;
    g[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) * a + 255 * (1 - a);
  }
  const T = 32;
  const tiles: number[] = [];
  for (let ty = 1; ty + T < h - 1; ty += T) for (let tx = 1; tx + T < w - 1; tx += T) {
    let s = 0, s2 = 0;
    for (let y = ty; y < ty + T; y++) for (let x = tx; x < tx + T; x++) {
      const i = y * w + x;
      const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      s += lap; s2 += lap * lap;
    }
    const n = T * T;
    tiles.push(s2 / n - (s / n) ** 2);
  }
  if (tiles.length < 4) return null;
  tiles.sort((a, b) => a - b);
  return tiles[Math.floor(tiles.length * 0.9)];
}

const softCache = new Map<string, number | null>();
/**
 * How much finer a photo's detail is than the same photo halved and enlarged back. A sharp photo loses most of
 * its fine detail in that round trip (ratio 3 to 30); a photo that was already enlarged or blurred loses little
 * (ratio under about 2.2). Scale-free, so smooth studio shots are not mistaken for blurry ones.
 */
export function imageSoftness(src: string, crop: { x?: number; y?: number; width: number; height: number } | null): number | null {
  const key = `${src}|${crop ? [crop.x, crop.y, crop.width, crop.height].join(',') : ''}`;
  if (softCache.has(key)) return softCache.get(key)!;
  const img = assets?.get(src) as unknown as { width: number; height: number } | undefined;
  let out: number | null = null;
  if (img && img.width && img.height) {
    const sx = (crop?.x ?? 0) * img.width, sy = (crop?.y ?? 0) * img.height;
    const sw = (crop?.width ?? 1) * img.width, sh = (crop?.height ?? 1) * img.height;
    const k = Math.min(1, 800 / Math.max(sw, sh));
    const w = Math.round(sw * k), h = Math.round(sh * k);
    if (w >= 96 && h >= 96) {
      const base = createCanvas(w, h);
      base.getContext('2d').drawImage(img as never, sx, sy, sw, sh, 0, 0, w, h);
      const half = createCanvas(Math.round(w / 2), Math.round(h / 2));
      half.getContext('2d').drawImage(base, 0, 0, half.width, half.height);
      const back = createCanvas(w, h);
      back.getContext('2d').drawImage(half, 0, 0, w, h);
      const a = tileSharpness(base.getContext('2d').getImageData(0, 0, w, h).data, w, h);
      const b = tileSharpness(back.getContext('2d').getImageData(0, 0, w, h).data, w, h);
      // Flat images (a plain colour, a gradient) have no detail to judge.
      if (a !== null && b !== null && a > 20) out = a / Math.max(1e-6, b);
    }
  }
  if (softCache.size > 200) softCache.clear();
  softCache.set(key, out);
  return out;
}

export function lint(doc: Document, result: RenderResult, nicheId?: string, styleId?: string): Issue[] {
  const niche = resolveNiche(nicheId ?? doc.art?.niche, styleId ?? (nicheId && nicheId !== doc.art?.niche ? undefined : doc.art?.style));
  const issues = lintDocument(doc, {
    layouts: result.text, sampleBehind: makeSampler(doc), knownFonts: fontsOf(doc), drawnPixels: makeDrawnCounter(doc), inkBox: makeInkBox(doc), cutEdges: makeCutEdges(doc), sourceEdges,
    sampleAll: makeFullSampler(doc), imageSize, imageSoftness, niche,
  });
  for (const src of new Set(result.missingImages)) {
    issues.push({ severity: 'error', code: 'missing_image', message: `Image introuvable : ${src}. Utilise import_image.` });
  }
  issues.push(...carouselIssues(doc, result));
  return issues;
}

export function layerMetrics(doc: Document, result: RenderResult) {
  return doc.layers.map((l) => {
    const lay = l.type === 'text' ? result.text.get(l.id) : undefined;
    const box = layerBounds(l);
    return {
      id: l.id,
      type: l.type,
      visible: l.visible,
      box: { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) },
      ...(l.type === 'group' ? { children: l.children.map((c) => ({ id: c.id, type: c.type, x: c.x, y: c.y, width: c.width, height: c.height })) } : {}),
      ...(lay && l.type === 'text' ? {
        text: l.text,
        fontSizeUsed: lay.fontSize,
        lines: lay.lines.map((x) => x.text),
        inkBox: (() => {
          const r = textContentRect(l, lay);
          return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
        })(),
      } : {}),
    };
  });
}

/** Analysis-only render at small size: layouts for lint without encoding an image. */
export async function analyze(doc: Document, nicheId?: string, styleId?: string) {
  await preloadImages(imageSources(doc));
  const k = Math.min(1, 480 / Math.max(doc.canvas.width, doc.canvas.height));
  const c = createCanvas(Math.ceil(doc.canvas.width * k), Math.ceil(doc.canvas.height * k));
  const result = renderDocument(c.getContext('2d') as unknown as Ctx, doc, serverEnv, { scale: k });
  return { issues: lint(doc, result, nicheId, styleId), metrics: layerMetrics(doc, result) };
}

/** Draws margins, platform UI zones and layer ids on top of a preview. */
export function drawGuides(ctx: SKRSContext2D, doc: Document, scale: number) {
  const p = getCanvasPreset(doc.preset) ?? genericPreset(doc.canvas.width, doc.canvas.height);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineWidth = 2 / scale;
  ctx.setLineDash([10 / scale, 8 / scale]);
  ctx.strokeStyle = 'rgba(0,220,255,0.9)';
  ctx.strokeRect(p.margin, p.margin, doc.canvas.width - 2 * p.margin, doc.canvas.height - 2 * p.margin);
  ctx.setLineDash([]);
  for (const z of p.unsafe) {
    ctx.fillStyle = 'rgba(255,0,60,0.28)';
    ctx.fillRect(z.x, z.y, z.width, z.height);
  }
  const slides = doc.slides ?? 1;
  const sw = doc.canvas.width / slides;
  if (doc.grid) {
    const g = doc.grid;
    const colW = (sw - 2 * g.margin - (g.columns - 1) * g.gutter) / g.columns;
    ctx.fillStyle = 'rgba(80,140,255,0.10)';
    for (let s = 0; s < slides; s++) for (let c = 0; c < g.columns; c++) ctx.fillRect(s * sw + g.margin + c * (colW + g.gutter), 0, colW, doc.canvas.height);
  }
  if (slides > 1) {
    ctx.strokeStyle = 'rgba(255,200,0,0.95)';
    ctx.setLineDash([16 / scale, 10 / scale]);
    for (let s = 1; s < slides; s++) { ctx.beginPath(); ctx.moveTo(s * sw, 0); ctx.lineTo(s * sw, doc.canvas.height); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  ctx.font = `600 ${Math.max(12, 14 / scale)}px "Inter"`;
  ctx.textBaseline = 'top';
  for (const l of doc.layers) {
    if (!l.visible) continue;
    const b = layerBounds(l);
    ctx.strokeStyle = 'rgba(255,0,200,0.9)';
    ctx.strokeRect(b.x, b.y, b.width, b.height);
    const label = l.id;
    const w = ctx.measureText(label).width + 8 / scale;
    ctx.fillStyle = 'rgba(255,0,200,0.9)';
    ctx.fillRect(b.x, b.y, w, 20 / scale);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, b.x + 4 / scale, b.y + 3 / scale);
  }
  ctx.restore();
}
