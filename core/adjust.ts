/**
 * Photo adjustments (the Lightroom / Camera Raw panel, Canva "Adjust"): exposure, white balance, tone regions,
 * curves, vibrance, colour grading, duotone, clarity, sharpen, vignette and film grain.
 *
 * Pure pixel maths on an RGBA buffer, so the editor (browser canvas) and the server (@napi-rs/canvas) give the
 * same pixels. Noise is seeded by pixel position: the grain of an export is the grain of the preview.
 */
import { z } from 'zod';

const pct = (desc: string) => z.number().min(-100).max(100).optional().describe(desc);
const CurvePoints = z.array(z.tuple([z.number().min(0).max(255), z.number().min(0).max(255)])).min(2).max(16)
  .describe('Curve points [input, output] on 0-255, sorted by input. [[0,0],[64,52],[192,206],[255,255]] = soft S curve');

export const Adjust = z.object({
  exposure: z.number().min(-3).max(3).optional().describe('Stops of light: +1 doubles the light, -1 halves it'),
  temperature: pct('White balance: <0 cooler (blue), >0 warmer (amber)'),
  tint: pct('White balance: <0 green, >0 magenta'),
  highlights: pct('Bright areas: <0 recovers sky/skin highlights, >0 brightens them'),
  shadows: pct('Dark areas: >0 opens the shadows (detail in faces against light), <0 deepens them'),
  whites: pct('White point: >0 cleaner, brighter whites; <0 softer'),
  blacks: pct('Black point: <0 deeper, richer blacks; >0 faded, matte blacks (film look)'),
  vibrance: pct('Boosts dull colours more than strong ones and protects skin; <0 mutes them'),
  clarity: pct('Midtone local contrast: >0 crisp, gritty (sport, product); <0 soft glow (beauty, wedding)'),
  sharpen: z.number().min(0).max(100).optional().describe('Unsharp mask on fine detail (product shots, text in photos)'),
  curve: CurvePoints.optional().describe('Tone curve on the three channels together'),
  curveR: CurvePoints.optional(),
  curveG: CurvePoints.optional(),
  curveB: CurvePoints.optional(),
  grade: z.object({
    shadows: z.object({ hue: z.number().min(0).max(360), amount: z.number().min(0).max(100) }).optional(),
    midtones: z.object({ hue: z.number().min(0).max(360), amount: z.number().min(0).max(100) }).optional(),
    highlights: z.object({ hue: z.number().min(0).max(360), amount: z.number().min(0).max(100) }).optional(),
    balance: pct('>0 favours the highlight tint, <0 the shadow tint'),
  }).optional().describe('Colour grading wheels: tint the shadows, midtones and highlights (teal shadows + orange highlights = cinema look)'),
  duotone: z.object({
    dark: z.string().describe('Colour mapped to the blacks, #rrggbb'),
    light: z.string().describe('Colour mapped to the whites, #rrggbb'),
    amount: z.number().min(0).max(100).default(100),
  }).optional().describe('Gradient map: the photo in two brand colours (Spotify-style duotone)'),
  vignette: z.object({
    amount: z.number().min(-100).max(100).describe('>0 darkens the edges, <0 lightens them'),
    size: z.number().min(0).max(100).default(50).describe('How far the clear centre reaches'),
    softness: z.number().min(0).max(100).default(60),
  }).optional(),
  grain: z.object({
    amount: z.number().min(0).max(100),
    size: z.number().min(1).max(6).default(1.5).describe('Grain size in px'),
    seed: z.number().int().min(0).max(9999).default(7),
  }).optional().describe('Film grain: hides the plastic AI/stock smoothness and ties photo and graphics together'),
}).describe('Photo adjustments (Lightroom-style). All optional, 0 = unchanged');
export type Adjust = z.infer<typeof Adjust>;

