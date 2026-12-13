/**
 * Brand kits: a client's logo, colours and fonts saved once (save_brand_kit) and reused by every design.
 *
 * - applyBrand() turns an existing design (a template, an old visual) into the client's brand: title and body fonts,
 *   colours mapped by role (dominant, secondary, accent, dark and light neutrals), text ink re-chosen for contrast,
 *   and the logo placed in a free corner of the safe area.
 * - brandIssues() is what render_preview reports on a project attached to a kit: a font or a colour that is not the
 *   brand's, a missing logo.
 */
import { z } from 'zod';
import { Color, type Document, type Layer, type Paint, type TextLayer } from './schema';
import { contrastRatio, luminance, parseColor, toHex, type RGBA } from './color';
import { flattenLayers } from './render';
import { layerBounds, intersects } from './geometry';
import { getCanvasPreset, genericPreset, type Rect } from './presets';
import type { Operation } from './ops';
import type { Issue } from './lint';

export const BRAND_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const FontRef = z.object({ family: z.string().min(1).max(60), weight: z.number().int().min(100).max(900) });

export const BrandKit = z.object({
  id: z.string().regex(BRAND_ID, 'id: lowercase letters, digits and "-" (e.g. "nobody-corp")'),
  name: z.string().min(1).max(80),
  logo: z.object({
    src: z.string().min(1).describe('Asset path of the logo (/assets/...), for light backgrounds'),
    darkSrc: z.string().min(1).optional().describe('Logo version for dark backgrounds (white or reversed), if the client has one'),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
  }).nullable().default(null),
  colors: z.object({
    primary: Color.describe('Main brand colour: large areas, title accents'),
    secondary: Color.optional().describe('Second brand colour'),
    accent: Color.optional().describe('Small accent: button, price, one highlighted word'),
    dark: Color.default('#111111').describe('Dark neutral for text and dark backgrounds'),
    light: Color.default('#FFFFFF').describe('Light neutral for text and light backgrounds'),
  }),
  fonts: z.object({
    title: FontRef.describe('Title font (list_fonts)'),
    body: FontRef.describe('Body font for practical info'),
  }),
  niche: z.string().max(40).optional().describe('Usual niche of the client (get_design_guidelines)'),
  style: z.string().max(40).optional().describe('Usual art style of the client in that niche'),
  tagline: z.string().max(140).optional().describe('Slogan written by the client (never invented)'),
  contact: z.object({
    phone: z.string().max(40).optional(),
    whatsapp: z.string().max(40).optional(),
    instagram: z.string().max(60).optional(),
    website: z.string().max(80).optional(),
    address: z.string().max(140).optional(),
  }).default({}).describe('Real contact details given by the client, reused in the fill-in zones. Never invented'),
  notes: z.string().max(500).optional().describe('Rules of the brand in the client\'s words (what to avoid, tone)'),
  updatedAt: z.string().optional(),
});
export type BrandKit = z.infer<typeof BrandKit>;

// ------------------------------------------------------------------ colour roles

type Tone = 'dark' | 'light' | 'mid' | 'chroma';
function hsl(c: RGBA) {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  return { s, l };
}
export function tone(color: string): Tone {
  const { s, l } = hsl(parseColor(color));
  if (l > 0.85) return 'light';
  if (l < 0.15) return 'dark';
  if (s < 0.18) return l < 0.35 ? 'dark' : l > 0.8 ? 'light' : 'mid';
  return 'chroma';
}
/** A light or dark colour with a visible tint (cream paper, navy ink): part of the art direction, kept. */
const tinted = (color: string) => { const { s, l } = hsl(parseColor(color)); return l > 0.85 ? s >= 0.25 && l < 0.97 : s >= 0.3; };
const key = (color: string) => toHex(parseColor(color)).toLowerCase();
const withAlpha = (hex: string, a: number) => {
  if (a >= 0.999) return hex;
  const c = parseColor(hex);
  return `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${Math.round(a * 100) / 100})`;
};

