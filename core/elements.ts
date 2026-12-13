/**
 * Built-in element library (Canva "Elements", Kittl illustrations): organic blobs, waves, starbursts, ribbons,
 * frames, hand-drawn arrows, scribbles, brush strokes, speech bubbles, leaves, textures.
 * Every element is generated here as a native, editable Calque shape (SVG path data on a 0-100 grid), so there is
 * no licence to clear and it stays sharp at any size and takes the brand colours.
 */
import { hashNoise } from './adjust';

export type ElementPaint = 'fill' | 'stroke';
export interface ElementDef {
  id: string;
  category: 'blob' | 'wave' | 'burst' | 'badge' | 'frame' | 'arrow' | 'line' | 'bubble' | 'nature' | 'texture' | 'shape';
  label: string;
  use: string;
  /** Natural width/height ratio. */
  ratio: number;
  paint: ElementPaint;
  /** Even-odd fill (frames with a hole). */
  evenodd?: boolean;
  /** Suitable as a clip mask for a photo (as_mask_for). */
  mask?: boolean;
  d?: (seed: number) => string;
  /** Texture elements are a rectangle with a pattern instead of a path. */
  pattern?: { kind: string; size: number; thickness: number; blendMode: string; opacity: number; angle?: number; fade?: string };
}

const f = (n: number) => Math.round(n * 100) / 100;

/** Smooth closed curve through points (Catmull-Rom converted to cubic Béziers). */
function smoothClosed(pts: [number, number][]) {
  const n = pts.length;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + ' Z';
}

/** Smooth open curve through points. */
function smoothOpen(pts: [number, number][]) {
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

const rnd = (i: number, seed: number) => hashNoise(i, 17, seed);

function blob(points: number, wobble: number) {
  return (seed: number) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < points; i++) {
      const a = (i / points) * Math.PI * 2 - Math.PI / 2;
      const r = 50 * (1 - wobble / 2 + wobble * rnd(i, seed));
      pts.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r]);
    }
    return smoothClosed(pts);
  };
}

function burst(points: number, inner: number) {
  return () => {
    let d = '';
    for (let i = 0; i < points * 2; i++) {
      const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 50 * inner : 50;
      d += `${i ? 'L' : 'M'}${f(50 + Math.cos(a) * r)} ${f(50 + Math.sin(a) * r)} `;
    }
    return d + 'Z';
  };
}

function scallop(bumps: number) {
  return () => {
    let d = '';
    const R = 44, r = (Math.PI * R) / bumps * 1.05;
    for (let i = 0; i <= bumps; i++) {
      const a = (i / bumps) * Math.PI * 2 - Math.PI / 2;
      const x = 50 + Math.cos(a) * R, y = 50 + Math.sin(a) * R;
      if (!i) d += `M${f(x)} ${f(y)} `;
      else {
        const am = ((i - 0.5) / bumps) * Math.PI * 2 - Math.PI / 2;
        d += `Q${f(50 + Math.cos(am) * (R + r))} ${f(50 + Math.sin(am) * (R + r))} ${f(x)} ${f(y)} `;
      }
    }
    return d + 'Z';
  };
}

function wave(crests: number, amp: number, solidBelow: boolean) {
  return () => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= crests * 8; i++) {
      const x = (i / (crests * 8)) * 100;
      pts.push([x, 50 - Math.sin((i / 8) * Math.PI * 2) * amp]);
    }
    const top = smoothOpen(pts);
    return solidBelow ? `${top} L100 100 L0 100 Z` : top;
  };
}

function scribbleCircle(seed: number) {
  const pts: [number, number][] = [];
  const turns = 1.15, n = 40;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = -Math.PI * 0.85 + t * Math.PI * 2 * turns;
    const r = 1 - 0.06 * t + 0.03 * (rnd(i, seed) - 0.5);
    pts.push([50 + Math.cos(a) * 48 * r, 50 + Math.sin(a) * 46 * r]);
  }
  return smoothOpen(pts);
}

