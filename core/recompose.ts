/**
 * One design, every format: rebuilds a design for another canvas by recomposing its layout, never by stretching.
 *
 * The layers are read as a designer reads a layout:
 * - background: what covers the canvas (photo, colour block) is re-cut to cover the new canvas;
 * - bands: full-width strips stuck to the top or bottom edge (footer, header) stay stuck to that edge, with what sits on them;
 * - hero: the main photo or cut-out keeps its edge (a cut-out that bled off the bottom still does);
 * - corner marks: a logo or a badge in a corner stays in that corner;
 * - content blocks: texts and the shapes under them (buttons, pills), kept together, laid out again in reading order.
 *
 * Then the format decides the composition: similar ratio → same layout re-spaced; much taller (post → story) → hero
 * and text stacked; much wider (post → YouTube, LinkedIn) → hero on one side, text column on the other. Type is
 * scaled to the new canvas, never below the format's readable size, and kept out of the platform UI zones.
 */
import type { Document, Layer, TextLayer } from './schema';
import { getCanvasPreset, genericPreset, type CanvasPreset, type Rect } from './presets';
import { layerBounds } from './geometry';

type Group = Extract<Layer, { type: 'group' }>;

export interface RecomposeDeps {
  /** Height a text needs at its width and size (natural height, no shrink). */
  measure?(t: TextLayer): number;
  /** Font size a text really uses in its box (after "shrink"). */
  fitted?(t: TextLayer): number;
}

export interface RecomposeResult {
  canvas: Document['canvas'];
  layers: Layer[];
  mode: 'respace' | 'stack' | 'split';
  notes: string[];
}

const area = (r: Rect) => Math.max(0, r.width) * Math.max(0, r.height);
const r1 = (n: number) => Math.round(n * 10) / 10;
const overlap = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.width + pad && b.x < a.x + a.width + pad && a.y < b.y + b.height + pad && b.y < a.y + a.height + pad;
const union = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, width: Math.max(...rs.map((r) => r.x + r.width)) - x, height: Math.max(...rs.map((r) => r.y + r.height)) - y };
};

/** Uniform scale of one layer around the origin of its block (positions are given relative to the block). */
export function scaleLayer<T extends Layer>(l: T, s: number): T {
  const out: Layer = { ...l, x: r1(l.x * s), y: r1(l.y * s), width: Math.max(1, r1(l.width * s)), height: Math.max(1, r1(l.height * s)) };
  const sh = (x: { color: string; blur: number; x: number; y: number } | null | undefined) => (x ? { ...x, blur: r1(x.blur * s), x: r1(x.x * s), y: r1(x.y * s) } : x);
  if (out.blur) out.blur = r1(out.blur * s);
  if (out.backdropBlur) out.backdropBlur = r1(out.backdropBlur * s);
  switch (out.type) {
    case 'text':
      out.fontSize = Math.max(4, r1(out.fontSize * s));
      out.minFontSize = Math.max(4, r1(out.minFontSize * s));
      out.strokes = out.strokes.map((x) => ({ ...x, width: r1(x.width * s) }));
      out.shadow = sh(out.shadow) ?? null;
      if (out.glow) out.glow = { ...out.glow, blur: Math.max(1, r1(out.glow.blur * s)) };
      if (out.extrude) out.extrude = { ...out.extrude, depth: Math.max(1, Math.min(80, r1(out.extrude.depth * s))) };
      if (out.background) out.background = { ...out.background, paddingX: r1(out.background.paddingX * s), paddingY: r1(out.background.paddingY * s), radius: r1(out.background.radius * s) };
      if (out.spans) out.spans = out.spans.map((x) => (x.fontSize ? { ...x, fontSize: Math.max(4, r1(x.fontSize * s)) } : x));
      if (out.innerStroke) out.innerStroke = { ...out.innerStroke, width: Math.max(0.5, r1(out.innerStroke.width * s)), inset: r1(out.innerStroke.inset * s) };
      break;
    case 'shape':
      out.radius = r1(out.radius * s);
      if (out.stroke) out.stroke = { ...out.stroke, width: r1(out.stroke.width * s) };
      out.shadow = sh(out.shadow) ?? null;
      break;
    case 'image':
      out.radius = r1(out.radius * s);
      if (out.stroke) out.stroke = { ...out.stroke, width: r1(out.stroke.width * s) };
      out.shadow = sh(out.shadow) ?? null;
      break;
    case 'icon':
      out.shadow = sh(out.shadow) ?? null;
      break;
    case 'group':
      out.children = out.children.map((c) => scaleLayer(c, s)) as Group['children'];
      if (out.gap) out.gap = r1(out.gap * s);
      if (out.padding) out.padding = r1(out.padding * s);
      break;
  }
  return out as T;
}

