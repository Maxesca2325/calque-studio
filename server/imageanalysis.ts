// The AI's "eyes": read a logo/photo's pixels to pick colours and find where the subject is, so the AI can
// choose a readable text colour and keep titles off faces/products. No ML model — plain pixel maths.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { contrastRatio, parseColor, type RGBA } from '../core/color';

const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

interface Px { r: number; g: number; b: number; a: number }

/** Downscales to at most `max` on the long side and returns RGBA pixels (straight alpha). */
async function pixels(input: Buffer, max: number): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const img = await loadImage(input);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k));
  const h = Math.max(1, Math.round(img.height * k));
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h).data, w, h };
}

export interface Palette {
  colors: string[];
  /** Best of black/white for text over the dominant colour, and its contrast ratio. */
  textColor: string;
  textColorContrast: number;
  dominant: string;
  hasTransparency: boolean;
}

/** 4–5 dominant colours of an image/logo, plus a WCAG-safe text colour over the dominant one. */
export async function extractPalette(input: Buffer): Promise<Palette> {
  const { data } = await pixels(input, 96);
  // Bucket colours into a 6×6×6 cube, weighting by coverage; skip near-transparent and near-grey noise lightly.
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let transparent = 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    total++;
    if (a < 32) { transparent++; continue; }
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = (Math.floor(r / 43) << 8) | (Math.floor(g / 43) << 4) | Math.floor(b / 43);
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    buckets.set(key, e);
  }
  const ranked = [...buckets.values()]
    .map((e) => ({ n: e.n, r: e.r / e.n, g: e.g / e.n, b: e.b / e.n }))
    .sort((a, b) => b.n - a.n);
  // Greedily keep colours that are visibly different from the ones already picked (RGB distance ≥ 60).
  const picked: typeof ranked = [];
  for (const c of ranked) {
    if (picked.length >= 5) break;
    if (picked.every((p) => Math.hypot(p.r - c.r, p.g - c.g, p.b - c.b) >= 60)) picked.push(c);
  }
  if (!picked.length) picked.push({ n: 1, r: 255, g: 255, b: 255 });
  const colors = picked.map((c) => hex(c.r, c.g, c.b));
  const dominant = colors[0];
  const dom = parseColor(dominant);
  const white = contrastRatio({ r: 255, g: 255, b: 255, a: 1 }, dom);
  const black = contrastRatio({ r: 0, g: 0, b: 0, a: 1 }, dom);
  const textColor = white >= black ? '#ffffff' : '#000000';
  return { colors, textColor, textColorContrast: Math.round(Math.max(white, black) * 100) / 100, dominant, hasTransparency: transparent > 0.02 * total };
}

export interface Zone { x: number; y: number; width: number; height: number }
export interface ImageAnalysis {
  width: number;
  height: number;
  hasTransparency: boolean;
  /** Opaque subject box for a cut-out, else the busiest region. Fractions 0–1 of the image. */
  subject: Zone;
  /** Busiest region to keep clear of text (face/product). Fractions 0–1. */
  regionOfInterest: Zone;
  /** 0–1 per edge/centre band; higher = calmer, safer to place a title. */
  calmZones: { top: number; bottom: number; left: number; right: number; center: number };
  /** The single calmest band for a title. */
  calmest: keyof ImageAnalysis['calmZones'];
  /** Readable text colour over the region of interest. */
  recommendedTextColor: string;
}

/** Region of interest, free/calm zones and (for cut-outs) the opaque subject box — so a title never lands on a face. */
export async function analyzeImage(input: Buffer): Promise<ImageAnalysis> {
  const img = await loadImage(input);
  const { data, w, h } = await pixels(input, 100);
  // Per-pixel energy: alpha-weighted local gradient (busy = subject/detail), and opacity for cut-outs.
  const lum = new Float32Array(w * h);
  const alpha = new Float32Array(w * h);
  let transparent = 0;
  for (let i = 0, p = 0; p < w * h; i += 4, p++) {
    const a = data[i + 3] / 255;
    alpha[p] = a;
    if (a < 0.125) transparent++;
    lum[p] = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * a;
  }
  const hasTransparency = transparent > 0.02 * w * h;
  const energy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    const gx = lum[y * w + Math.min(w - 1, x + 1)] - lum[y * w + Math.max(0, x - 1)];
    const gy = lum[Math.min(h - 1, y + 1) * w + x] - lum[Math.max(0, y - 1) * w + x];
    // For a cut-out the subject IS the opaque area; mix gradient energy with opacity.
    energy[p] = Math.hypot(gx, gy) + (hasTransparency ? alpha[p] * 40 : 0);
  }
  // Opaque / high-energy bounding box.
  let minX = w, minY = h, maxX = -1, maxY = -1;
  let sum = 0;
  for (const e of energy) sum += e;
  const mean = sum / (w * h);
  const thr = hasTransparency ? 4 : mean * 1.3 + 0.5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (energy[y * w + x] > thr) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < 0) { minX = 0; minY = 0; maxX = w - 1; maxY = h - 1; }
  const frac = (x: number, y: number, bw: number, bh: number): Zone => ({
    x: Math.round((x / w) * 1000) / 1000, y: Math.round((y / h) * 1000) / 1000,
    width: Math.round((bw / w) * 1000) / 1000, height: Math.round((bh / h) * 1000) / 1000,
  });
  const roi = frac(minX, minY, maxX - minX + 1, maxY - minY + 1);
  // Band energy → calm score (1 = emptiest). Bands: top/bottom thirds, left/right thirds, centre.
  const bandEnergy = (x0: number, y0: number, x1: number, y1: number) => {
    let s = 0; let n = 0;
    for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) { s += energy[y * w + x]; n++; }
    return n ? s / n : 0;
  };
  const raw = {
    top: bandEnergy(0, 0, w, h / 3),
    bottom: bandEnergy(0, (2 * h) / 3, w, h),
    left: bandEnergy(0, 0, w / 3, h),
    right: bandEnergy((2 * w) / 3, 0, w, h),
    center: bandEnergy(w / 3, h / 3, (2 * w) / 3, (2 * h) / 3),
  };
  const maxBand = Math.max(...Object.values(raw), 1e-6);
  const calmZones = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, Math.round((1 - v / maxBand) * 100) / 100]),
  ) as ImageAnalysis['calmZones'];
  const calmest = (Object.keys(calmZones) as (keyof ImageAnalysis['calmZones'])[]).reduce((a, b) => (calmZones[b] > calmZones[a] ? b : a));
  // Text colour over the region of interest (average colour there).
  let rr = 0, gg = 0, bb = 0, cnt = 0;
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const i = (y * w + x) * 4; const a = data[i + 3] / 255;
    rr += data[i] * a + 255 * (1 - a); gg += data[i + 1] * a + 255 * (1 - a); bb += data[i + 2] * a + 255 * (1 - a); cnt++;
  }
  const avg: RGBA = cnt ? { r: rr / cnt, g: gg / cnt, b: bb / cnt, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
  const recommendedTextColor = contrastRatio({ r: 255, g: 255, b: 255, a: 1 }, avg) >= contrastRatio({ r: 0, g: 0, b: 0, a: 1 }, avg) ? '#ffffff' : '#000000';
  return { width: img.width, height: img.height, hasTransparency, subject: roi, regionOfInterest: roi, calmZones, calmest, recommendedTextColor };
}