function squiggle(seed: number) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 24; i++) pts.push([(i / 24) * 100, 50 + (i % 2 ? -30 : 30) * (0.8 + 0.4 * rnd(i, seed))]);
  return smoothOpen(pts);
}

/** Tapered brush underline / brush stroke: thick in the middle, thin ends, slightly irregular edge. */
function brush(thick: number) {
  return (seed: number) => {
    const top: [number, number][] = [], bot: [number, number][] = [];
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const x = 2 + (i / n) * 96;
      const taper = Math.sin((i / n) * Math.PI) * 0.85 + 0.15;
      const h = thick * taper;
      top.push([x, 50 - h / 2 + (rnd(i, seed) - 0.5) * thick * 0.15]);
      bot.push([x, 50 + h / 2 + (rnd(i + 50, seed) - 0.5) * thick * 0.15]);
    }
    return smoothClosed([...top, ...bot.reverse()]);
  };
}

function handArrow(seed: number) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push([8 + t * 80, 70 - Math.sin(t * Math.PI) * 45 + (rnd(i, seed) - 0.5) * 2 + t * 10]);
  }
  const end = pts[pts.length - 1];
  return `${smoothOpen(pts)} M${f(end[0] - 14)} ${f(end[1] - 10)} L${f(end[0])} ${f(end[1])} L${f(end[0] - 16)} ${f(end[1] + 6)}`;
}