/** Where content may go on a format: the safe area minus the platform UI zones that run along its edges. */
export function contentArea(p: CanvasPreset, W: number, H: number): Rect {
  let top = p.margin, bottom = H - p.margin, left = p.margin, right = W - p.margin;
  for (const z of p.unsafe) {
    if (z.width >= 0.6 * W) {
      if (z.y <= H * 0.2) top = Math.max(top, z.y + z.height + 16);
      else if (z.y + z.height >= H * 0.8) bottom = Math.min(bottom, z.y - 16);
    } else if (z.height >= 0.25 * H) {
      if (z.x + z.width >= W * 0.8) right = Math.min(right, z.x - 16);
      else if (z.x <= W * 0.2) left = Math.max(left, z.x + z.width + 16);
    }
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

type Kind = 'background' | 'band' | 'hero' | 'corner' | 'panel' | 'content';
interface Item { layer: Layer; box: Rect; kind: Kind; edge?: 'top' | 'bottom' | 'left' | 'right' }
interface Block { items: Item[]; box: Rect; anchor: 'top' | 'bottom' | 'middle' }

export function recompose(doc: Document, target: { preset?: string | null; width?: number; height?: number }, deps: RecomposeDeps = {}): RecomposeResult {
  const W = doc.canvas.width, H = doc.canvas.height;
  const tp = getCanvasPreset(target.preset ?? undefined);
  const W2 = target.width ?? tp?.width, H2 = target.height ?? tp?.height;
  if (!W2 || !H2) throw new Error('Give a format preset or a width and height');
  const sp = getCanvasPreset(doc.preset) ?? genericPreset(W, H);
  const p2 = tp ?? genericPreset(W2, H2);
  const src = contentArea(sp, W, H);
  const dst = contentArea(p2, W2, H2);
  const notes: string[] = [];
  const canvasArea = W * H;

  // ------------------------------------------------------------ read the layout
  // Texts that shrank to fit their box start from the size they really show at.
  const real = (l: Layer): Layer => {
    if (l.type !== 'text' || !deps.fitted || l.fit !== 'shrink') return l;
    const used = deps.fitted(l);
    return used < l.fontSize - 0.5 ? { ...l, fontSize: Math.round(used * 10) / 10, spans: l.spans?.map((x) => (x.fontSize ? { ...x, fontSize: x.fontSize * used / l.fontSize } : x)) } : l;
  };
  const items: Item[] = doc.layers.filter((l) => l.visible).map((layer) => ({ layer: real(layer), box: layerBounds(layer), kind: 'content' as Kind }));
  const images = items.filter((i) => i.layer.type === 'image');
  for (const it of items) {
    const l = it.layer, b = it.box;
    const covers = b.x <= W * 0.03 && b.y <= H * 0.03 && b.x + b.width >= W * 0.97 && b.y + b.height >= H * 0.97;
    if (l.role === 'background' || (l.type !== 'text' && l.type !== 'group' && covers) || (l.type === 'image' && area(b) >= 0.6 * canvasArea && !l.originalSrc)) { it.kind = 'background'; continue; }
    // Judged on its visible part: a curve or ellipse that runs off the canvas is a band too (a cream base under a burger).
    const vy0 = Math.max(0, b.y), vy1 = Math.min(H, b.y + b.height), vw = Math.min(W, b.x + b.width) - Math.max(0, b.x);
    if (l.type === 'shape' && vw >= W * 0.9 && vy1 - vy0 < H * 0.45 && (vy0 <= H * 0.02 || vy1 >= H * 0.98)) {
      it.kind = 'band'; it.edge = vy0 <= H * 0.02 ? 'top' : 'bottom'; continue;
    }
    if (l.type === 'shape' && b.height >= H * 0.9 && b.width < W * 0.5 && (b.x <= W * 0.02 || b.x + b.width >= W * 0.98)) {
      it.kind = 'panel'; it.edge = b.x <= W * 0.02 ? 'left' : 'right'; continue;
    }
  }
  const hero = images.filter((i) => i.kind === 'content' && i.layer.role !== 'logo' && (i.layer.role === 'photo' || area(i.box) >= 0.1 * canvasArea || (i.layer.type === 'image' && !!i.layer.originalSrc && area(i.box) >= 0.05 * canvasArea)))
    .sort((a, b) => area(b.box) - area(a.box))[0];
  if (hero) {
    hero.kind = 'hero';
    const b = hero.box;
    hero.edge = b.y + b.height >= H - 2 ? 'bottom' : b.y <= 2 ? 'top' : b.x + b.width >= W - 2 ? 'right' : b.x <= 2 ? 'left' : undefined;
  }
  const inside = (a: Rect, b: Rect) => {
    const ix = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
    const iy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
    return (ix * iy) / Math.max(1, area(a));
  };
  for (const it of items) {
    if (it.kind !== 'content') continue;
    const l = it.layer, b = it.box;
    if (l.type === 'shape') {
      const fadeOut = l.fill && l.fill.type !== 'solid' && /rgba\([^)]*,\s*0(\.0\d*)?\s*\)|#[0-9a-f]{6}00\b|transparent/i.test(l.fill.stops[l.fill.stops.length - 1].color);
      const glow = (l.blur ?? 0) >= 6 || l.opacity <= 0.5 || fadeOut;
      const beam = Math.abs(l.rotation) > 5 && b.width > W * 0.5;
      const holdsText = items.some((o) => o !== it && o.layer.type === 'text' && inside(o.box, b) >= 0.6);
      const behindHero = hero && inside(b, hero.box) >= 0.3;
      // Glows, beams, halos behind the product and big plain shapes: decor, not content.
      if (glow || beam || (!holdsText && (behindHero || area(b) > 0.12 * canvasArea))) { it.kind = 'panel'; continue; }
    }
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const corner = (cx < W * 0.3 || cx > W * 0.7) && (cy < H * 0.18 || cy > H * 0.82);
    if ((l.role === 'logo' || (area(b) < 0.05 * canvasArea && corner && l.role !== 'title' && l.role !== 'cta'))) it.kind = 'corner';
  }
  // Content sitting on a band moves with it.
  const bands = items.filter((i) => i.kind === 'band');
  const onBand = new Map<Item, Item>();
  for (const it of items) {
    if (it.kind !== 'content' && it.kind !== 'corner') continue;
    const cy = it.box.y + it.box.height / 2;
    const band = bands.find((b) => cy >= b.box.y && cy <= b.box.y + b.box.height);
    if (band) onBand.set(it, band);
  }

  // Content blocks: layers that touch each other (a label on its pill, a price on its badge) stay together.
  const content = items.filter((i) => i.kind === 'content' && !onBand.has(i));
  const parent = content.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < content.length; i++) for (let j = i + 1; j < content.length; j++) {
    const a = content[i], b = content[j];
    // Together: a label on its pill or badge (one mostly inside the other), two texts that overlap, or one row
    // (an icon and its phone number, a price and its badge side by side).
    const nested = inside(a.box, b.box) >= 0.6 || inside(b.box, a.box) >= 0.6
      || (a.layer.type !== b.layer.type && (a.layer.type === 'text' || b.layer.type === 'text') && Math.max(inside(a.box, b.box), inside(b.box, a.box)) >= 0.3);
    const texts = a.layer.type === 'text' && b.layer.type === 'text' && overlap(a.box, b.box, -2);
    const vOver = Math.min(a.box.y + a.box.height, b.box.y + b.box.height) - Math.max(a.box.y, b.box.y);
    const hGap = Math.max(a.box.x, b.box.x) - Math.min(a.box.x + a.box.width, b.box.x + b.box.width);
    const minH = Math.min(a.box.height, b.box.height);
    const row = vOver >= 0.5 * minH && hGap < 1.5 * minH && !(a.layer.type === 'text' && b.layer.type === 'text' && a.box.height > 2.5 * minH);
    if (nested || texts || row) parent[find(i)] = find(j);
  }
  const groups = new Map<number, Item[]>();
  content.forEach((it, i) => { const k = find(i); groups.set(k, [...(groups.get(k) ?? []), it]); });
  const blocks: Block[] = [...groups.values()].map((its) => {
    const box = union(its.map((i) => i.box));
    const cy = (box.y + box.height / 2 - src.y) / src.height;
    return { items: its, box, anchor: (cy > 0.72 ? 'bottom' : cy < 0.28 ? 'top' : 'middle') as Block['anchor'] };
  }).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);

  // ------------------------------------------------------------ composition for the new format
  const ratio = (W2 / H2) / (W / H);
  const mode: RecomposeResult['mode'] = ratio < 0.75 ? 'stack' : ratio > 1.33 ? 'split' : 'respace';
  const sBase = Math.min(W2 / W, H2 / H);
  const out: Layer[] = [];
  const placed = new Map<Item, Layer>();
  const place = (it: Item, l: Layer) => placed.set(it, l);

  // Background: covers the new canvas.
  for (const it of items.filter((i) => i.kind === 'background')) {
    const l = it.layer;
    place(it, { ...l, x: 0, y: 0, width: W2, height: H2, ...(l.type === 'image' ? { fit: 'cover' as const } : {}) } as Layer);
  }
  // Side panels and decor shapes: proportional (a flat rectangle can change ratio; other shapes keep theirs).
  for (const it of items.filter((i) => i.kind === 'panel')) {
    const l = it.layer, b = it.box;
    if (l.type === 'shape' && l.shape === 'rect' && !l.rotation) {
      place(it, { ...l, x: r1(b.x / W * W2), y: r1(b.y / H * H2), width: r1(b.width / W * W2), height: r1(b.height / H * H2), radius: r1(l.type === 'shape' ? l.radius * sBase : 0) } as Layer);
    } else {
      const cx = (b.x + b.width / 2) / W * W2, cy = (b.y + b.height / 2) / H * H2;
      const sc = scaleLayer(l, Math.sqrt((W2 * H2) / (W * H)));
      place(it, { ...sc, x: r1(cx - sc.width / 2), y: r1(cy - sc.height / 2) } as Layer);
    }
  }
  // Bands: full width, same edge; what sits on them keeps its place along the band.
  for (const band of bands) {
    const l = band.layer, b = band.box;
    const s = Math.max(sBase, Math.min(W2 / W, 1.4 * sBase));
    const members = [...onBand].filter(([, o]) => o === band).map(([it]) => it);
    // Where the band's content starts and ends inside the band (source px).
    const cTop = members.length ? Math.min(...members.map((m) => m.box.y)) - b.y : 0;
    const cBot = members.length ? Math.max(...members.map((m) => m.box.y + m.box.height)) - b.y : b.height;
    let y = band.edge === 'top' ? b.y * s : H2 - (H - b.y) * s;
    let h = b.height * s;
    // Content of the band stays out of the platform UI zones: the band grows towards the edge instead.
    if (band.edge === 'bottom' && y + cBot * s > dst.y + dst.height) { y = dst.y + dst.height - cBot * s; h = H2 - y + Math.max(0, b.y + b.height - H) * s; }
    if (band.edge === 'top' && y + cTop * s < dst.y) { const shift = dst.y - (y + cTop * s); h += shift; y = 0; (band as Item & { shift?: number }).shift = shift; }
    place(band, { ...scaleLayer(l, s), x: r1(b.x / W * W2), y: r1(y), width: r1(b.width / W * W2), height: r1(h) } as Layer);
    const shift = (band as Item & { shift?: number }).shift ?? 0;
    for (const it of members) {
      const sc = scaleLayer(it.layer, s);
      const fx = (it.box.x + it.box.width / 2) / W;
      let x = fx < 0.3 ? dst.x + (it.box.x - src.x) * s : fx > 0.7 ? dst.x + dst.width - (src.x + src.width - it.box.x - it.box.width) * s - sc.width : fx * W2 - sc.width / 2;
      x = Math.max(dst.x, Math.min(dst.x + dst.width - sc.width, x));
      place(it, { ...sc, x: r1(x), y: r1(y + shift + (it.box.y - b.y) * s) } as Layer);
    }
  }

  // Corner marks (logo, badge): same corner of the new content area.
  const cornerItems = items.filter((i) => i.kind === 'corner' && !onBand.has(i));
  const reserved = { top: 0, bottom: 0 };
  for (const it of cornerItems) {
    const s = Math.max(sBase, 0.85 * Math.min(W2 / W, H2 / H, 1.25));
    const sc = scaleLayer(it.layer, s);
    const b = it.box;
    const right = b.x + b.width / 2 > W / 2, bottom = b.y + b.height / 2 > H / 2;
    const dx = right ? (W - src.x - src.width) - (W - b.x - b.width) : b.x - src.x;
    const dy = bottom ? (H - src.y - src.height) - (H - b.y - b.height) : b.y - src.y;
    const x = right ? dst.x + dst.width - sc.width + Math.min(0, -dx * s) : dst.x + Math.max(0, dx * s);
    const y = bottom ? dst.y + dst.height - sc.height + Math.min(0, -dy * s) : dst.y + Math.max(0, dy * s);
    place(it, { ...sc, x: r1(x), y: r1(y) } as Layer);
    if (bottom) reserved.bottom = Math.max(reserved.bottom, sc.height + 24 * sBase);
    else reserved.top = Math.max(reserved.top, sc.height + 24 * sBase);
  }

  // Free area for the hero and the content: the content area minus the bands.
  let free: Rect = { ...dst };
  const atBox = (l: Layer, box: Rect, s: number, b: Rect): Layer => {
    // l scaled by s, its position relative to box (source) moved to b (target).
    const rel = scaleLayer({ ...l, x: l.x - box.x, y: l.y - box.y } as Layer, s);
    return { ...rel, x: r1(rel.x + b.x), y: r1(rel.y + b.y) } as Layer;
  };
  for (const band of bands) {
    const pl = placed.get(band)!;
    if (band.edge === 'top') { const yb = pl.y + pl.height + 16 * sBase; free = { ...free, y: Math.max(free.y, yb), height: free.y + free.height - Math.max(free.y, yb) }; }
    else { const yt = pl.y - 16 * sBase; free = { ...free, height: Math.min(free.y + free.height, yt) - free.y }; }
  }

  // ------------------------------------------------------------ content blocks, measured at a given scale
  const minFont = p2.minReadableFont;
  type Part = { it: Item; l: Layer };
  type Laid = { blk: Block; parts: Part[]; bb: Rect };
  const scaleBlock = (blk: Block, s0: number, maxW: number): Part[] => {
    // A block with a pill, badge or icon grows as one piece when its text would fall under the readable size.
    const readable = blk.items.filter((it) => it.layer.type === 'text' && it.layer.fontSize >= sp.minReadableFont * 0.95);
    const need = Math.max(1, ...readable.map((it) => minFont / ((it.layer as TextLayer).fontSize * s0)));
    const s = blk.items.length > 1 && need > 1 ? Math.min(s0 * need, Math.max(s0, maxW / blk.box.width)) : s0;
    return blk.items.map((it) => scalePart(blk, it, s, maxW));
  };
  const scalePart = (blk: Block, it: Item, s: number, maxW: number): Part => {
    const l = atBox(it.layer, blk.box, s, { x: 0, y: 0, width: 0, height: 0 });
    // Reading text never goes under the format's readable size: the box widens with it, up to the column.
    if (l.type === 'text' && l.fontSize < minFont && it.layer.type === 'text' && it.layer.fontSize >= sp.minReadableFont * 0.95) {
      const k = minFont / l.fontSize;
      return { it, l: { ...l, fontSize: minFont, minFontSize: Math.min(l.minFontSize * k, minFont), width: r1(Math.min(l.width * k, maxW)), height: r1(l.height * k) } as Layer };
    }
    return { it, l };
  };
  const measureBlock = (parts: Part[]) => {
    for (const p of parts) if (p.l.type === 'text' && deps.measure) {
      const need = deps.measure({ ...p.l, fit: 'none' } as TextLayer);
      if (need > p.l.height) p.l = { ...p.l, height: Math.ceil(need + 2) } as Layer;
    }
    return union(parts.map((p) => layerBounds(p.l)));
  };
  const gapOf = (a: Block, b: Block) => Math.min(140, Math.max(20, b.box.y - (a.box.y + a.box.height)));
  const layoutAt = (s: number, colW: number): Laid[] => blocks.map((blk) => {
    const parts = scaleBlock(blk, Math.min(s, colW / blk.box.width), colW);
    return { blk, parts, bb: measureBlock(parts) };
  });
  const totalH = (laid: Laid[], s: number) => laid.reduce((acc, l, i) => acc + l.bb.height + (i ? gapOf(laid[i - 1].blk, l.blk) * s : 0), 0);
  /** Largest scale (down to floor × s0) at which the blocks fit the column height. */
  const fitColumn = (s0: number, colW: number, maxH: number, floor = 0.6) => {
    let s = s0;
    let laid = layoutAt(s, colW);
    for (let i = 0; i < 16 && totalH(laid, s) > maxH && s > s0 * floor; i++) { s *= 0.94; laid = layoutAt(s, colW); }
    return { laid, s, fits: totalH(laid, s) <= maxH };
  };
  /** Type as large as the column allows: the widest block fills it. */
  const columnScale = (colW: number, cap: number) => Math.min(cap, ...blocks.map((b) => colW / b.box.width), Infinity);
  const put = (L: Laid, x: number, y: number) => { for (const p of L.parts) place(p.it, { ...p.l, x: r1(p.l.x + x - L.bb.x), y: r1(p.l.y + y - L.bb.y) } as Layer); };
  const hAlign = (L: Laid, col: Rect) => {
    const fx = (L.blk.box.x - src.x) / src.width, fc = (L.blk.box.x + L.blk.box.width / 2 - src.x) / src.width;
    if (Math.abs(fc - 0.5) < 0.08 && fx > 0.1) return col.x + (col.width - L.bb.width) / 2;
    if (fx > 0.5 && L.bb.width < col.width * 0.6) return col.x + col.width - L.bb.width;
    return col.x;
  };
  /** Top blocks from the top, bottom blocks (CTA, contact) from the bottom. */
  const stackIn = (laid: Laid[], s: number, col: Rect, centre: boolean) => {
    if (centre) {
      let y = col.y + Math.max(0, (col.height - totalH(laid, s)) / 2);
      laid.forEach((L, i) => { if (i) y += gapOf(laid[i - 1].blk, L.blk) * s; put(L, hAlign(L, col), y); y += L.bb.height; });
      return;
    }
    const tops = laid.filter((l) => l.blk.anchor !== 'bottom'), bottoms = laid.filter((l) => l.blk.anchor === 'bottom');
    let y = col.y;
    tops.forEach((L, i) => { if (i) y += gapOf(tops[i - 1].blk, L.blk) * s; put(L, hAlign(L, col), y); y += L.bb.height; });
    let yb = col.y + col.height;
    [...bottoms].reverse().forEach((L, i, arr) => {
      if (i) yb -= gapOf(L.blk, arr[i - 1].blk) * s;
      yb -= L.bb.height;
      yb = Math.max(yb, y + (tops.length ? 24 * s : 0));
      put(L, hAlign(L, col), yb);
    });
  };

  // ------------------------------------------------------------ hero + text, by composition
  let heroScale = 0;
  const heroPlace = (s: number, x: number, y: number) => {
    heroScale = s;
    const sc = scaleLayer(hero!.layer, s);
    place(hero!, { ...sc, x: r1(x), y: r1(y) } as Layer);
    return sc;
  };
  const gapHero = 40 * sBase;
  if (mode === 'stack') {
    const colW = free.width;
    const s0 = columnScale(colW, 1.5 * Math.max(sBase, W2 / W));
    const natural = totalH(layoutAt(s0, colW), s0);
    let col: Rect = { ...free, y: free.y + reserved.top, height: free.height - reserved.top - reserved.bottom };
    if (hero) {
      const b = hero.box;
      const bottomAnchored = hero.edge === 'bottom' || (b.y + b.height / 2 > H / 2 && hero.edge !== 'top');
      const fullW = hero.edge === 'left' || hero.edge === 'right' ? W2 : W2 * 0.92;
      const naturalH = Math.min(fullW / b.width, 1.8 * Math.max(sBase, W2 / W)) * b.height;
      const heroH = Math.min(naturalH, H2 * 0.55, Math.max(H2 * 0.3, col.height - natural - gapHero));
      const s = heroH / b.height;
      const w = b.width * s;
      const x = hero.edge === 'left' ? 0 : hero.edge === 'right' ? W2 - w : (W2 - w) / 2 + ((b.x + b.width / 2) / W - 0.5) * (W2 - w) * 0.6;
      if (bottomAnchored) {
        const over = hero.edge === 'bottom' ? Math.max(0, (b.y + b.height - H) * s) : 0;
        const y = hero.edge === 'bottom' ? H2 - heroH + over : Math.min(col.y + col.height - heroH, H2 - heroH);
        heroPlace(s, x, y);
        col = { ...col, height: Math.max(col.height * 0.3, y - gapHero - col.y) };
      } else {
        const y = hero.edge === 'top' ? 0 : col.y;
        heroPlace(s, x, y);
        const top = Math.max(col.y, y + heroH + gapHero);
        col = { ...col, y: top, height: col.y + col.height - top };
      }
    }
    const f = fitColumn(s0, colW, col.height);
    if (!f.fits) notes.push('Le texte ne tient pas en entier : raccourcis-le ou réduis la photo.');
    stackIn(f.laid, f.s, col, false);
  } else if (mode === 'split') {
    let col: Rect = { ...free, y: free.y + reserved.top, height: free.height - reserved.top - reserved.bottom };
    if (hero) {
      const b = hero.box;
      const onLeft = b.x + b.width / 2 < W / 2;
      const colW = W2 * Math.min(0.5, Math.max(0.38, (area(b) / canvasArea) * 1.3));
      const tall = hero.edge === 'bottom' || hero.edge === 'top' ? 1 : 0.86;
      const s = Math.min(colW / b.width, (H2 * tall) / b.height);
      const w = b.width * s, h = b.height * s;
      const x = onLeft ? (hero.edge === 'left' ? 0 : W2 * 0.05) : W2 - w - (hero.edge === 'right' ? 0 : W2 * 0.05);
      const y = hero.edge === 'bottom' ? H2 - h + Math.max(0, (b.y + b.height - H) * s) : hero.edge === 'top' ? 0 : (H2 - h) / 2;
      heroPlace(s, x, y);
      col = onLeft ? { ...col, x: Math.max(free.x, x + w + gapHero), width: free.x + free.width - Math.max(free.x, x + w + gapHero) }
        : { ...col, width: Math.min(free.x + free.width, x - gapHero) - free.x };
      if (col.width < W2 * 0.34) col = { ...col, x: free.x, width: free.width * 0.55 };
    } else col = { ...col, x: free.x + free.width * 0.1, width: free.width * 0.8 };
    const s0 = columnScale(col.width, 1.6 * sBase);
    const f = fitColumn(s0, col.width, col.height, 0.55);
    if (!f.fits) notes.push('Le texte ne tient pas en entier dans la colonne : raccourcis-le.');
    stackIn(f.laid, f.s, col, true);
  } else {
    if (hero) {
      const b = hero.box;
      const s = sBase * Math.min(1.2, Math.max(1, Math.sqrt((W2 * H2) / (W * H)) / sBase));
      const w = b.width * s, h = b.height * s;
      const x = hero.edge === 'left' ? 0 : hero.edge === 'right' ? W2 - w : ((b.x + b.width / 2) / W) * W2 - w / 2;
      const y = hero.edge === 'bottom' ? H2 - h + Math.max(0, (b.y + b.height - H) * s) : hero.edge === 'top' ? 0 : ((b.y + b.height / 2) / H) * H2 - h / 2;
      heroPlace(s, x, y);
    }
    // Same layout: each block keeps its relative place, re-spaced vertically so nothing collides.
    const kx = free.width / src.width, ky = free.height / src.height;
    let s = Math.min(kx, ky) * Math.min(1.2, (Math.max(kx, ky) / Math.min(kx, ky)) ** 0.25);
    for (let attempt = 0; attempt < 10; attempt++) {
      const laid = layoutAt(s, free.width).map((L) => {
        const fx = (L.blk.box.x - src.x) / src.width, fxr = (L.blk.box.x + L.blk.box.width - src.x) / src.width;
        let x = fx < 0.15 ? free.x + fx * free.width : fxr > 0.85 ? free.x + fxr * free.width - L.bb.width
          : free.x + ((L.blk.box.x + L.blk.box.width / 2 - src.x) / src.width) * free.width - L.bb.width / 2;
        x = Math.max(free.x, Math.min(free.x + free.width - L.bb.width, x));
        const y = L.blk.anchor === 'bottom'
          ? free.y + free.height - ((src.y + src.height - L.blk.box.y - L.blk.box.height) / src.height) * free.height - L.bb.height
          : free.y + ((L.blk.box.y - src.y) / src.height) * free.height;
        return { ...L, x, y };
      });
      let cursor = free.y + reserved.top;
      for (const L of laid.filter((l) => l.blk.anchor !== 'bottom')) { L.y = Math.max(L.y, cursor); cursor = L.y + L.bb.height + 20 * s; }
      let floorY = free.y + free.height - reserved.bottom;
      for (const L of [...laid.filter((l) => l.blk.anchor === 'bottom')].reverse()) { L.y = Math.min(L.y, floorY - L.bb.height); floorY = L.y - 20 * s; }
      const ok = floorY + 20 * s >= cursor - 20 * s || attempt === 9;
      if (ok) { for (const L of laid) put(L, L.x, L.y); break; }
      s *= 0.93;
    }
  }

  // Decor that sits behind the hero (a halo, a podium) follows it.
  if (hero && heroScale) {
    const hb = hero.box, hp = placed.get(hero)!;
    for (const it of items.filter((i) => i.kind === 'panel')) {
      const inter = Math.max(0, Math.min(it.box.x + it.box.width, hb.x + hb.width) - Math.max(it.box.x, hb.x)) * Math.max(0, Math.min(it.box.y + it.box.height, hb.y + hb.height) - Math.max(it.box.y, hb.y));
      if (inter < 0.3 * area(it.box) || it.layer.type !== 'shape' || area(it.box) > 0.5 * canvasArea) continue;
      const sc = scaleLayer(it.layer, heroScale);
      place(it, { ...sc, x: r1(hp.x + (it.layer.x - hero.layer.x) * heroScale), y: r1(hp.y + (it.layer.y - hero.layer.y) * heroScale) } as Layer);
    }
  }

  // Same stacking order as the source.
  for (const it of items) { const l = placed.get(it); if (l) out.push(l); }
  for (const l of doc.layers) if (!l.visible) out.push(l);
  const bg = doc.canvas.background;
  notes.unshift(mode === 'stack' ? 'Format plus haut : photo et texte empilés.' : mode === 'split' ? 'Format plus large : photo d\'un côté, colonne de texte de l\'autre.' : 'Format proche : même mise en page, espacée pour le nouveau cadre.');
  return { canvas: { width: W2, height: H2, background: bg }, layers: out, mode, notes };
}
