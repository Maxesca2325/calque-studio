/**
 * Design rules from the great designers, turned into measurable checks for render_preview.
 * Sources and thresholds: the "Règles des grands designers pour Calque Studio" document
 * (Müller-Brockmann, Vignelli, Rand, Bass, Rams, Tschichold, Bringhurst, Albers, Swiss style,
 * Robin Williams, Tim Brown, rule of thirds, 60-30-10, Von Restorff, Butterick, WCAG, Gestalt, YouTube, MOO).
 *
 * Every rule here only adds issues; it never changes the existing checks of lint.ts.
 */
import type { Document, Layer, TextLayer } from './schema';
import type { TextLayout } from './text';
import type { CanvasPreset, Rect } from './presets';
import { paintColors, parseColor, type RGBA } from './color';
import { layerBounds } from './geometry';
import type { Issue } from './lint';
import { FONT_CLASS, isArabicFont, type Niche } from './niches';

type FlatLayer = Exclude<Layer, { type: 'group' }>;

export interface RuleDeps {
  layouts: Map<string, TextLayout>;
  /** Pixels of the whole rendered design inside `rect` (all layers), low resolution. Optional. */
  sampleAll?(rect: Rect): RGBA[];
  /** Natural pixel size of an image asset, or null if unknown. Optional. */
  imageSize?(src: string): { width: number; height: number } | null;
  /** How much finer the photo's detail is than the same photo halved then enlarged back (< 2.2 = soft). Optional. */
  imageSoftness?(src: string, crop: { x?: number; y?: number; width: number; height: number } | null): number | null;
  /** Tight box of the pixels a layer paints. Optional. */
  inkBox?(id: string): Rect | null;
  /** Share of each side of an image asset that is fully opaque (cut by the photo frame). Optional. */
  sourceEdges?(src: string): { top: number; bottom: number; left: number; right: number } | null;
  /** Straightness of each side of a layer's silhouette, rendered alone. Optional. */
  cutEdges?(id: string): import('./lint').CutEdges | null;
  /** The niche the agent declared (render_preview niche=…): its expectations override the generic thresholds. */
  niche?: Niche;
}

/** A layer that hides what is behind it: an opaque filled shape or a photo that is not a cut-out. */
const coversOpaque = (l: FlatLayer) => {
  if (l.opacity < 0.95) return false;
  if (l.type === 'shape') return !!l.fill && (l.fill.type !== 'solid' || parseColor(l.fill.color).a >= 0.95);
  if (l.type === 'image') return !l.originalSrc && !l.gradientFade;
  return false;
};
const area = (r: Rect) => Math.max(0, r.width) * Math.max(0, r.height);
const contains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

/** Hue (0-360), saturation (0-1), lightness (0-1). */
export function hsl({ r, g, b }: RGBA) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h *= 60;
  return { h, s, l };
}

/** A "strong" colour: not a grey, not near black or white, not transparent. */
const isStrong = (c: RGBA) => {
  if (c.a < 0.3) return false;
  const { s, l } = hsl(c);
  return s >= 0.25 && l > 0.1 && l < 0.92;
};
const hueDist = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

const CASELESS_SCRIPT = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;
const hasCaselessScript = (l: TextLayer) => CASELESS_SCRIPT.test(l.spans?.length ? l.spans.map((x) => x.text).join('') : l.text);
const isCaps = (l: TextLayer) => {
  if (hasCaselessScript(l)) return false;
  if (l.textTransform === 'uppercase') return true;
  const letters = l.text.replace(/[^\p{L}]/gu, '');
  return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
};

/** Groups numbers that sit within `tol` of each other; returns the group centers, sorted. */
function cluster(values: number[], tol: number): number[] {
  const s = [...values].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of s) {
    const g = groups[groups.length - 1];
    if (g && v - g[g.length - 1] <= tol) g.push(v); else groups.push([v]);
  }
  return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

