// SVG path data ("d") → absolute segments, exact bounds, and drawing fitted into a layer box.
// Arcs become cubic Béziers, so every renderer only needs moveTo / lineTo / bezierCurveTo / closePath.

export const PATH_CHARS = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/;

type Seg =
  | { c: 'M' | 'L'; x: number; y: number }
  | { c: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { c: 'Z' };

export class PathError extends Error {}

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function tokenize(d: string): (string | number)[] {
  // Numbers stay raw strings until read, so packed arc flags ("0110") can be split.
  const out: string[] = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+))/g;
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = re.exec(d))) {
    if (d.slice(last, m.index).replace(/[\s,]/g, '')) throw new PathError(`Unexpected "${d.slice(last, m.index).trim()}" in path`);
    out.push(m[1] ?? m[2]);
    last = re.lastIndex;
  }
  if (d.slice(last).replace(/[\s,]/g, '')) throw new PathError('Unexpected characters at the end of the path');
  return out;
}

const isCmd = (v: string | number | undefined) => typeof v === 'string' && /^[A-Za-z]$/.test(v);

/** Arc (SVG endpoint parameterization) → cubic segments. */
function arcToCubics(x0: number, y0: number, rx: number, ry: number, phiDeg: number, large: number, sweep: number, x: number, y: number): Seg[] {
  if (rx === 0 || ry === 0 || (x0 === x && y0 === y)) return [{ c: 'L', x, y }];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry, cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x0 + x) / 2, cy = sin * cxp + cos * cyp + (y0 + y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2));
  const step = dt / n;
  const k = (4 / 3) * Math.tan(step / 4);
  const pt = (t: number) => ({ x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos });
  const dpt = (t: number) => ({ x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos });
  const segs: Seg[] = [];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step, b = a + step;
    const p0 = pt(a), p1 = pt(b), d0 = dpt(a), d1 = dpt(b);
    segs.push({ c: 'C', x1: p0.x + k * d0.x, y1: p0.y + k * d0.y, x2: p1.x - k * d1.x, y2: p1.y - k * d1.y, x: p1.x, y: p1.y });
  }
  const last = segs[segs.length - 1] as Extract<Seg, { c: 'C' }>;
  last.x = x; last.y = y;
  return segs;
}

const cache = new Map<string, { segs: Seg[]; bounds: Bounds }>();
const CACHE_MAX = 200;
export interface Bounds { x: number; y: number; width: number; height: number }

export function parsePath(d: string): { segs: Seg[]; bounds: Bounds } {
  const hit = cache.get(d);
  if (hit) return hit;
  if (!PATH_CHARS.test(d)) throw new PathError('Path data may only contain SVG path commands and numbers');
  const t = tokenize(d);
  const segs: Seg[] = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0;
  type Pt = { x: number; y: number } | null;
  let lastC: Pt = null; // reflection point for S
  let lastQ: Pt = null; // reflection point for T
  const num = () => {
    const v = t[i++];
    if (v === undefined || isCmd(v)) throw new PathError(`Missing number after "${cmd}"`);
    return Number(v);
  };
  /** Arc flags are single 0/1 digits and may be glued to what follows ("0110" = 0, 1, 10). */
  const flag = () => {
    const v = t[i];
    if (v === undefined || isCmd(v)) throw new PathError(`Missing arc flag after "${cmd}"`);
    const raw = String(v);
    if (raw[0] !== '0' && raw[0] !== '1') throw new PathError('Arc flags must be 0 or 1');
    if (raw.length > 1 && raw[1] !== '.') t[i] = raw.slice(1); else i++;
    if (raw.length > 1 && raw[1] === '.') throw new PathError('Arc flags must be 0 or 1');
    return raw[0] === '1' ? 1 : 0;
  };
  while (i < t.length) {
    if (isCmd(t[i])) cmd = t[i++] as string;
    else if (!cmd) throw new PathError('Path must start with a command (M)');
    else if (cmd === 'M') cmd = 'L';
    else if (cmd === 'm') cmd = 'l';
    const C = cmd.toUpperCase();
    const rel = cmd !== C;
    if (!segs.length && C !== 'M') throw new PathError('Path must start with M');
    if (!(C in ARGS)) throw new PathError(`Unknown command "${cmd}"`);
    const ox = rel ? x : 0, oy = rel ? y : 0;
    let nextC: Pt = null, nextQ: Pt = null;
    switch (C) {
      case 'M': x = ox + num(); y = oy + num(); sx = x; sy = y; segs.push({ c: 'M', x, y }); break;
      case 'L': x = ox + num(); y = oy + num(); segs.push({ c: 'L', x, y }); break;
      case 'H': x = ox + num(); segs.push({ c: 'L', x, y }); break;
      case 'V': y = oy + num(); segs.push({ c: 'L', x, y }); break;
      case 'C': {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num();
        x = ox + num(); y = oy + num();
        segs.push({ c: 'C', x1, y1, x2, y2, x, y }); nextC = { x: x2, y: y2 }; break;
      }
      case 'S': {
        const x1 = lastC ? 2 * x - lastC.x : x, y1 = lastC ? 2 * y - lastC.y : y;
        const x2 = ox + num(), y2 = oy + num();
        x = ox + num(); y = oy + num();
        segs.push({ c: 'C', x1, y1, x2, y2, x, y }); nextC = { x: x2, y: y2 }; break;
      }
      case 'Q': case 'T': {
        const qx: number = C === 'Q' ? ox + num() : lastQ ? 2 * x - lastQ.x : x;
        const qy: number = C === 'Q' ? oy + num() : lastQ ? 2 * y - lastQ.y : y;
        const x0 = x, y0 = y;
        x = ox + num(); y = oy + num();
        segs.push({ c: 'C', x1: x0 + (2 / 3) * (qx - x0), y1: y0 + (2 / 3) * (qy - y0), x2: x + (2 / 3) * (qx - x), y2: y + (2 / 3) * (qy - y), x, y });
        nextQ = { x: qx, y: qy }; break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag();
        const x0 = x, y0 = y;
        x = ox + num(); y = oy + num();
        segs.push(...arcToCubics(x0, y0, rx, ry, rot, large ? 1 : 0, sweep ? 1 : 0, x, y)); break;
      }
      case 'Z': segs.push({ c: 'Z' }); x = sx; y = sy; break;
    }
    lastC = nextC; lastQ = nextQ;
    if (C === 'Z' && i < t.length && !isCmd(t[i])) throw new PathError('Numbers after Z need a command');
  }
  if (segs.length < 2) throw new PathError('Path needs at least two points');
  const bounds = boundsOf(segs);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  const res = { segs, bounds };
  cache.set(d, res);
  return res;
}

