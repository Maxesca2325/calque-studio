import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import type { Document } from '../core/schema';
import { renderDocument, imageSources, type RenderEnv, type RenderResult } from '../core/render';
import { lintDocument, type Issue } from '../core/lint';
import { getNiche } from '../core/niches';
import { getCanvasPreset, genericPreset, type Rect } from '../core/presets';
import { textContentRect, flattenLayers } from '../core/render';
import { layerBounds } from '../core/geometry';
import { registerFonts, KNOWN_FONTS } from './fonts';
import type { Assets } from './assets';
import type { Ctx } from '../core/text';
import type { RGBA } from '../core/color';

registerFonts();

// One runtime per process, so the renderer reads images from the runtime's asset store.
let assets: Assets | null = null;
export function useAssets(a: Assets) { assets = a; }
const preloadImages = async (srcs: string[]) => { await assets?.preload(srcs); };

const env: RenderEnv = {
  createCanvas: (w, h) => createCanvas(w, h) as never,
  getImage: (src) => assets?.get(src) as unknown as CanvasImageSource | undefined,
};

export type ImageFormat = 'png' | 'jpeg' | 'webp';

export async function renderToBuffer(doc: Document, scale: number, format: ImageFormat = 'png', quality = 92) {
  await preloadImages(imageSources(doc));
  const canvas = createCanvas(Math.max(1, Math.round(doc.canvas.width * scale)), Math.max(1, Math.round(doc.canvas.height * scale)));
  const ctx = canvas.getContext('2d') as unknown as Ctx;
  const result = renderDocument(ctx, doc, env, { scale });
  const buffer = format === 'png' ? await canvas.encode('png') : await canvas.encode(format, quality);
  return { buffer, result, canvas };
}

/** Pixels of the design behind a layer: everything stacked below it, at low resolution. */
function makeSampler(doc: Document) {
  const k = Math.min(1, 360 / Math.max(doc.canvas.width, doc.canvas.height));
  return (id: string, rect: Rect): RGBA[] => {
    const flat = flattenLayers(doc.layers);
    const idx = flat.findIndex((l) => l.id === id);
    const below: Document = { ...doc, layers: flat.slice(0, Math.max(0, idx)) };
    const c = createCanvas(Math.ceil(doc.canvas.width * k), Math.ceil(doc.canvas.height * k));
    const ctx = c.getContext('2d') as unknown as Ctx;
    renderDocument(ctx, below, env, { scale: k });
    const x0 = Math.max(0, Math.floor(rect.x * k));
    const y0 = Math.max(0, Math.floor(rect.y * k));
    const x1 = Math.min(c.width, Math.ceil((rect.x + rect.width) * k));
    const y1 = Math.min(c.height, Math.ceil((rect.y + rect.height) * k));
    if (x1 <= x0 || y1 <= y0) return [];
    const data = (ctx as unknown as SKRSContext2D).getImageData(x0, y0, x1 - x0, y1 - y0).data;
    const out: RGBA[] = [];
    const w = x1 - x0;
    const h = y1 - y0;
    const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 160)));
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const i = (y * w + x) * 4;
        const a = data[i + 3] / 255;
        // Transparent export areas are judged against white.
        out.push({ r: data[i] * a + 255 * (1 - a), g: data[i + 1] * a + 255 * (1 - a), b: data[i + 2] * a + 255 * (1 - a), a: 1 });
      }
    }
    return out;
  };
}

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
      renderDocument(ctx as unknown as Ctx, { ...doc, layers }, env, { scale: k });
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
      renderDocument(ctx as unknown as Ctx, { ...doc, layers }, env, { scale: k });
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

/** Pixels of the whole design (all layers) inside a rect, from one low-resolution render reused for every call. */
function makeFullSampler(doc: Document) {
  const k = Math.min(1, 360 / Math.max(doc.canvas.width, doc.canvas.height));
  let data: Uint8ClampedArray | null = null;
  let cw = 0, chh = 0;
  return (rect: Rect): RGBA[] => {
    if (!data) {
      const c = createCanvas(Math.ceil(doc.canvas.width * k), Math.ceil(doc.canvas.height * k));
      const ctx = c.getContext('2d');
      renderDocument(ctx as unknown as Ctx, doc, env, { scale: k });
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

const imageSize = (src: string) => {
  const img = assets?.get(src) as unknown as { width?: number; height?: number } | undefined;
  return img && img.width && img.height ? { width: img.width, height: img.height } : null;
};

export function lint(doc: Document, result: RenderResult, nicheId?: string): Issue[] {
  const issues = lintDocument(doc, {
    layouts: result.text, sampleBehind: makeSampler(doc), knownFonts: KNOWN_FONTS, drawnPixels: makeDrawnCounter(doc), inkBox: makeInkBox(doc),
    sampleAll: makeFullSampler(doc), imageSize, niche: getNiche(nicheId),
  });
  for (const src of new Set(result.missingImages)) {
    issues.push({ severity: 'error', code: 'missing_image', message: `Image introuvable : ${src}. Utilise import_image.` });
  }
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
export async function analyze(doc: Document, nicheId?: string) {
  await preloadImages(imageSources(doc));
  const k = Math.min(1, 480 / Math.max(doc.canvas.width, doc.canvas.height));
  const c = createCanvas(Math.ceil(doc.canvas.width * k), Math.ceil(doc.canvas.height * k));
  const result = renderDocument(c.getContext('2d') as unknown as Ctx, doc, env, { scale: k });
  return { issues: lint(doc, result, nicheId), metrics: layerMetrics(doc, result) };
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