export function designRules(
  doc: Document,
  preset: CanvasPreset,
  flat: FlatLayer[],
  texts: TextLayer[],
  rects: Map<string, Rect>,
  deps: RuleDeps,
): Issue[] {
  const issues: Issue[] = [];
  const W = doc.canvas.width;
  const H = doc.canvas.height;
  const canvasArea = W * H;
  const visible = flat.filter((l) => l.visible && l.opacity > 0.01);
  const size = (t: TextLayer) => deps.layouts.get(t.id)?.fontSize ?? t.fontSize;
  const lines = (t: TextLayer) => deps.layouts.get(t.id)?.lines ?? [];
  const display = (t: TextLayer) => size(t) >= (preset.displayFont ?? 2 * preset.minReadableFont);
  const reading = (t: TextLayer) => !display(t);
  /** Layers that cover most of the canvas act as a background (full-bleed photo, colour block). */
  const isBackdrop = (l: FlatLayer) => l.type !== 'text' && area(layerBounds(l)) >= 0.7 * canvasArea;
  /**
   * Layers whose box edge is not a visible edge: soft glows/halos (gradient or blurred shapes, light blend modes,
   * faint opacity) and cut-out products (the box is wider than the object). Aligning text to them means nothing.
   */
  const isDecor = (l: FlatLayer) => {
    if (l.type === 'image') return !!l.originalSrc || !!l.gradientFade;
    if (l.type !== 'shape') return false;
    const soft = (l.fill?.type === 'radial') || (l.fill?.type === 'linear' && !l.stroke)
      || (l.blur ?? 0) > 0 || l.opacity < 0.5 || (l.blendMode !== 'normal' && l.blendMode !== 'multiply');
    return soft && !(l.stroke && l.stroke.width > 0);
  };

  // ---------------------------------------------------------------- typography

  // Vignelli: few sizes. Tim Brown / Robin Williams: sizes that differ must differ clearly.
  if (texts.length >= 2) {
    const sizes = cluster(texts.map(size), 2).sort((a, b) => b - a);
    if (sizes.length > 4) issues.push({ severity: 'warning', code: 'too_many_sizes',
      message: `${sizes.length} tailles de texte différentes (${sizes.map((s) => Math.round(s)).join(', ')} px) : 4 au plus (Vignelli). Aligne les tailles proches sur une même valeur.` });
    for (let i = 0; i + 1 < sizes.length; i++) {
      const ratio = sizes[i] / sizes[i + 1];
      if (ratio < 1.2) {
        issues.push({ severity: 'warning', code: 'weak_type_scale',
          message: `Tailles trop proches : ${Math.round(sizes[i])} px et ${Math.round(sizes[i + 1])} px (rapport ${ratio.toFixed(2)}, vise ≥ 1,2). Soit la même taille, soit une vraie différence (échelle modulaire, Tim Brown).` });
        break;
      }
    }
  }

  for (const t of texts) {
    const ls = lines(t);
    const n = ls.length;
    const caps = isCaps(t);

    // Bringhurst: 45-75 characters per line for reading text.
    if (reading(t) && n >= 2) {
      const longest = Math.max(...ls.map((x) => Array.from(x.text).length));
      if (longest > 75) issues.push({ severity: 'warning', code: 'line_too_long', layerId: t.id,
        message: `Lignes de ${longest} caractères : 75 au plus pour un texte de lecture (Bringhurst, 45 à 75, 66 idéal). Réduis la largeur de la boîte ou passe en colonnes.` });
      const avg = ls.reduce((a, x) => a + Array.from(x.text).length, 0) / n;
      if (n >= 3 && avg < 20) issues.push({ severity: 'hint', code: 'line_too_short', layerId: t.id,
        message: `Lignes de ${Math.round(avg)} caractères en moyenne sur ${n} lignes : le texte se lit en hachant. Élargis la boîte.` });
    }

    // Line height: tight for display, open for reading text.
    if (n >= 2) {
      if (display(t) && (t.lineHeight < 0.85 || t.lineHeight > 1.2)) issues.push({ severity: 'warning', code: 'line_height', layerId: t.id,
        message: `Interligne ${t.lineHeight} sur un grand titre : vise 0,85 à 1,2 pour que les lignes restent un seul bloc.` });
      if (reading(t) && (t.lineHeight < 1.2 || t.lineHeight > 1.8)) issues.push({ severity: 'warning', code: 'line_height', layerId: t.id,
        message: `Interligne ${t.lineHeight} sur un texte de lecture : vise 1,2 à 1,8 (lineHeight).` });
    }

    // Butterick: caps only for less than one line, letterspaced 5-12%. No extra spacing on big lowercase.
    if (caps && reading(t) && n > 1) issues.push({ severity: 'warning', code: 'caps_long', layerId: t.id,
      message: `Texte de ${n} lignes tout en capitales : difficile à lire. Garde les capitales pour moins d'une ligne (titres courts, étiquettes).` });
    if (caps && reading(t) && t.letterSpacing < 0.05) issues.push({ severity: 'hint', code: 'caps_tracking', layerId: t.id,
      message: `Petites capitales serrées (letterSpacing ${t.letterSpacing} em) : ajoute 0,05 à 0,12 em.` });
    if (!caps && display(t) && t.letterSpacing > 0) issues.push({ severity: 'hint', code: 'display_tracking', layerId: t.id,
      message: `Grand titre en minuscules espacé (${t.letterSpacing} em) : à cette taille on resserre plutôt (0 à -0,02 em).` });

    // Tschichold / Swiss style: long text is set flush left, not centred.
    if (reading(t) && t.align === 'center' && n > 3) issues.push({ severity: 'hint', code: 'centered_body', layerId: t.id,
      message: `Texte de lecture centré sur ${n} lignes : aligne-le à gauche, l'œil retrouve plus vite le début des lignes.` });

    // Orphan: a single word alone on the last line of a title.
    if (display(t) && n >= 2) {
      const last = ls[n - 1].text.trim();
      if (last && !/\s/.test(last)) issues.push({ severity: 'hint', code: 'orphan_word', layerId: t.id,
        message: `Mot seul en dernière ligne (« ${last} ») : ajuste la largeur de la boîte ou coupe le titre avec "\\n" pour équilibrer les lignes.` });
    }
  }

  // Rams: as little design as possible. Total words on the canvas.
  if (preset.maxWordsTotal) {
    const words = texts.reduce((a, t) => a + t.text.trim().split(/\s+/).filter(Boolean).length, 0);
    if (words > preset.maxWordsTotal) issues.push({ severity: 'warning', code: 'too_many_words_total',
      message: `${words} mots en tout : pour ${preset.label}, vise ${preset.maxWordsTotal} au plus. Garde l'essentiel (Rams : moins, mais mieux).` });
  }

  // ---------------------------------------------------------------- grid and alignment (Müller-Brockmann)

  // A text only has the edge its alignment sets: the centre of a flush-left line moves with its length.
  type Edges = { id: string; left?: number; right?: number; center?: number };
  const edges: Edges[] = [];
  for (const t of texts) {
    const r = rects.get(t.id);
    if (!r || t.rotation || t.curve) continue;
    const e: Edges = { id: t.id };
    if (t.align === 'center') e.center = r.x + r.width / 2;
    if (t.align === 'left') e.left = r.x;
    if (t.align === 'right') e.right = r.x + r.width;
    edges.push(e);
  }
  for (const l of visible) {
    if (l.type === 'text' || l.rotation || isBackdrop(l) || isDecor(l)) continue;
    const b = layerBounds(l);
    if (area(b) <= 0) continue;
    edges.push({ id: l.id, left: b.x, right: b.x + b.width, center: b.x + b.width / 2 });
  }
  const reported = new Set<string>();
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i], b = edges[j];
      if (reported.has(b.id) || reported.has(a.id)) continue;
      const pairs: [string, number | undefined, number | undefined][] = [
        ['gauche', a.left, b.left], ['droit', a.right, b.right], ['centre', a.center, b.center],
      ];
      for (const [name, p, q] of pairs) {
        if (p === undefined || q === undefined) continue;
        const d = Math.abs(p - q);
        if (d > 1.5 && d <= 8) {
          issues.push({ severity: 'warning', code: 'near_alignment', layerId: b.id,
            message: `Presque aligné avec « ${a.id} » : bords ${name} décalés de ${Math.round(d)} px. Aligne-les exactement (align to safe_area, ou même x), un léger décalage paraît être une erreur.` });
          reported.add(b.id);
          break;
        }
      }
    }
  }
  const lefts = texts.filter((t) => t.align === 'left' && rects.has(t.id) && !t.rotation).map((t) => rects.get(t.id)!.x);
  const axes = cluster(lefts, 4);
  if (axes.length > 3) issues.push({ severity: 'warning', code: 'too_many_axes',
    message: `${axes.length} bords gauches différents pour les textes alignés à gauche : 3 au plus. Pose les blocs sur les mêmes colonnes de la grille.` });

  // Gestalt proximity: a heading must sit closer to its own text than to the block above.
  const stack = texts
    .map((t) => ({ t, r: rects.get(t.id) }))
    .filter((x): x is { t: TextLayer; r: Rect } => !!x.r && !x.t.rotation)
    .sort((a, b) => a.r.y - b.r.y);
  const overlapX = (a: Rect, b: Rect) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.3 * Math.min(a.width, b.width);
  for (let i = 1; i + 1 < stack.length; i++) {
    const prev = stack[i - 1], head = stack[i], body = stack[i + 1];
    if (!overlapX(prev.r, head.r) || !overlapX(head.r, body.r)) continue;
    if (size(head.t) < size(body.t) * 1.4) continue; // not a heading over a clearly smaller text
    // An eyebrow label (short, much smaller) above the heading belongs to it: not a previous block.
    if (size(prev.t) < size(head.t) * 0.6 && prev.t.text.trim().split(/\s+/).length <= 4) continue;
    const above = head.r.y - (prev.r.y + prev.r.height);
    const below = body.r.y - (head.r.y + head.r.height);
    if (above <= 0 || below <= 0) continue;
    if (below > above + 8) issues.push({ severity: 'warning', code: 'floating_heading', layerId: head.t.id,
      message: `« ${head.t.id} » est à ${Math.round(below)} px de son texte et à ${Math.round(above)} px du bloc du dessus : il flotte. Rapproche-le de son texte (proximité, Gestalt).` });
  }

  // ---------------------------------------------------------------- space (Tschichold, Vignelli)

  {
    const G = 60;
    const cw = W / G, ch = H / G;
    const filled = new Uint8Array(G * G);
    const boxes: Rect[] = [];
    for (const l of visible) {
      if (isBackdrop(l)) continue;
      const r = l.type === 'text' ? rects.get(l.id) : layerBounds(l);
      if (r) boxes.push(r);
    }
    for (const r of boxes) {
      const x0 = Math.max(0, Math.floor(r.x / cw)), x1 = Math.min(G, Math.ceil((r.x + r.width) / cw));
      const y0 = Math.max(0, Math.floor(r.y / ch)), y1 = Math.min(G, Math.ceil((r.y + r.height) / ch));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) filled[y * G + x] = 1;
    }
    const free = 1 - filled.reduce((a, v) => a + v, 0) / (G * G);
    const min = deps.niche?.expect.minWhitespace ?? preset.minWhitespace ?? 0.2;
    if (boxes.length >= 2 && free < min) issues.push({ severity: 'warning', code: 'no_whitespace',
      message: `${Math.round(free * 100)} % de surface libre : vise au moins ${Math.round(min * 100)} %. Le vide fait respirer le message (Tschichold, Vignelli) : retire un élément ou réduis-en un.` });
  }

  // ---------------------------------------------------------------- colour (Albers, 60-30-10, Von Restorff)

  const colorUses: { id: string; c: RGBA; area: number; ink?: boolean }[] = [];
  const addColor = (id: string, color: string | undefined, a: number, ink = false) => {
    if (!color) return;
    const c = parseColor(color);
    if (isStrong(c)) colorUses.push({ id, c, area: a, ink });
  };
  // A label or icon sitting on a filled button/badge/pill is that container's ink: its colour is chosen for
  // contrast with the container. It counts in the palette, never as a use of the accent colour.
  const containerOf = new Map<string, string>();
  {
    const order = new Map(visible.map((l, i) => [l.id, i] as const));
    const filled = visible.filter((l): l is Extract<FlatLayer, { type: 'shape' }> =>
      l.type === 'shape' && l.shape !== 'line' && !!l.fill && paintColors(l.fill).some((c) => c.a > 0.5) && !isBackdrop(l));
    for (const l of visible) {
      if (l.type !== 'text' && l.type !== 'icon') continue;
      const box = l.type === 'text' ? rects.get(l.id) : layerBounds(l);
      if (!box) continue;
      const host = filled
        .filter((f) => (order.get(f.id) ?? 0) < (order.get(l.id) ?? 0) && contains(layerBounds(f), box))
        .sort((a, b) => area(layerBounds(a)) - area(layerBounds(b)))[0];
      if (host) containerOf.set(l.id, host.id);
    }
  }
  for (const l of visible) {
    const a = area(l.type === 'text' ? rects.get(l.id) ?? layerBounds(l) : layerBounds(l));
    const ink = containerOf.has(l.id);
    if (l.type === 'text') {
      if (l.fill.type === 'solid') addColor(l.id, l.fill.color, a, ink);
      for (const sp of l.spans ?? []) addColor(l.id, sp.color, a / Math.max(1, l.spans!.length), ink);
      if (l.background) addColor(l.id, l.background.color, a);
    } else if (l.type === 'shape') {
      if (l.fill?.type === 'solid') addColor(l.id, l.fill.color, a);
      if (l.stroke) addColor(l.id, l.stroke.color, a * 0.1);
    } else if (l.type === 'icon') {
      addColor(l.id, l.color, a, ink);
    }
  }
  const familiesOf = (uses: typeof colorUses) => {
    const out: { h: number; ids: Set<string>; area: number; sat: number }[] = [];
    for (const u of uses) {
      const { h, s } = hsl(u.c);
      const f = out.find((x) => hueDist(x.h, h) <= 20);
      if (f) { f.ids.add(u.id); f.area += u.area; f.sat = Math.max(f.sat, s); }
      else out.push({ h, ids: new Set([u.id]), area: u.area, sat: s });
    }
    return out;
  };
  const families = familiesOf(colorUses);
  const accentFamilies = familiesOf(colorUses.filter((u) => !u.ink));
  const maxColors = deps.niche?.expect.maxColors ?? 4;
  if (families.length > maxColors) issues.push({ severity: 'warning', code: 'too_many_colors',
    message: `${families.length} couleurs franches différentes : ${maxColors} au plus${deps.niche ? ` pour la niche ${deps.niche.label}` : ''}. Reprends la palette de la marque (extract_palette) en 60 % / 30 % / 10 %.` });
  if (accentFamilies.length >= 2) {
    const accent = [...accentFamilies].sort((a, b) => a.area - b.area)[0];
    if (accent.ids.size > 2) issues.push({ severity: 'warning', code: 'too_many_accents',
      message: `La couleur d'accent est sur ${accent.ids.size} éléments (${[...accent.ids].join(', ')}) : garde-la pour 1 ou 2 au plus, sinon plus rien ne ressort (effet Von Restorff).` });
  }

  // 60-30-10 on the real pixels, only when photos do not dominate the design.
  if (deps.sampleAll) {
    const photoArea = visible.filter((l) => l.type === 'image').reduce((a, l) => a + area(layerBounds(l)), 0)
      + (doc.canvas.background.type === 'image' ? canvasArea : 0);
    if (photoArea < 0.3 * canvasArea) {
      const px = deps.sampleAll({ x: 0, y: 0, width: W, height: H });
      if (px.length >= 50) {
        const bins = new Map<number, number>();
        for (const p of px) {
          const k = (Math.round(p.r / 32) << 8) | (Math.round(p.g / 32) << 4) | Math.round(p.b / 32);
          bins.set(k, (bins.get(k) ?? 0) + 1);
        }
        const top = Math.max(...bins.values()) / px.length;
        if (top < 0.5) issues.push({ severity: 'hint', code: 'no_dominant_color',
          message: `Aucune couleur ne domine (la plus présente couvre ${Math.round(top * 100)} %) : vise environ 60 % pour la couleur dominante, 30 % secondaire, 10 % accent.` });
      }
    }
  }

  // ---------------------------------------------------------------- images (Bass, Rams, rule of thirds)

  const images = visible.filter((l): l is Extract<FlatLayer, { type: 'image' }> => l.type === 'image');
  const big = images.filter((l) => area(layerBounds(l)) > 0.15 * canvasArea && !isBackdrop(l));
  if (big.length > 1 && preset.id !== 'carousel') issues.push({ severity: 'hint', code: 'competing_images',
    message: `${big.length} grandes images se disputent l'œil (${big.map((l) => l.id).join(', ')}) : une seule image forte raconte mieux (Saul Bass).` });

  const toFill = images.filter((l) => l.fillIn);
  if (toFill.length) issues.push({ severity: 'hint', code: 'fill_in_photo',
    message: `${toFill.length} photo(s) à remplacer avant publication : ${toFill.map((l) => l.id).join(', ')}. Importe la photo du client (import_image) dans src et retire fillIn.` });

  if (deps.imageSize) {
    // Every photo shown on the canvas, the background image included (drawn "cover" over the whole canvas).
    const shown: { id?: string; src: string; w: number; h: number; fit: 'cover' | 'contain' | 'fill'; crop: { width: number; height: number } | null; soft: boolean }[] = images
      .filter((img) => !img.fillIn)
      .map((img) => ({ id: img.id, src: img.src, w: img.width, h: img.height, fit: img.fit, crop: img.crop,
        soft: !img.originalSrc && !(img.filters?.blur > 0) && !(img.blur && img.blur > 0) && area(layerBounds(img)) >= 0.2 * canvasArea }));
    const bgImg = doc.canvas.background.type === 'image' ? doc.canvas.background : null;
    if (bgImg) shown.push({ src: bgImg.src, w: W, h: H, fit: 'cover', crop: null, soft: !(bgImg.blur > 0) });
    for (const img of shown) {
      const nat = deps.imageSize(img.src);
      if (!nat || !nat.width || !nat.height) continue;
      const cw = nat.width * (img.crop?.width ?? 1), chh = nat.height * (img.crop?.height ?? 1);
      const k = img.fit === 'contain' ? Math.min(img.w / cw, img.h / chh) : Math.max(img.w / cw, img.h / chh);
      const what = img.id ? `le calque ${img.id}` : "l'image de fond";
      const shownPx = `${Math.round(cw * k)}×${Math.round(chh * k)} px`;
      if (preset.print) {
        const dpi = Math.round(300 / k);
        if (k > 1.5) issues.push({ severity: 'error', code: 'print_blurry', ...(img.id ? { layerId: img.id } : {}),
          message: `Photo floue à l'impression : ${what} est agrandi ${k.toFixed(2)}× (environ ${dpi} dpi, il en faut 300, 200 au strict minimum). Export bloqué : prends une photo plus grande (search_stock_photos, ou demande l'original au client) ou réduis le calque.` });
        else if (k > 1.05) issues.push({ severity: 'warning', code: 'print_low_dpi', ...(img.id ? { layerId: img.id } : {}),
          message: `Photo agrandie ${k.toFixed(2)}× : environ ${dpi} dpi à l'impression, il en faut 300. Prends une image plus grande ou réduis le calque.` });
      } else if (k >= 1.5) {
        issues.push({ severity: 'error', code: 'image_blurry', ...(img.id ? { layerId: img.id } : {}),
          message: `Image floue : ${what} est affiché en ${shownPx} alors que la photo ne fait que ${Math.round(cw)}×${Math.round(chh)} px (agrandie ${k.toFixed(2)}×). Export bloqué : prends une photo d'au moins ${Math.ceil(cw * k)} px de large (search_stock_photos, ou l'original du client) ou réduis le calque à ${Math.round(img.w / k * 1.2)} px de large au plus.` });
      } else if (k > 1.2) {
        issues.push({ severity: 'warning', code: 'image_upscaled', ...(img.id ? { layerId: img.id } : {}),
          message: `Image agrandie ${k.toFixed(2)}× au-delà de sa taille réelle (${nat.width}×${nat.height}) : elle sera un peu molle. Prends une image plus grande ou réduis légèrement le calque.` });
      }
      // A photo can have enough pixels and still be soft: an upscaled WhatsApp picture, a zoomed screenshot.
      if (img.soft && k <= 1.2 && deps.imageSoftness) {
        const r = deps.imageSoftness(img.src, img.crop);
        if (r !== null && r < 2.2) issues.push({ severity: 'warning', code: 'image_soft', ...(img.id ? { layerId: img.id } : {}),
          message: `${img.id ? `La photo ${img.id}` : "L'image de fond"} manque de netteté : ses détails ne sont pas plus fins qu'à la moitié de sa taille (photo déjà agrandie, compressée ou floue). Elle paraîtra molle à côté du texte net : prends l'original ou une autre photo.` });
      }
    }
  }

  const subjects = images.filter((l) => !!l.originalSrc);
  if (subjects.length === 1 && !deps.niche?.expect.central) {
    const s = deps.inkBox?.(subjects[0].id) ?? layerBounds(subjects[0]);
    if (s && area(s) > 0) {
      const cx = s.x + s.width / 2;
      const nearThird = Math.min(Math.abs(cx - W / 3), Math.abs(cx - (2 * W) / 3)) <= 0.08 * W;
      const centred = Math.abs(cx - W / 2) <= 0.05 * W;
      if (!nearThird && !centred) issues.push({ severity: 'hint', code: 'off_thirds', layerId: subjects[0].id,
        message: `Le sujet n'est ni sur une ligne des tiers (x ≈ ${Math.round(W / 3)} ou ${Math.round((2 * W) / 3)}) ni centré : place-le sur un tiers, le texte dans la zone calme de l'autre côté.` });
    }
  }

  // ---------------------------------------------------------------- agency rules (Max's Stak skills)

  // AI tics: decorative bars, gratuitous stars, system emoji, more than one "•" on the whole visual.
  {
    const all = texts.map((t) => (t.spans?.length ? t.spans.map((x) => x.text).join('') : t.text)).join('\n');
    const bullets = (all.match(/•/g) ?? []).length;
    const tics: string[] = [];
    if (bullets > 1) tics.push(`${bullets} séparateurs « • » (1 au plus sur tout le visuel)`);
    if (/[✦✧★☆✨]/u.test(all)) tics.push('étoile décorative');
    if (/\p{Extended_Pictographic}/u.test(all.replace(/[✦✧★☆✨©®™]/gu, ''))) tics.push('emoji système (utilise search_icons + add_icon)');
    for (const t of texts) {
      const raw = t.text.trim();
      if (/^[—–|_\-]{1,}$/.test(raw)) tics.push(`calque « ${t.id} » qui n'est qu'une barre décorative`);
      else if (/(^|\s)[—|]\s*\p{Lu}/u.test(raw) && /^[—|]/.test(raw)) tics.push(`barre « ${raw[0]} » devant le texte de « ${t.id} »`);
    }
    if (tics.length) issues.push({ severity: 'warning', code: 'ai_tics',
      message: `Tics IA à retirer : ${tics.join(' ; ')}.` });
  }

  // Cut-out that ends on a straight cut inside the canvas: the body of a portrait stops in mid-air, or sits flush on
  // the edge of a panel while spilling out of it on the sides (Stak: "aucun bord coupé droit flottant au milieu du
  // canevas : coller au bord, fondre via gradientFade ou remplacer").
  if (deps.cutEdges) {
    const order = flat.map((l) => l.id);
    for (const subj of images.filter((l) => !!l.originalSrc)) {
      const e = deps.cutEdges(subj.id);
      if (!e) continue;
      const above = visible.filter((l) => order.indexOf(l.id) > order.indexOf(subj.id) && l.id !== subj.id && coversOpaque(l));
      const { ink } = e;
      const sides: [string, number, Rect, boolean][] = [
        ['bas', e.bottom, { x: ink.x, y: ink.y + ink.height - 3, width: ink.width, height: 6 }, ink.y + ink.height >= H - 2],
        ['haut', e.top, { x: ink.x, y: ink.y - 3, width: ink.width, height: 6 }, ink.y <= 2],
        ['gauche', e.left, { x: ink.x - 3, y: ink.y, width: 6, height: ink.height }, ink.x <= 2],
        ['droit', e.right, { x: ink.x + ink.width - 3, y: ink.y, width: 6, height: ink.height }, ink.x + ink.width >= W - 2],
      ];
      for (const [name, share, line, atEdge] of sides) {
        const len = share * (name === 'bas' || name === 'haut' ? ink.width : ink.height);
        const dir = name === 'bas' ? 'bottom' : name === 'haut' ? 'top' : name === 'gauche' ? 'left' : 'right';
        const faded = subj.gradientFade?.direction === dir && (subj.gradientFade.intensity ?? 0) >= 60;
        if (share < 0.3 || len < Math.max(48, 0.05 * Math.min(W, H)) || atEdge || faded || subj.rotation % 360 !== 0) continue;
        // Was this side cut by the photo frame (or by a crop), or is it the subject's own straight outline (a box,
        // a bottle, a trophy base)? remove_background records the frame sides the subject touches; for older
        // cut-outs, a side that stays fully opaque in the asset was sliced.
        const srcSide = subj.flipX && (dir === 'left' || dir === 'right') ? (dir === 'left' ? 'right' : 'left') : dir;
        const cropped = !!subj.crop && (srcSide === 'top' ? subj.crop.y > 0.001 : srcSide === 'left' ? subj.crop.x > 0.001
          : srcSide === 'bottom' ? subj.crop.y + subj.crop.height < 0.999 : subj.crop.x + subj.crop.width < 0.999);
        const sliced = subj.subjectEdges ? subj.subjectEdges[srcSide] : (deps.sourceEdges?.(subj.src)?.[srcSide] ?? 0) >= 0.15;
        if (!sliced && !cropped) continue;
        const hidden = above.some((l) => contains(layerBounds(l), { x: line.x + 0.05 * line.width, y: line.y, width: 0.9 * line.width, height: line.height })
          || contains(layerBounds(l), { x: line.x, y: line.y + 0.05 * line.height, width: line.width, height: 0.9 * line.height }));
        if (hidden) continue;
        const where = name === 'bas' || name === 'haut' ? `y = ${Math.round(line.y + 3)}` : `x = ${Math.round(line.x + 3)}`;
        issues.push({ severity: 'warning', code: 'cutout_hard_edge', layerId: subj.id,
          message: `Le détourage « ${subj.id} » se termine par une coupe droite côté ${name} (${where}, ${Math.round(len)} px) au milieu du canevas : le sujet a l'air tranché et collé, ce n'est pas pro. Fais-le sortir franchement par le bord du canevas (agrandis ou descends la photo jusqu'au bord), fonds la coupe avec gradientFade {direction:"${name === 'bas' ? 'bottom' : name === 'haut' ? 'top' : name === 'gauche' ? 'left' : 'right'}"}, cache-la derrière un aplat opaque posé devant (bandeau, dock), ou garde la photo entière dans un cadre net sans détourage. Une ombre portée sur cette coupe la rend encore plus visible. Seule exception : la base plate d'un objet posé sur un sol visible.` });
      }
    }
  }

  // Fake shadow: a dark ellipse right under a cut-out subject. Use image.shadow or gradientFade.
  for (const subj of images.filter((l) => !!l.originalSrc)) {
    const sb = layerBounds(subj);
    for (const sh of visible) {
      if (sh.type !== 'shape' || sh.shape !== 'ellipse' || !sh.fill || sh.fill.type !== 'solid') continue;
      const c = parseColor(sh.fill.color);
      const { l: light } = hsl(c);
      const eb = layerBounds(sh);
      const squat = eb.height < eb.width * 0.45;
      const underFeet = eb.y + eb.height / 2 >= sb.y + sb.height * 0.75 && eb.x < sb.x + sb.width && eb.x + eb.width > sb.x;
      if (light < 0.45 && squat && underFeet) issues.push({ severity: 'warning', code: 'fake_shadow', layerId: sh.id,
        message: `Ellipse sombre sous le sujet détouré « ${subj.id} » : fausse ombre. Supprime-la et utilise image.shadow ou gradientFade.` });
    }
  }

  // Accidental tangency subject ↔ title: either ≥ 24 px of air or a frank overlap.
  for (const subj of images.filter((l) => !!l.originalSrc)) {
    const s = deps.inkBox?.(subj.id) ?? layerBounds(subj);
    if (!s) continue;
    for (const t of texts.filter(display)) {
      const r = rects.get(t.id);
      if (!r) continue;
      const dx = Math.max(0, Math.max(s.x, r.x) - Math.min(s.x + s.width, r.x + r.width));
      const dy = Math.max(0, Math.max(s.y, r.y) - Math.min(s.y + s.height, r.y + r.height));
      const gap = Math.max(dx, dy);
      const touching = dx === 0 && dy === 0;
      if (!touching && gap > 0 && gap < 24) issues.push({ severity: 'warning', code: 'subject_tangent', layerId: t.id,
        message: `Le titre « ${t.id} » frôle le sujet « ${subj.id} » à ${Math.round(gap)} px : laisse au moins 24 px d'air, ou assume un vrai effet magazine (titre derrière le sujet, chevauchement franc).` });
    }
  }

  // Capital accents need air above them; contact pills hold on one line.
  const pillRe = /(\+?\d[\d\s().-]{6,}\d)|whatsapp|tél|tel\b|appel/i;
  for (const t of texts) {
    const r = rects.get(t.id);
    if (!r) continue;
    const shown = t.textTransform === 'uppercase' ? t.text.toUpperCase() : t.text;
    if (/[ÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]/.test(shown)) {
      for (const o of visible) {
        if (o.id === t.id || isBackdrop(o)) continue;
        const b = o.type === 'text' ? rects.get(o.id) : layerBounds(o);
        if (!b) continue;
        const above = r.y - (b.y + b.height);
        const overlapsX = Math.min(r.x + r.width, b.x + b.width) - Math.max(r.x, b.x) > 0;
        if (overlapsX && above >= 0 && above < 16) {
          issues.push({ severity: 'warning', code: 'accent_clearance', layerId: t.id,
            message: `Capitales accentuées (É, È, À…) à ${Math.round(above)} px de « ${o.id} » au-dessus : laisse au moins 16 px d'air pour les accents.` });
          break;
        }
      }
    }
    const isPill = !!t.background || /whatsapp|tél|tel\b/i.test(t.text);
    if (isPill && pillRe.test(t.text) && lines(t).length > 1 && !t.text.includes('\n')) issues.push({ severity: 'warning', code: 'pill_wrapped', layerId: t.id,
      message: `La pilule contact « ${t.id} » passe sur ${lines(t).length} lignes : elle doit tenir sur une seule ligne (élargis la boîte ou raccourcis le texte).` });
  }

  // YouTube thumbnail photo lock and subject size.
  if (preset.id === 'youtube_thumbnail' && visible.length) {
    const hasPhoto = images.length > 0 || doc.canvas.background.type === 'image';
    if (!hasPhoto) issues.push({ severity: 'warning', code: 'thumb_no_photo',
      message: 'Miniature sans aucune photo : une miniature repose sur un vrai choc photographique (search_stock_photos → import_image → remove_background).' });
    const cut = images.filter((l) => !!l.originalSrc);
    if (cut.length) {
      const h = Math.max(...cut.map((l) => (deps.inkBox?.(l.id) ?? layerBounds(l)).height));
      if (h < 0.5 * H) issues.push({ severity: 'hint', code: 'thumb_subject_small',
        message: `Le sujet occupe ${Math.round((h / H) * 100)} % de la hauteur : vise 65 à 75 % pour qu'il se lise sur mobile.` });
    }
  }

  // Pure logo: transparent background, no pure black/white as the main colour.
  if (preset.id === 'logo') {
    const bg = doc.canvas.background;
    const opaque = bg.type === 'image' || (bg.type === 'solid' && parseColor(bg.color).a > 0.01) || bg.type === 'linear' || bg.type === 'radial';
    if (opaque) issues.push({ severity: 'hint', code: 'logo_background',
      message: 'Logo sur fond opaque : pour un logo pur, mets le canevas en transparent (rgba(0, 0, 0, 0)), sauf avatar, icône d\'app ou bannière demandés.' });
  }

  // ---------------------------------------------------------------- niche (references of each niche, niches.ts)

  const niche = deps.niche;
  if (niche) {
    const e = niche.expect;
    const title = [...texts].sort((a, b) => size(b) - size(a))[0];
    if (title && e.titleClasses) {
      const cls = FONT_CLASS[title.fontFamily];
      const rtlTitle = hasCaselessScript(title) || isArabicFont(title.fontFamily);
      if (cls && !rtlTitle && !e.titleClasses.includes(cls)) issues.push({ severity: 'warning', code: 'niche_title_font', layerId: title.id,
        message: `Titre en ${title.fontFamily} (${cls}) : pour la niche ${niche.label}, prends une police ${e.titleClasses.join(' ou ')} (voir get_design_guidelines niche="${niche.id}").` });
    }
    const styleName = niche.activeStyle ? ` (style « ${niche.activeStyle.name} »)` : '';
    if (title && e.titleCase && size(title) >= 40 && !hasCaselessScript(title)) {
      const caps = isCaps(title);
      if (e.titleCase === 'caps' && !caps) issues.push({ severity: 'warning', code: 'niche_title_case', layerId: title.id,
        message: `Titre en casse mixte : ${niche.label}${styleName} se compose en capitales (affiche de combat, matchday, gig poster). Mets textTransform "uppercase" et une police condensée.` });
      if (e.titleCase === 'mixed' && caps) issues.push({ severity: 'warning', code: 'niche_title_case', layerId: title.id,
        message: `Titre en capitales : ${niche.label}${styleName} se compose en casse mixte, plus calme et plus lisible. Garde les capitales pour les petits libellés.` });
    }
    if (e.photo || e.minImageShare !== undefined) {
      const canvasArea = W * H;
      const bgImage = doc.canvas.background.type === 'image';
      const shares = images.map((l) => {
        const b = layerBounds(l);
        const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(W, b.x + b.width), y1 = Math.min(H, b.y + b.height);
        const box = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
        const ink = l.originalSrc ? deps.inkBox?.(l.id) : null;
        return { l, share: (ink ? Math.min(box, area(ink)) : box) / canvasArea };
      }).sort((a, b) => b.share - a.share);
      const main = shares[0];
      const mainShare = bgImage ? 1 : main?.share ?? 0;
      if (e.minImageShare !== undefined && mainShare < e.minImageShare) issues.push({ severity: 'warning', code: 'niche_image_share', layerId: main?.l.id,
        message: `L'image principale couvre ${Math.round(mainShare * 100)} % du canevas : ${niche.label}${styleName} demande au moins ${Math.round(e.minImageShare * 100)} %. Agrandis la photo ou le produit (c'est elle qui vend), retire du texte.` });
      if (e.photo) {
        const fullBleed = bgImage || shares.some((x) => !x.l.originalSrc && x.share >= 0.6);
        const cutout = images.some((l) => !!l.originalSrc && (shares.find((x) => x.l === l)?.share ?? 0) >= 0.08);
        const framed = shares.some((x) => !x.l.originalSrc && x.share >= 0.08 && x.share < 0.85);
        const ok = e.photo === 'full_bleed' ? fullBleed
          : e.photo === 'cutout' ? cutout
          : e.photo === 'framed' ? framed && !cutout
          : mainShare < 0.15;
        const want = { full_bleed: 'une photo plein cadre (bord à bord, 60 % du canevas ou plus, ou une image de fond)', cutout: 'un sujet détouré grand format (remove_background), qui sort par un bord du canevas', framed: 'une photo cadrée dans un rectangle net (sans détourage), alignée sur la grille', none: 'aucune photo : la typographie fait l\'image' }[e.photo];
        if (!ok) issues.push({ severity: 'warning', code: 'niche_photo', layerId: main?.l.id,
          message: `Traitement photo hors style : ${niche.label}${styleName} demande ${want}. Change le traitement ou déclare un autre style de la niche (get_design_guidelines niche="${niche.id}").` });
      }
    }
    if (e.calm) {
      for (const t of texts) {
        const loud = [t.glow && 'lueur', t.extrude && '3D', t.material3d && 'matière 3D'].filter(Boolean);
        if (loud.length) issues.push({ severity: 'warning', code: 'niche_effects', layerId: t.id,
          message: `Effet ${loud.join(', ')} sur « ${t.id} » : la niche ${niche.label} demande un rendu calme, sans lueur ni 3D.` });
      }
    }
    if (e.background && deps.sampleAll) {
      const px = deps.sampleAll({ x: 0, y: 0, width: W, height: H }).map((p) => hsl(p).l).sort((a, b) => a - b);
      if (px.length) {
        const median = px[Math.floor(px.length / 2)];
        if (e.background === 'light' && median < 0.6) issues.push({ severity: 'warning', code: 'niche_background',
          message: `Visuel globalement sombre (luminosité médiane ${Math.round(median * 100)} %) : la niche ${niche.label} se fait sur fond clair.` });
        if (e.background === 'dark' && median > 0.45) issues.push({ severity: 'warning', code: 'niche_background',
          message: `Visuel globalement clair (luminosité médiane ${Math.round(median * 100)} %) : la niche ${niche.label} se fait sur fond sombre ou contrasté.` });
      }
    }
    if (e.forbidWarmBeige) {
      const fills: string[] = [];
      const bg = doc.canvas.background;
      if (bg.type === 'solid') fills.push(bg.color);
      for (const l of visible) if (isBackdrop(l) && l.type === 'shape' && l.fill?.type === 'solid') fills.push(l.fill.color);
      const beige = fills.find((c) => { const { h, s, l } = hsl(parseColor(c)); return h >= 20 && h <= 50 && s >= 0.12 && l >= 0.78 && l <= 0.96; });
      if (beige) issues.push({ severity: 'warning', code: 'niche_warm_beige',
        message: `Fond beige/crème chaud (${beige}) : interdit pour ${niche.label}. Prends un blanc pur #FFFFFF, un gris froid #F4F7FB ou un graphite #12151C.` });
    }
  }

  // ---------------------------------------------------------------- print (MOO guidelines)

  if (preset.print) {
    for (const l of visible) {
      const sw = l.type === 'shape' || l.type === 'image' ? l.stroke?.width ?? 0 : 0;
      if (sw > 0 && sw < 2) issues.push({ severity: 'warning', code: 'print_hairline', layerId: l.id,
        message: `Contour de ${sw} px : moins de 0,5 pt à 300 dpi, il risque de disparaître à l'impression. Mets 2 px au moins.` });
    }
    if (deps.sampleAll) {
      const band = Math.max(2, Math.round(Math.min(W, H) * 0.004));
      const inset = Math.round(Math.min(W, H) * 0.03);
      const isBlank = (c: RGBA) => c.a < 0.1 || (c.r > 245 && c.g > 245 && c.b > 245);
      const sides: [string, Rect, Rect][] = [
        ['haut', { x: 0, y: 0, width: W, height: band }, { x: 0, y: inset, width: W, height: band }],
        ['bas', { x: 0, y: H - band, width: W, height: band }, { x: 0, y: H - inset - band, width: W, height: band }],
        ['gauche', { x: 0, y: 0, width: band, height: H }, { x: inset, y: 0, width: band, height: H }],
        ['droit', { x: W - band, y: 0, width: band, height: H }, { x: W - inset - band, y: 0, width: band, height: H }],
      ];
      const short: string[] = [];
      for (const [name, edge, inner] of sides) {
        const e = deps.sampleAll(edge), i = deps.sampleAll(inner);
        if (!e.length || !i.length) continue;
        const blankEdge = e.filter(isBlank).length / e.length;
        const blankInner = i.filter(isBlank).length / i.length;
        if (blankEdge > 0.5 && blankInner < 0.2) short.push(name);
      }
      if (short.length) issues.push({ severity: 'error', code: 'print_bleed',
        message: `Le fond s'arrête avant le bord (${short.join(', ')}) : un filet blanc apparaîtra à la coupe. Étends le fond ou l'image jusqu'au bord du canevas.` });
    }
  }

  return issues;
}