/** Finished looks: a starting point the agent can tweak with adjust (explicit adjust values win). */
export const LOOKS: Record<string, { label: string; use: string; adjust: Adjust }> = {
  natural_pop: { label: 'Naturel lumineux', use: 'any photo that looks flat: a little light, vibrance and crispness', adjust: { exposure: 0.15, shadows: 20, highlights: -15, vibrance: 20, clarity: 10, sharpen: 15 } },
  warm_film: { label: 'Pellicule chaude', use: 'lifestyle, food, family, Caribbean warmth', adjust: { temperature: 22, blacks: 18, highlights: -10, curve: [[0, 18], [64, 62], [192, 200], [255, 246]], vibrance: 10, grain: { amount: 18, size: 1.6, seed: 7 } } },
  cinematic: { label: 'Cinéma teal & orange', use: 'event, film, nightlife, music, sport promo', adjust: { clarity: 15, blacks: -15, highlights: -10, vibrance: 10, grade: { shadows: { hue: 190, amount: 55 }, midtones: { hue: 28, amount: 15 }, highlights: { hue: 32, amount: 40 } }, vignette: { amount: 30, size: 55, softness: 70 } } },
  moody_dark: { label: 'Sombre et dense', use: 'premium night, barber, gaming, luxury', adjust: { exposure: -0.4, highlights: -30, shadows: -10, vibrance: -15, clarity: 15, vignette: { amount: 40, size: 45, softness: 70 }, grade: { shadows: { hue: 220, amount: 18 } } } },
  bright_airy: { label: 'Clair et aéré', use: 'wedding, beauty, health, baby, real estate interiors', adjust: { exposure: 0.35, shadows: 35, highlights: -20, blacks: 12, vibrance: -5, clarity: -10, temperature: 4 } },
  clean_clinical: { label: 'Propre et neutre', use: 'medical, clinic, pharmacy, corporate: true colours, no cast', adjust: { shadows: 15, highlights: -10, whites: 10, vibrance: 5, temperature: -4, sharpen: 15 } },
  food_warm: { label: 'Gourmand', use: 'restaurant, burger, pastry: appetising warmth and texture', adjust: { temperature: 15, vibrance: 28, clarity: 18, shadows: 10, sharpen: 25, vignette: { amount: 18, size: 60, softness: 70 } } },
  sport_punch: { label: 'Sport percutant', use: 'football, match day, fitness: gritty, contrasted, saturated', adjust: { clarity: 35, blacks: -20, whites: 15, vibrance: 15, sharpen: 30, curve: [[0, 0], [64, 52], [192, 210], [255, 255]], vignette: { amount: 25, size: 55, softness: 65 } } },
  luxury_muted: { label: 'Luxe désaturé', use: 'jewellery, fashion, real estate premium, finance', adjust: { vibrance: -25, blacks: 10, highlights: -15, temperature: 6, curve: [[0, 12], [128, 126], [255, 244]], grain: { amount: 10, size: 1.2, seed: 7 } } },
  bw_classic: { label: 'Noir et blanc doux', use: 'portrait, testimonial, editorial', adjust: { duotone: { dark: '#111111', light: '#f2f0ec', amount: 100 }, clarity: 10, grain: { amount: 14, size: 1.4, seed: 7 } } },
  bw_contrast: { label: 'Noir et blanc contrasté', use: 'sport, street, protest poster, music', adjust: { duotone: { dark: '#000000', light: '#ffffff', amount: 100 }, clarity: 30, blacks: -25, whites: 20, grain: { amount: 20, size: 1.6, seed: 7 } } },
  vintage_fade: { label: 'Vintage passé', use: 'retro, nostalgia, thrift, old-school events', adjust: { blacks: 30, whites: -15, temperature: 14, tint: 6, vibrance: -20, grade: { shadows: { hue: 200, amount: 15 }, highlights: { hue: 40, amount: 20 } }, grain: { amount: 28, size: 2, seed: 7 } } },
};

export function resolveAdjust(look: string | null | undefined, adjust: Adjust | null | undefined): Adjust | null {
  const base = look ? LOOKS[look]?.adjust : undefined;
  if (!base && !adjust) return null;
  const out = { ...(base ?? {}), ...(adjust ?? {}) } as Adjust;
  for (const k of Object.keys(out) as (keyof Adjust)[]) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : null;
}

export const isNeutral = (a: Adjust | null) => !a || Object.keys(a).length === 0;

// ------------------------------------------------------------------ helpers

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function hexRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hueRgb(hue: number): [number, number, number] {
  const h = ((hue % 360) + 360) % 360 / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  const m = (r + g + b) / 3;
  return [r - m, g - m, b - m]; // zero-mean tint direction: shifts hue without changing brightness
}

