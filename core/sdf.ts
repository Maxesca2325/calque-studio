// Distance-field 3D relief for text, in pure TypeScript (no WebGL): exact euclidean distance transform of the
// glyph alpha mask, a bumped height map + normals, and three per-pixel shaders (balloon / chrome / leather).
// Identical in the browser and on Vercel. All functions work on device-pixel ImageData.

export interface DistField { w: number; h: number; dist: Float32Array; max: number }
export interface Material3D { type: 'balloon' | 'chrome' | 'leather'; depth?: number; gloss?: number; lightAngle?: number }
interface RGBA { r: number; g: number; b: number; a: number }

const INF = 1e20;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** 1-D squared euclidean distance transform (Felzenszwalb & Huttenlocher). */
function edt1d(f: Float32Array, n: number, d: Float32Array, v: Int32Array, z: Float32Array) {
  let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const dq = q - v[k]; d[q] = dq * dq + f[v[k]]; }
}

/** Distance (px) from every inside pixel to the nearest glyph edge, from an RGBA mask (alpha = coverage). */
export function buildField(rgba: Uint8ClampedArray, w: number, h: number): DistField {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = rgba[i * 4 + 3] >= 128 ? INF : 0; // 0 = outside (feature)
  const m = Math.max(w, h);
  const line = new Float32Array(m), out = new Float32Array(m), v = new Int32Array(m + 1), z = new Float32Array(m + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) line[y] = g[y * w + x]; edt1d(line, h, out, v, z); for (let y = 0; y < h; y++) g[y * w + x] = out[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) line[x] = g[y * w + x]; edt1d(line, w, out, v, z); for (let x = 0; x < w; x++) g[y * w + x] = out[x]; }
  const dist = new Float32Array(w * h); let max = 0;
  for (let i = 0; i < w * h; i++) { const d = rgba[i * 4 + 3] >= 128 ? Math.sqrt(g[i]) : 0; dist[i] = d; if (d > max) max = d; }
  return { w, h, dist, max };
}

const profile = (t: number, type: Material3D['type']) =>
  type === 'chrome' ? Math.min(1, t / 0.4) : Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));

const hash = (x: number, y: number) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Chrome "studio horizon": white → silver → dark slate → white → silver, sampled top→bottom. */
function horizon(m: number): RGBA {
  const s = [[255, 255, 255], [214, 221, 230], [74, 85, 104], [248, 250, 252], [150, 164, 184]];
  const t = clamp(m, 0, 1) * (s.length - 1); const i = Math.floor(t); const f = t - i; const a = s[i]; const b = s[Math.min(s.length - 1, i + 1)];
  return { r: a[0] + (b[0] - a[0]) * f, g: a[1] + (b[1] - a[1]) * f, b: a[2] + (b[2] - a[2]) * f, a: 1 };
}

/** Relights the base face ImageData in place from the distance field (balloon / chrome / leather). */
export function applyMaterial(base: ImageData, field: DistField, mat: Material3D, scale = 1): ImageData {
  const { w, h, dist, max } = field;
  const data = base.data;
  const depth = mat.depth ?? 1, gloss = mat.gloss ?? 0.6;
  const a = (mat.lightAngle ?? 135) * Math.PI / 180;
  let lx = Math.cos(a), ly = -Math.sin(a), lz = 0.8; const ll = Math.hypot(lx, ly, lz); lx /= ll; ly /= ll; lz /= ll;
  const cap = Math.max(2, max);
  const Ht = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) Ht[i] = dist[i] > 0 ? profile(Math.min(1, dist[i] / cap), mat.type) : 0;
  const slope = 2.4 * depth * scale; // keep steepness stable as the glyph grows with the device scale
  const gf = 0.6 / scale; // leather grain frequency, resolution-independent
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, p = i * 4, cov = data[p + 3];
    if (cov === 0) continue;
    let nx = (Ht[x > 0 ? i - 1 : i] - Ht[x < w - 1 ? i + 1 : i]) * slope;
    let ny = (Ht[y > 0 ? i - w : i] - Ht[y < h - 1 ? i + w : i]) * slope;
    if (mat.type === 'leather') { nx += (hash((x * gf) | 0, (y * gf) | 0) - 0.5 + (hash((x * gf * 3.3) | 0, (y * gf * 3.3) | 0) - 0.5) * 0.6); ny += (hash((y * gf) | 0, (x * gf) | 0) - 0.5 + (hash((y * gf * 3.3) | 0, (x * gf * 3.3) | 0) - 0.5) * 0.6); }
    const nl = Math.hypot(nx, ny, 1) || 1; nx /= nl; ny /= nl; const nz = 1 / nl;
    const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
    const hl = Math.hypot(lx, ly, lz + 1) || 1;
    const spec = Math.pow(Math.max(0, (nx * lx + ny * ly + nz * (lz + 1)) / hl), 32) * gloss;
    let r = data[p], gg = data[p + 1], b = data[p + 2];
    if (mat.type === 'chrome') {
      const env = horizon(0.5 - ny * 0.9); const amb = 0.22;
      r = env.r * (amb + 0.85 * diff) + 255 * spec; gg = env.g * (amb + 0.85 * diff) + 255 * spec; b = env.b * (amb + 0.85 * diff) + 255 * spec;
    } else if (mat.type === 'leather') {
      const amb = 0.42, edge = 0.55 + 0.45 * Math.min(1, dist[i] / (cap * 0.5)), s2 = spec * 0.5;
      r = r * (amb + 0.7 * diff) * edge + 255 * s2; gg = gg * (amb + 0.7 * diff) * edge + 225 * s2; b = b * (amb + 0.7 * diff) * edge + 180 * s2;
    } else {
      const amb = 0.34, rim = Math.pow(1 - nz, 3) * 0.5;
      r = r * (amb + 0.78 * diff) + 255 * (spec + rim * 0.5); gg = gg * (amb + 0.78 * diff) + 255 * (spec + rim * 0.5); b = b * (amb + 0.78 * diff) + 255 * (spec + rim * 0.6);
    }
    data[p] = r; data[p + 1] = gg; data[p + 2] = b;
  }
  return base;
}

/** A true inner contour parallel to the edges, using the distance field (|dist − inset| ≤ width/2). Composited onto `base`. */
export function renderSdfInnerStroke(base: ImageData, field: DistField, color: RGBA, widthPx: number, insetPx: number, dash: Uint8ClampedArray | null, opacity = 1): ImageData {
  const { w, h, dist } = field; const data = base.data; const half = Math.max(0.5, widthPx / 2);
  for (let i = 0; i < w * h; i++) {
    const d = dist[i]; if (d <= 0) continue;
    const e = Math.abs(d - insetPx);
    let cov = 1 - clamp((e - (half - 0.75)) / 1.5, 0, 1);
    if (cov <= 0) continue;
    if (dash) { cov *= dash[i * 4 + 3] / 255; if (cov <= 0) continue; }
    const p = i * 4, aa = color.a * opacity * cov;
    data[p] = color.r * aa + data[p] * (1 - aa);
    data[p + 1] = color.g * aa + data[p + 1] * (1 - aa);
    data[p + 2] = color.b * aa + data[p + 2] * (1 - aa);
    data[p + 3] = Math.max(data[p + 3], 255 * aa);
  }
  return base;
}