/** Every colour of the design with the area it paints (canvas px²), solid colours only (gradients by stop). */
export function designColors(doc: Document) {
  const W = doc.canvas.width, H = doc.canvas.height;
  const area = new Map<string, number>();
  const add = (c: string, a: number) => {
    const p = parseColor(c);
    if (p.a < 0.05) return;
    const k = key(c);
    area.set(k, (area.get(k) ?? 0) + a * p.a);
  };
  const addPaint = (p: Paint | null | undefined, a: number) => {
    if (!p) return;
    if (p.type === 'solid') add(p.color, a);
    else p.stops.forEach((s) => add(s.color, a / p.stops.length));
  };
  const bg = doc.canvas.background;
  if (bg.type !== 'image') addPaint(bg as Paint, W * H);
  for (const l of flattenLayers(doc.layers)) {
    if (!l.visible) continue;
    const b = layerBounds(l);
    const a = Math.max(0, b.width) * Math.max(0, b.height);
    if (l.type === 'shape') { addPaint(l.fill, a); if (l.stroke) add(l.stroke.color, a * 0.05); }
    if (l.type === 'text') { addPaint(l.fill, a * 0.15); if (l.background) add(l.background.color, a); }
    if (l.type === 'icon') add(l.color, a * 0.3);
  }
  return area;
}

/** Old colour → brand colour, by role: the chromatic colours by area become primary, secondary, accent; neutrals become the brand's dark and light. */
export function colorMap(doc: Document, kit: BrandKit) {
  const area = designColors(doc);
  const chroma = [...area.entries()].filter(([c]) => tone(c) === 'chroma').sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const targets = [kit.colors.primary, kit.colors.secondary ?? kit.colors.accent ?? kit.colors.primary, kit.colors.accent ?? kit.colors.secondary ?? kit.colors.primary];
  const map = new Map<string, string>();
  chroma.forEach((c, i) => map.set(c, key(targets[Math.min(i, targets.length - 1)])));
  for (const c of area.keys()) {
    const t = tone(c);
    if (tinted(c)) continue;
    if (t === 'dark') map.set(c, key(kit.colors.dark));
    if (t === 'light') map.set(c, key(kit.colors.light));
  }
  return map;
}

function mapColor(c: string, map: Map<string, string>) {
  const p = parseColor(c);
  const to = map.get(key(c));
  return to ? withAlpha(to, p.a) : c;
}
function mapPaint<T extends Paint | null>(p: T, map: Map<string, string>): T {
  if (!p) return p;
  if (p.type === 'solid') return { ...p, color: mapColor(p.color, map) } as T;
  return { ...p, stops: p.stops.map((s) => ({ ...s, color: mapColor(s.color, map) })) } as T;
}

const paintRgba = (p: Paint | null | undefined): RGBA | null => {
  if (!p) return null;
  if (p.type === 'solid') return parseColor(p.color);
  const cs = p.stops.map((s) => parseColor(s.color));
  return { r: cs.reduce((a, c) => a + c.r, 0) / cs.length, g: cs.reduce((a, c) => a + c.g, 0) / cs.length, b: cs.reduce((a, c) => a + c.b, 0) / cs.length, a: 1 };
};

/** Colour right under the centre of a text, from the (already re-coloured) layers below it. Images count as unknown. */
function colorBehind(doc: Document, flat: ReturnType<typeof flattenLayers>, idx: number): RGBA | null {
  const t = flat[idx] as TextLayer;
  if (t.background) return parseColor(t.background.color);
  const b = layerBounds(t);
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  for (let i = idx - 1; i >= 0; i--) {
    const l = flat[i];
    if (!l.visible || l.opacity < 0.6) continue;
    const lb = layerBounds(l);
    if (cx < lb.x || cx > lb.x + lb.width || cy < lb.y || cy > lb.y + lb.height) continue;
    if (l.type === 'shape' && l.fill && l.shape !== 'line') {
      const c = paintRgba(l.fill);
      if (c && c.a > 0.6) return c;
    }
    if (l.type === 'image') return null;
  }
  const bg = doc.canvas.background;
  return bg.type === 'image' ? null : paintRgba(bg as Paint);
}

/** Title-like text: role title/price, or the biggest type of the design. */
function isDisplay(t: TextLayer, biggest: number) {
  if (t.role) return t.role === 'title' || t.role === 'price';
  return t.fontSize >= Math.max(40, biggest * 0.6);
}

