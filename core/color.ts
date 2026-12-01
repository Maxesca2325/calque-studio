import type { Paint } from './schema';

export interface RGBA { r: number; g: number; b: number; a: number }

export function parseColor(c: string): RGBA {
  if (c === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (c.startsWith('#')) {
    let h = c.slice(1);
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 };
}

export const toHex = ({ r, g, b }: RGBA) =>
  '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

export function luminance({ r, g, b }: RGBA) {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(a: RGBA, b: RGBA) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Representative colors of a paint (all gradient stops). */
export const paintColors = (p: Paint): RGBA[] =>
  p.type === 'solid' ? [parseColor(p.color)] : p.stops.map((s) => parseColor(s.color));

export function mix(a: RGBA, b: RGBA, t: number): RGBA {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: a.a + (b.a - a.a) * t };
}