/** Path that would draw nothing: no area and no length (e.g. "M10 10 Z"). */
export function isEmptyPath(d: string) {
  try {
    const { bounds: b } = parsePath(d);
    return !(b.width > 1e-9) && !(b.height > 1e-9);
  } catch { return true; }
}

/** Exact bounds: endpoints plus the extrema of every cubic (roots of its derivative). */
function boundsOf(segs: Seg[]): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  let px = 0, py = 0;
  const extrema = (p0: number, p1: number, p2: number, p3: number) => {
    const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0;
    if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : [-c / b];
    const disc = b * b - 4 * a * c;
    if (disc < 0) return [];
    const s = Math.sqrt(disc);
    return [(-b + s) / (2 * a), (-b - s) / (2 * a)];
  };
  const at = (t: number, p0: number, p1: number, p2: number, p3: number) =>
    (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3;
  let startX = 0, startY = 0;
  for (const s of segs) {
    if (s.c === 'Z') { px = startX; py = startY; continue; }
    if (s.c === 'M') { startX = s.x; startY = s.y; }
    if (s.c === 'C') {
      for (const tt of [...extrema(px, s.x1, s.x2, s.x), ...extrema(py, s.y1, s.y2, s.y)]) {
        if (tt > 0 && tt < 1) add(at(tt, px, s.x1, s.x2, s.x), at(tt, py, s.y1, s.y2, s.y));
      }
    }
    add(s.x, s.y);
    px = s.x; py = s.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function isValidPath(d: string) {
  try { parsePath(d); return true; } catch { return false; }
}

interface PathSink {
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void;
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void; closePath(): void;
}

/**
 * Traces `d` so that its real bounds fill the box 0,0 → w,h (each axis stretched on its own).
 * Coordinates are transformed, not the context: stroke widths are not distorted.
 * A flat path (zero width or height) is centered on that axis instead of stretched.
 */
export function tracePath(ctx: PathSink, d: string, w: number, h: number) {
  const { segs, bounds } = parsePath(d);
  const fin = (v: number) => (Number.isFinite(v) ? v : 0);
  const b = { x: fin(bounds.x), y: fin(bounds.y), width: fin(bounds.width), height: fin(bounds.height) };
  // Flat on an axis (vertical or horizontal line, or a single point): centered on that axis, never divided by 0.
  const flatX = !(b.width > 1e-9), flatY = !(b.height > 1e-9);
  const kx = flatX ? 1 : w / b.width;
  const ky = flatY ? 1 : h / b.height;
  const ox = flatX ? w / 2 - b.x : -b.x * kx;
  const oy = flatY ? h / 2 - b.y : -b.y * ky;
  const X = (v: number) => ox + v * kx;
  const Y = (v: number) => oy + v * ky;
  ctx.beginPath();
  for (const s of segs) {
    if (s.c === 'M') ctx.moveTo(X(s.x), Y(s.y));
    else if (s.c === 'L') ctx.lineTo(X(s.x), Y(s.y));
    else if (s.c === 'C') ctx.bezierCurveTo(X(s.x1), Y(s.y1), X(s.x2), Y(s.y2), X(s.x), Y(s.y));
    else ctx.closePath();
  }
}