const nearestWeight = (weights: number[], w: number) => weights.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), weights[0]);

export interface ApplyBrandOptions {
  /** Weights each font family has (the server's font catalogue). */
  fontWeights: Map<string, number[]>;
  /** Add the logo when the design has none. Default true. */
  addLogo?: boolean;
  /** Natural size of an asset, to keep the logo's ratio. */
  imageSize?(src: string): { width: number; height: number } | null;
}

/** Operations that put a design in the client's brand. Pure: the caller runs them with store.mutate. */
export function applyBrand(doc: Document, kit: BrandKit, opts: ApplyBrandOptions): { ops: Operation[]; changes: string[] } {
  const map = colorMap(doc, kit);
  const ops: Operation[] = [];
  const changes: string[] = [];
  const titleW = opts.fontWeights.get(kit.fonts.title.family);
  const bodyW = opts.fontWeights.get(kit.fonts.body.family);
  const texts = flattenLayers(doc.layers).filter((l): l is TextLayer => l.type === 'text');
  const biggest = Math.max(0, ...texts.map((t) => t.fontSize));

  // Colours first (the text ink is chosen against the new colours).
  const recolor = (l: Layer): Layer => {
    if (l.type === 'shape') return { ...l, fill: mapPaint(l.fill, map), stroke: l.stroke ? { ...l.stroke, color: mapColor(l.stroke.color, map) } : null };
    if (l.type === 'icon') return { ...l, color: toHex(parseColor(mapColor(l.color, map))) };
    if (l.type === 'text') {
      const display = isDisplay(l, biggest);
      const f = display ? kit.fonts.title : kit.fonts.body;
      const weights = display ? titleW : bodyW;
      const font = weights ? { fontFamily: f.family, fontWeight: nearestWeight(weights, display ? f.weight : (l.fontWeight >= 600 ? Math.max(f.weight, 600) : f.weight)) } : {};
      return {
        ...l, ...font, fill: mapPaint(l.fill, map),
        background: l.background ? { ...l.background, color: mapColor(l.background.color, map) } : null,
        strokes: l.strokes.map((s) => ({ ...s, color: mapColor(s.color, map) })),
        spans: l.spans?.map((s) => (s.color ? { ...s, color: mapColor(s.color, map) } : s)).map((s) => (s.fontFamily ? { ...s, fontFamily: font.fontFamily ?? s.fontFamily } : s)),
      };
    }
    if (l.type === 'group') return { ...l, children: l.children.map((c) => recolor(c) as typeof c) };
    return l;
  };
  const next: Document = { ...doc, layers: doc.layers.map(recolor) };
  const bg = doc.canvas.background;
  if (bg.type !== 'image') next.canvas = { ...doc.canvas, background: mapPaint(bg as Paint, map) };

  // Text ink: keep the brand colour when it reads (4.5:1 small, 3:1 display), else the brand neutral that reads best.
  const flat = flattenLayers(next.layers);
  const inkFix = new Map<string, { ink: string | null; behind: RGBA; need: number }>();
  flat.forEach((l, i) => {
    if (l.type !== 'text' || l.fill.type !== 'solid' || l.gradientFill) return;
    const behind = colorBehind(next, flat, i);
    if (!behind) return;
    const need = l.fontSize >= 40 ? 3 : 4.5;
    const spansBad = (l.spans ?? []).some((s) => s.color && contrastRatio(parseColor(s.color), behind) < need);
    if (contrastRatio(parseColor(l.fill.color), behind) >= need) { if (spansBad) inkFix.set(l.id, { ink: null, behind, need }); return; }
    const dark = parseColor(kit.colors.dark), light = parseColor(kit.colors.light);
    inkFix.set(l.id, { ink: contrastRatio(dark, behind) >= contrastRatio(light, behind) ? kit.colors.dark : kit.colors.light, behind, need });
  });
  const fixInk = (l: Layer): Layer => {
    const f = l.type === 'text' ? inkFix.get(l.id) : undefined;
    if (l.type === 'text' && f) return {
      ...l, ...(f.ink ? { fill: { type: 'solid' as const, color: f.ink } } : {}),
      spans: l.spans?.map((s) => (s.color && contrastRatio(parseColor(s.color), f.behind) < f.need ? (({ color: _c, ...r }) => r)(s) : s)),
    };
    if (l.type === 'group') return { ...l, children: l.children.map((c) => fixInk(c) as typeof c) };
    return l;
  };
  next.layers = next.layers.map(fixInk);

  for (let i = 0; i < doc.layers.length; i++) {
    const before = doc.layers[i], after = next.layers[i];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const { id: _id, type: _t, ...props } = after as Record<string, unknown>;
    ops.push({ op: 'update', id: before.id, props });
  }
  if (JSON.stringify(next.canvas.background) !== JSON.stringify(doc.canvas.background)) ops.push({ op: 'set_canvas', background: next.canvas.background });
  if (map.size) changes.push(`couleurs : ${[...map.entries()].filter(([a, b]) => a !== b).map(([a, b]) => `${a} → ${b}`).join(', ') || 'déjà celles de la marque'}`);
  changes.push(`polices : titres en ${kit.fonts.title.family}, textes en ${kit.fonts.body.family}`);
  if (inkFix.size) changes.push(`texte recoloré pour rester lisible : ${[...inkFix.keys()].join(', ')}`);

  // Logo: swap an existing logo layer to the brand's, or place it in a free corner.
  if (kit.logo) {
    const logos = flattenLayers(doc.layers).filter((l) => l.type === 'image' && (l.role === 'logo' || /logo/i.test(l.id)));
    const W = doc.canvas.width, H = doc.canvas.height;
    const darkBg = (() => {
      const c = bg.type === 'image' ? null : paintRgba(mapPaint(bg as Paint, map));
      return c ? luminance(c) < 0.3 : false;
    })();
    const src = darkBg && kit.logo.darkSrc ? kit.logo.darkSrc : kit.logo.src;
    const nat = opts.imageSize?.(src) ?? (kit.logo.width && kit.logo.height ? { width: kit.logo.width, height: kit.logo.height } : null);
    const ratio = nat ? nat.width / nat.height : 2.5;
    if (logos.length) {
      for (const l of logos) {
        if (l.type !== 'image' || l.src === src) continue;
        const top = doc.layers.find((x) => x.id === l.id);
        if (!top) continue; // inside a group: leave it
        const h = l.height, w = Math.min(l.width, h * ratio);
        ops.push({ op: 'update', id: l.id, props: { src, fit: 'contain', fillIn: false, width: Math.round(w), height: Math.round(Math.min(h, w / ratio)) } });
        changes.push(`logo remplacé (${l.id})`);
      }
    } else if (opts.addLogo !== false) {
      const spot = logoSpot(next, ratio);
      if (spot) {
        ops.push({ op: 'add', layer: { type: 'image', id: 'logo', role: 'logo', name: `Logo ${kit.name}`, src, fit: 'contain', ...spot } });
        changes.push(`logo ajouté (${spot.x}, ${spot.y}, ${spot.width}×${spot.height})`);
      } else changes.push('logo non ajouté : aucun coin libre, place-le à la main');
    }
  }
  return { ops, changes };
}