/** Monotone cubic (Fritsch-Carlson) through the points: a smooth curve that never overshoots. */
export function curveLut(points: [number, number][]): Uint8ClampedArray {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  if (p[0][0] > 0) p.unshift([0, p[0][1]]);
  if (p[p.length - 1][0] < 255) p.push([255, p[p.length - 1][1]]);
  const n = p.length;
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  const lut = new Uint8ClampedArray(256);
  let seg = 0;
  for (let x = 0; x < 256; x++) {
    while (seg < n - 2 && x > p[seg + 1][0]) seg++;
    const [x0, y0] = p[seg], [x1, y1] = p[seg + 1];
    const h = Math.max(1e-6, x1 - x0);
    const t = clamp01((x - x0) / h);
    const t2 = t * t, t3 = t2 * t;
    lut[x] = clamp((2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[seg] + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[seg + 1]);
  }
  return lut;
}

/** Tone LUT for exposure + the four tone regions (applied to each channel, keeps hue). */
function toneLut(a: Adjust): Float32Array | null {
  const e = a.exposure ?? 0, hi = (a.highlights ?? 0) / 100, sh = (a.shadows ?? 0) / 100;
  const wh = (a.whites ?? 0) / 100, bl = (a.blacks ?? 0) / 100;
  if (!e && !hi && !sh && !wh && !bl) return null;
  const lut = new Float32Array(256);
  const gain = Math.pow(2, e);
  for (let i = 0; i < 256; i++) {
    let x = i / 255;
    if (e) x = Math.pow(Math.min(1, Math.pow(x, 2.2) * gain), 1 / 2.2);
    const shadowW = 4 * x * (1 - x) * (1 - x);
    const highW = 4 * x * x * (1 - x);
    x += sh * 0.28 * shadowW + hi * 0.25 * highW;
    x += wh * 0.12 * Math.pow(x, 3);
    x += bl * 0.14 * Math.pow(1 - clamp01(x), 3);
    lut[i] = clamp01(x) * 255;
  }
  return lut;
}

export interface Canvasish { width: number; height: number; getContext(t: '2d'): unknown }
type C2D = CanvasRenderingContext2D;

/** Deterministic noise in [0,1) from integer coordinates and a seed. */
export function hashNoise(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Applies the adjustments in place on a canvas. k = device pixels per canvas unit (grain size, clarity radius).
 * createCanvas is needed only for clarity/sharpen (blurred copy).
 */
export function applyAdjust(canvas: Canvasish, a: Adjust, k: number, createCanvas: (w: number, h: number) => Canvasish) {
  const W = canvas.width, H = canvas.height;
  if (W < 1 || H < 1) return;
  const ctx = canvas.getContext('2d') as C2D;
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;

  // Local contrast (clarity, sharpen) needs a blurred copy of the original.
  let blurLarge: Uint8ClampedArray | null = null;
  let blurSmall: Uint8ClampedArray | null = null;
  const blurred = (radius: number) => {
    const c = createCanvas(W, H);
    const cx = c.getContext('2d') as C2D;
    cx.filter = `blur(${Math.max(0.5, radius)}px)`;
    cx.drawImage(canvas as unknown as CanvasImageSource, 0, 0);
    cx.filter = 'none';
    return cx.getImageData(0, 0, W, H).data;
  };
  if (a.clarity) blurLarge = blurred(Math.max(4, Math.min(W, H) * 0.02));
  if (a.sharpen) blurSmall = blurred(Math.max(0.8, 1.2 * Math.min(k, 3)));

  const tone = toneLut(a);
  const master = a.curve ? curveLut(a.curve) : null;
  const cr = a.curveR ? curveLut(a.curveR) : null;
  const cg = a.curveG ? curveLut(a.curveG) : null;
  const cb = a.curveB ? curveLut(a.curveB) : null;
  const temp = (a.temperature ?? 0) / 100, tint = (a.tint ?? 0) / 100;
  const vib = (a.vibrance ?? 0) / 100;
  const clar = (a.clarity ?? 0) / 100, sharp = (a.sharpen ?? 0) / 100;
  const g = a.grade;
  const bal = (g?.balance ?? 0) / 100;
  const gs = g?.shadows && g.shadows.amount ? hueRgb(g.shadows.hue).map((v) => v * g.shadows!.amount / 100 * 90) : null;
  const gm = g?.midtones && g.midtones.amount ? hueRgb(g.midtones.hue).map((v) => v * g.midtones!.amount / 100 * 60) : null;
  const gh = g?.highlights && g.highlights.amount ? hueRgb(g.highlights.hue).map((v) => v * g.highlights!.amount / 100 * 80) : null;
  const duo = a.duotone ? { d: hexRgb(a.duotone.dark), l: hexRgb(a.duotone.light), t: (a.duotone.amount ?? 100) / 100 } : null;
  const vig = a.vignette && a.vignette.amount ? a.vignette : null;
  const grain = a.grain && a.grain.amount ? a.grain : null;
  const gSize = grain ? Math.max(1, (grain.size ?? 1.5) * k) : 1;
  const vSize = vig ? 0.2 + (vig.size ?? 50) / 100 * 0.75 : 0;
  const vSoft = vig ? 0.05 + (vig.softness ?? 60) / 100 * 0.9 : 0;
  const cx = W / 2, cy = H / 2, maxR = Math.sqrt(cx * cx + cy * cy);

  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i += 4) {
      if (px[i + 3] === 0) continue;
      let r = px[i], gg = px[i + 1], b = px[i + 2];
      if (temp) { r *= 1 + temp * 0.16; b *= 1 - temp * 0.16; gg *= 1 + temp * 0.03; }
      if (tint) { gg *= 1 - tint * 0.12; r *= 1 + tint * 0.04; b *= 1 + tint * 0.04; }
      if (tone) { r = tone[clamp(r) | 0]; gg = tone[clamp(gg) | 0]; b = tone[clamp(b) | 0]; }
      if (blurLarge && clar) {
        const L = (r + gg + b) / 765;
        const w = clar * 0.9 * (1 - Math.abs(L * 2 - 1) * 0.6);
        r += (px[i] - blurLarge[i]) * w; gg += (px[i + 1] - blurLarge[i + 1]) * w; b += (px[i + 2] - blurLarge[i + 2]) * w;
      }
      if (blurSmall && sharp) {
        const w = sharp * 1.6;
        r += (px[i] - blurSmall[i]) * w; gg += (px[i + 1] - blurSmall[i + 1]) * w; b += (px[i + 2] - blurSmall[i + 2]) * w;
      }
      if (vib) {
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
        const sat = mx > 0 ? (mx - mn) / mx : 0;
        // Skin (orange hues: r > g > b) gets half the boost.
        const skin = r > gg && gg > b && r - b > 30 ? 0.5 : 1;
        const amt = vib > 0 ? vib * (1 - sat) * skin * 1.2 : vib;
        const avg = (r + gg + b) / 3;
        r += (r - avg) * amt; gg += (gg - avg) * amt; b += (b - avg) * amt;
      }
      if (master) { r = master[clamp(r) | 0]; gg = master[clamp(gg) | 0]; b = master[clamp(b) | 0]; }
      if (cr) r = cr[clamp(r) | 0];
      if (cg) gg = cg[clamp(gg) | 0];
      if (cb) b = cb[clamp(b) | 0];
      if (gs || gm || gh) {
        const L = clamp01((0.299 * r + 0.587 * gg + 0.114 * b) / 255);
        const ws = Math.pow(1 - L, 2) * (1 - bal * 0.8), wh = L * L * (1 + bal * 0.8), wm = 1 - Math.abs(L * 2 - 1);
        if (gs) { r += gs[0] * ws; gg += gs[1] * ws; b += gs[2] * ws; }
        if (gm) { r += gm[0] * wm; gg += gm[1] * wm; b += gm[2] * wm; }
        if (gh) { r += gh[0] * wh; gg += gh[1] * wh; b += gh[2] * wh; }
      }
      if (duo) {
        const L = clamp01((0.299 * r + 0.587 * gg + 0.114 * b) / 255);
        const dr = duo.d[0] + (duo.l[0] - duo.d[0]) * L, dg = duo.d[1] + (duo.l[1] - duo.d[1]) * L, db = duo.d[2] + (duo.l[2] - duo.d[2]) * L;
        r += (dr - r) * duo.t; gg += (dg - gg) * duo.t; b += (db - b) * duo.t;
      }
      if (vig) {
        const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) / maxR;
        const t = clamp01((d - vSize) / vSoft);
        const s = t * t * (3 - 2 * t) * Math.abs(vig.amount) / 100;
        if (vig.amount > 0) { const f = 1 - s * 0.85; r *= f; gg *= f; b *= f; }
        else { r += (255 - r) * s * 0.85; gg += (255 - gg) * s * 0.85; b += (255 - b) * s * 0.85; }
      }
      if (grain) {
        const n = hashNoise((x / gSize) | 0, (y / gSize) | 0, grain.seed ?? 7) - 0.5;
        const L = (r + gg + b) / 765;
        const amp = grain.amount / 100 * 70 * (0.35 + 0.65 * (1 - Math.abs(L * 2 - 1)));
        r += n * amp; gg += n * amp; b += n * amp;
      }
      px[i] = clamp(r); px[i + 1] = clamp(gg); px[i + 2] = clamp(b);
    }
  }
  ctx.putImageData(img, 0, 0);
}