export const ELEMENTS: ElementDef[] = [
  // Organic shapes
  { id: 'blob_soft', category: 'blob', label: 'Forme organique douce', use: 'background accent behind a product or portrait, photo mask', ratio: 1, paint: 'fill', mask: true, d: blob(7, 0.22) },
  { id: 'blob_wild', category: 'blob', label: 'Forme organique marquée', use: 'playful brands, kids, food, beauty', ratio: 1, paint: 'fill', mask: true, d: blob(9, 0.38) },
  { id: 'pebble', category: 'blob', label: 'Galet', use: 'calm premium accent, spa, wellness', ratio: 1.3, paint: 'fill', mask: true, d: blob(6, 0.14) },
  { id: 'drop', category: 'nature', label: 'Goutte', use: 'water, cleaning, beverage, health', ratio: 0.75, paint: 'fill', mask: true, d: () => 'M50 0 C50 0 92 48 92 68 C92 88 73 100 50 100 C27 100 8 88 8 68 C8 48 50 0 50 0 Z' },
  { id: 'leaf', category: 'nature', label: 'Feuille', use: 'organic, natural, agriculture, wellness', ratio: 0.6, paint: 'fill', d: () => 'M50 0 C88 22 92 70 50 100 C8 70 12 22 50 0 Z' },
  { id: 'arch', category: 'frame', label: 'Arche', use: 'photo mask with a rounded top (very current in fashion, beauty, real estate, wellness)', ratio: 0.75, paint: 'fill', mask: true, d: () => 'M0 100 L0 50 C0 22 22 0 50 0 C78 0 100 22 100 50 L100 100 Z' },
  { id: 'pill', category: 'shape', label: 'Pilule', use: 'buttons, tags, photo mask', ratio: 2.5, paint: 'fill', mask: true, d: () => 'M20 0 L80 0 C91 0 100 22 100 50 C100 78 91 100 80 100 L20 100 C9 100 0 78 0 50 C0 22 9 0 20 0 Z' },
  { id: 'squircle', category: 'shape', label: 'Carré arrondi doux', use: 'app-icon style photo mask, cards', ratio: 1, paint: 'fill', mask: true, d: () => 'M50 0 C90 0 100 10 100 50 C100 90 90 100 50 100 C10 100 0 90 0 50 C0 10 10 0 50 0 Z' },
  // Waves and dividers
  { id: 'wave_bottom', category: 'wave', label: 'Vague de bas de page', use: 'soft section edge at the bottom of a flyer or story', ratio: 4, paint: 'fill', d: wave(1.5, 14, true) },
  { id: 'wave_gentle', category: 'wave', label: 'Vague douce', use: 'calm transition, health, water, travel', ratio: 4, paint: 'fill', d: wave(1, 9, true) },
  { id: 'wave_line', category: 'line', label: 'Ligne ondulée', use: 'divider, playful underline', ratio: 6, paint: 'stroke', d: wave(3, 20, false) },
  { id: 'squiggle', category: 'line', label: 'Gribouillis zigzag', use: 'energetic accent, kids, events', ratio: 5, paint: 'stroke', d: squiggle },
  // Bursts and badges
  { id: 'burst_12', category: 'burst', label: 'Éclat 12 pointes', use: 'price or promo badge (promo, retail)', ratio: 1, paint: 'fill', d: burst(12, 0.78) },
  { id: 'burst_24', category: 'burst', label: 'Éclat 24 pointes', use: 'sticker-like price badge, "nouveau"', ratio: 1, paint: 'fill', d: burst(24, 0.86) },
  { id: 'burst_sharp', category: 'burst', label: 'Explosion', use: 'comic, sport, big announcement', ratio: 1, paint: 'fill', d: burst(10, 0.55) },
  { id: 'scallop_badge', category: 'badge', label: 'Badge festonné', use: 'seal, quality stamp, bakery, artisan', ratio: 1, paint: 'fill', d: scallop(16) },
  { id: 'ribbon', category: 'badge', label: 'Ruban', use: 'banner behind a title, award, event name', ratio: 5, paint: 'fill', d: () => 'M10 10 L90 10 L90 70 L10 70 Z M10 25 L0 25 L5 47 L0 70 L10 70 Z M90 25 L100 25 L95 47 L100 70 L90 70 Z' },
  { id: 'tag', category: 'badge', label: 'Étiquette prix', use: 'price tag shape for a product price', ratio: 2, paint: 'fill', evenodd: true, d: () => 'M22 0 L100 0 L100 100 L22 100 L0 50 Z M18 44 C14 44 12 47 12 50 C12 53 14 56 18 56 C22 56 24 53 24 50 C24 47 22 44 18 44 Z' },
  // Frames
  { id: 'frame_round', category: 'frame', label: 'Cadre arrondi', use: 'frame around a photo or the whole poster', ratio: 1, paint: 'fill', evenodd: true, d: () => 'M10 0 L90 0 C96 0 100 4 100 10 L100 90 C100 96 96 100 90 100 L10 100 C4 100 0 96 0 90 L0 10 C0 4 4 0 10 0 Z M12 6 C8 6 6 8 6 12 L6 88 C6 92 8 94 12 94 L88 94 C92 94 94 92 94 88 L94 12 C94 8 92 6 88 6 Z' },
  { id: 'frame_ring', category: 'frame', label: 'Anneau', use: 'ring around a round portrait or logo', ratio: 1, paint: 'fill', evenodd: true, d: () => 'M50 0 C78 0 100 22 100 50 C100 78 78 100 50 100 C22 100 0 78 0 50 C0 22 22 0 50 0 Z M50 6 C26 6 6 26 6 50 C6 74 26 94 50 94 C74 94 94 74 94 50 C94 26 74 6 50 6 Z' },
  { id: 'corners', category: 'frame', label: 'Coins de cadrage', use: 'editorial framing of a photo or quote, premium, magazine', ratio: 1, paint: 'stroke', d: () => 'M0 18 L0 0 L18 0 M82 0 L100 0 L100 18 M100 82 L100 100 L82 100 M18 100 L0 100 L0 82' },
  { id: 'polaroid', category: 'frame', label: 'Polaroid', use: 'memory, testimonial, event photo', ratio: 0.82, paint: 'fill', evenodd: true, d: () => 'M0 0 L100 0 L100 100 L0 100 Z M6 5 L6 76 L94 76 L94 5 Z' },
  // Arrows and hand-drawn lines
  { id: 'arrow_hand', category: 'arrow', label: 'Flèche dessinée', use: 'point at a price, product or button (human, not corporate)', ratio: 1.6, paint: 'stroke', d: handArrow },
  { id: 'arrow_straight', category: 'arrow', label: 'Flèche droite', use: 'direction, next slide (carousel)', ratio: 3, paint: 'stroke', d: () => 'M2 50 L96 50 M78 30 L98 50 L78 70' },
  { id: 'scribble_circle', category: 'line', label: 'Cercle griffonné', use: 'circle a word or a price by hand', ratio: 1.8, paint: 'stroke', d: scribbleCircle },
  { id: 'underline_brush', category: 'line', label: 'Soulignement au pinceau', use: 'underline one key word of the title', ratio: 8, paint: 'fill', d: brush(26) },
  { id: 'brush_stroke', category: 'line', label: 'Coup de pinceau', use: 'paint swash behind a title or price', ratio: 4, paint: 'fill', d: brush(62) },
  // Bubbles
  { id: 'bubble_speech', category: 'bubble', label: 'Bulle de dialogue', use: 'testimonial, question, customer quote', ratio: 1.25, paint: 'fill', d: () => 'M12 0 L88 0 C95 0 100 5 100 12 L100 62 C100 69 95 74 88 74 L40 74 L22 96 L24 74 L12 74 C5 74 0 69 0 62 L0 12 C0 5 5 0 12 0 Z' },
  { id: 'bubble_round', category: 'bubble', label: 'Bulle ronde', use: 'chat, WhatsApp-style message', ratio: 1.2, paint: 'fill', d: () => 'M50 0 C80 0 100 17 100 40 C100 63 80 80 50 80 C44 80 38 79 33 78 L14 96 L18 72 C7 65 0 53 0 40 C0 17 20 0 50 0 Z' },
  // Textures (rectangle + pattern)
  { id: 'texture_grain', category: 'texture', label: 'Grain photo', use: 'over the whole design: removes the flat digital look', ratio: 1, paint: 'fill', pattern: { kind: 'noise', size: 18, thickness: 0.35, blendMode: 'overlay', opacity: 0.5 } },
  { id: 'texture_paper', category: 'texture', label: 'Papier', use: 'craft, artisan, food, vintage, invitations', ratio: 1, paint: 'fill', pattern: { kind: 'paper', size: 24, thickness: 0.3, blendMode: 'multiply', opacity: 0.6 } },
  { id: 'texture_halftone', category: 'texture', label: 'Trame demi-teinte', use: 'retro print, comic, sport corner accent', ratio: 1, paint: 'fill', pattern: { kind: 'halftone', size: 22, thickness: 0.8, blendMode: 'normal', opacity: 1, angle: 45 } },
  { id: 'texture_dots', category: 'texture', label: 'Trame de points', use: 'decorative corner block, tech, kids', ratio: 1, paint: 'fill', pattern: { kind: 'dots', size: 28, thickness: 0.22, blendMode: 'normal', opacity: 1, fade: 'right' } },
  { id: 'texture_stripes', category: 'texture', label: 'Rayures diagonales', use: 'sport, construction, warning, energetic sale', ratio: 1, paint: 'fill', pattern: { kind: 'stripes', size: 36, thickness: 0.5, blendMode: 'normal', opacity: 1, angle: 45 } },
  { id: 'texture_grid', category: 'texture', label: 'Quadrillage', use: 'tech, education, blueprint, notebook', ratio: 1, paint: 'fill', pattern: { kind: 'grid', size: 48, thickness: 0.2, blendMode: 'normal', opacity: 0.5 } },
];

export const getElement = (id: string) => ELEMENTS.find((e) => e.id === id);

export function listElements(category?: string) {
  return ELEMENTS.filter((e) => !category || e.category === category).map((e) => ({
    id: e.id, category: e.category, label: e.label, use: e.use, ratio: e.ratio, paint: e.paint, photoMask: !!e.mask,
  }));
}