/** A free corner of the safe area for the logo: no text, icon or button under it, outside the platform UI zones. */
export function logoSpot(doc: Document, ratio: number): Rect | null {
  const W = doc.canvas.width, H = doc.canvas.height;
  const p = getCanvasPreset(doc.preset) ?? genericPreset(W, H);
  const m = p.margin;
  const h = Math.round(Math.min(H * 0.07, (W * 0.22) / ratio, Math.max(48, Math.min(W, H) * 0.08)));
  const w = Math.round(h * ratio);
  const busy = flattenLayers(doc.layers).filter((l) => l.visible && (l.type === 'text' || l.type === 'icon' || (l.type === 'shape' && l.role === 'cta')
    || (l.type === 'image' && !!l.originalSrc))).map((l) => layerBounds(l));
  const pad = 16;
  const cands: Rect[] = [
    { x: m, y: m, width: w, height: h },
    { x: W - m - w, y: m, width: w, height: h },
    { x: m, y: H - m - h, width: w, height: h },
    { x: W - m - w, y: H - m - h, width: w, height: h },
  ];
  for (const c of cands) {
    const grown = { x: c.x - pad, y: c.y - pad, width: c.width + 2 * pad, height: c.height + 2 * pad };
    if (busy.some((b) => intersects(grown, b))) continue;
    if (p.unsafe.some((z) => intersects(c, z))) continue;
    return c;
  }
  return null;
}

// ------------------------------------------------------------------ checks

const distance = (a: RGBA, b: RGBA) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

/** Off-brand fonts and colours, missing logo. Warnings: the client recognises the brand by these. */
export function brandIssues(doc: Document, kit: BrandKit): Issue[] {
  const issues: Issue[] = [];
  const flat = flattenLayers(doc.layers).filter((l) => l.visible);
  const texts = flat.filter((l): l is TextLayer => l.type === 'text');
  const allowed = new Set([kit.fonts.title.family, kit.fonts.body.family]);
  const off = [...new Set(texts.filter((t) => !allowed.has(t.fontFamily)).map((t) => t.fontFamily))];
  if (off.length) issues.push({ severity: 'warning', code: 'brand_font',
    message: `Police hors de la marque ${kit.name} : ${off.join(', ')}. La marque utilise ${kit.fonts.title.family} pour les titres et ${kit.fonts.body.family} pour les textes (apply_brand_kit le fait d'un coup).` });

  const brand = [kit.colors.primary, kit.colors.secondary, kit.colors.accent, kit.colors.dark, kit.colors.light].filter(Boolean).map((c) => parseColor(c!));
  const offColors = [...designColors(doc).entries()]
    .filter(([c]) => tone(c) === 'chroma')
    .filter(([c]) => brand.every((b) => distance(parseColor(c), b) > 48))
    .sort((a, b) => b[1] - a[1]).map(([c]) => c);
  if (offColors.length) issues.push({ severity: 'warning', code: 'brand_color',
    message: `Couleur(s) hors de la marque ${kit.name} : ${offColors.slice(0, 4).join(', ')}. Couleurs de la marque : ${[kit.colors.primary, kit.colors.secondary, kit.colors.accent].filter(Boolean).join(', ')} (neutres ${kit.colors.dark} / ${kit.colors.light}).` });

  if (kit.logo) {
    const has = flat.some((l) => l.type === 'image' && (l.src === kit.logo!.src || l.src === kit.logo!.darkSrc));
    if (!has) issues.push({ severity: 'warning', code: 'brand_logo_missing',
      message: `Le logo de ${kit.name} n'est pas sur le visuel : ajoute-le (apply_brand_kit le place dans un coin libre), à environ 10 % de l'attention, jamais déformé.` });
  }
  return issues;
}

/** Short text an agent reads before building: the kit as design tokens. */
export function brandBrief(kit: BrandKit) {
  const c = kit.colors;
  return [
    `Brand kit "${kit.name}" (${kit.id}): build with these, not the niche defaults.`,
    `- Colours: primary ${c.primary}${c.secondary ? `, secondary ${c.secondary}` : ''}${c.accent ? `, accent ${c.accent}` : ''}; neutrals ${c.dark} / ${c.light}. 60/30/10: neutral or primary as dominant, accent on 1 or 2 elements.`,
    `- Fonts: titles ${kit.fonts.title.family} ${kit.fonts.title.weight}, text ${kit.fonts.body.family} ${kit.fonts.body.weight}.`,
    kit.logo ? `- Logo: image layer src "${kit.logo.src}"${kit.logo.darkSrc ? ` (on dark backgrounds "${kit.logo.darkSrc}")` : ''}, fit contain, role "logo", never stretched.` : '- No logo saved: ask the client for it, never draw a fake one.',
    kit.tagline ? `- Tagline (client's words): "${kit.tagline}"` : '',
    Object.keys(kit.contact ?? {}).length ? `- Contact (real, from the client): ${Object.entries(kit.contact).map(([k, v]) => `${k} ${v}`).join(', ')}` : '- No contact saved: phone, WhatsApp and address stay fill-in zones.',
    kit.niche ? `- Usual niche: ${kit.niche}${kit.style ? `, style ${kit.style}` : ''}.` : '',
    kit.notes ? `- Brand rules: ${kit.notes}` : '',
  ].filter(Boolean).join('\n');
}
