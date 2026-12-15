import type { Document, Layer, Paint, TextLayer } from './schema';
import { isEmptyPath } from './path';

type FlatLayer = Exclude<Layer, { type: 'group' }>;
import type { TextLayout } from './text';
import { getCanvasPreset, genericPreset, type Rect } from './presets';
import { contrastRatio, paintColors, parseColor, type RGBA } from './color';
import { intersection, layerBounds } from './geometry';
import { textContentRect, flattenLayers } from './render';
import { designRules } from './rules';
import { antiSlop } from './antislop';

export type Severity = 'error' | 'warning' | 'hint';

export interface Issue {
  severity: Severity;
  code: string;
  layerId?: string;
  message: string;
}

/** Straightness of each side of a layer's silhouette (share of the side that is opaque), and its opaque box. */
export interface CutEdges { ink: Rect; top: number; bottom: number; left: number; right: number }

export interface LintDeps {
  layouts: Map<string, TextLayout>;
  /** Colors of the composited design behind `rect`, rendered without layer `id`. */
  sampleBehind(id: string, rect: Rect): RGBA[];
  knownFonts: Map<string, number[]>;
  /** How many pixels the layer changes over what is stacked below it (low resolution). Optional: skipped if absent. */
  drawnPixels?(id: string): number;
  /** Tight bounding box of the opaque pixels a layer actually paints (canvas coords), or null. Optional. */
  inkBox?(id: string): Rect | null;
  /** Pixels of the whole rendered design inside a rect (all layers). Optional: pixel-based design rules skipped if absent. */
  sampleAll?(rect: Rect): RGBA[];
  /** Natural size of an image asset. Optional: image resolution rules skipped if absent. */
  imageSize?(src: string): { width: number; height: number } | null;
  /** Sharpness of a photo against itself halved then enlarged back (< 2.2 = soft). Optional. */
  imageSoftness?(src: string, crop: { x?: number; y?: number; width: number; height: number } | null): number | null;
  /** Share of each side of an image asset that is fully opaque (cut by the photo frame). Optional. */
  sourceEdges?(src: string): { top: number; bottom: number; left: number; right: number } | null;
  /** Straightness of each side of a layer's silhouette, rendered alone. Optional. */
  cutEdges?(id: string): CutEdges | null;
  /** Niche declared by the agent: niche-specific checks and thresholds. Optional. */
  niche?: import('./niches').Niche;
}

const rectContains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;
const area = (r: Rect) => Math.max(0, r.width) * Math.max(0, r.height);

const invisiblePaint = (p: Paint | null) => !p || paintColors(p).every((c) => c.a <= 0.01);
const inkless = (color: string) => parseColor(color).a <= 0.01;

/**
 * Why a visible layer would not show at all, or null. Reasons are cheap checks first (opacity, empty shape,
 * empty path, off canvas); the pixel test (draws nothing over what is below it) runs only when they pass.
 */
function invisibility(l: FlatLayer, W: number, H: number, deps: LintDeps): string | null {
  if (l.opacity <= 0.01) return `opacité ${l.opacity} : le calque ne se voit pas.`;
  if (!(l.width > 0) || !(l.height > 0)) return 'largeur ou hauteur nulle.';
  if (l.type === 'shape') {
    if (l.shape === 'path' && (!l.d || isEmptyPath(l.d))) return 'tracé "d" vide : rien à dessiner.';
    const stroked = !!l.stroke && l.stroke.width > 0 && !inkless(l.stroke.color);
    if (l.shape !== 'line' && invisiblePaint(l.fill) && !stroked && !(l.pattern && l.pattern.opacity > 0.01)) return 'forme sans remplissage ni contour visible (fill null ou transparent, stroke absent).';
  }
  const b = layerBounds(l);
  if (b.x + b.width <= 0 || b.y + b.height <= 0 || b.x >= W || b.y >= H) return 'entièrement hors du canevas.';
  // A grain or paper texture is meant to be barely visible: its pixel change is too subtle to count.
  const subtleTexture = l.type === 'shape' && !!l.pattern && (l.pattern.kind === 'noise' || l.pattern.kind === 'paper') && invisiblePaint(l.fill);
  if (l.type !== 'text' && !subtleTexture && deps.drawnPixels && deps.drawnPixels(l.id) === 0) {
    return 'ne change aucun pixel : même couleur que ce qui est dessous, ou transparent.';
  }
  return null;
}

const pct = (values: number[], p: number) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

/**
 * Legibility of a text over `behind`: the best of fill/background, and — when the outline
 * is thick enough to read as a separator — fill/outline and outline/background.
 */
function legibility(l: TextLayer, size: number, behind: RGBA[]): { ratio: number; via: string } {
  const fills = paintColors(l.fill);
  const vsBehind = (c: RGBA) => pct(behind.map((b) => contrastRatio(c, b)), 0.15);
  const candidates: { ratio: number; via: string }[] = [
    { ratio: Math.min(...fills.map(vsBehind)), via: 'remplissage vs fond' },
  ];
  const outer = l.strokes[l.strokes.length - 1];
  const total = l.strokes.reduce((a, s) => a + s.width, 0);
  if (outer && total >= Math.max(2, size * 0.035)) {
    const o = parseColor(outer.color);
    candidates.push({ ratio: Math.min(...fills.map((f) => contrastRatio(f, o))), via: 'remplissage vs contour' });
    candidates.push({ ratio: vsBehind(o), via: 'contour vs fond' });
  }
  return candidates.reduce((a, b) => (b.ratio > a.ratio ? b : a));
}

export function lintDocument(doc: Document, deps: LintDeps): Issue[] {
  const issues: Issue[] = [];
  const preset = getCanvasPreset(doc.preset) ?? genericPreset(doc.canvas.width, doc.canvas.height);
  const W = doc.canvas.width;
  const H = doc.canvas.height;
  const flat = flattenLayers(doc.layers);
  const texts = flat.filter((l): l is TextLayer => l.type === 'text' && l.visible && l.text.trim() !== '');
  const rects = new Map<string, Rect>();

  for (const l of texts) {
    const lay = deps.layouts.get(l.id);
    if (!lay) continue;
    const r = textContentRect(l, lay);
    rects.set(l.id, r);

    const weights = deps.knownFonts.get(l.fontFamily);
    if (!weights) {
      issues.push({ severity: 'error', code: 'unknown_font', layerId: l.id,
        message: `Police "${l.fontFamily}" absente du catalogue (list_fonts). Le rendu utilisera une police de secours.` });
    } else if (!weights.includes(l.fontWeight)) {
      issues.push({ severity: 'warning', code: 'font_weight', layerId: l.id,
        message: `Graisse ${l.fontWeight} indisponible pour ${l.fontFamily} (disponibles : ${weights.join(', ')}).` });
    }

    if (lay.overflows) {
      issues.push({ severity: 'error', code: 'text_overflow', layerId: l.id,
        message: `Le texte déborde de sa boîte (${Math.round(lay.contentWidth)}×${Math.round(lay.contentHeight)} pour ${l.width}×${l.height}) même à ${lay.fontSize}px. Agrandis la boîte, réduis minFontSize ou raccourcis le texte.` });
    } else if (lay.shrunk) {
      issues.push({ severity: 'hint', code: 'text_shrunk', layerId: l.id,
        message: `Taille réduite automatiquement de ${l.fontSize}px à ${lay.fontSize}px pour tenir dans la boîte.` });
    }

    if (r.x < 0 || r.y < 0 || r.x + r.width > W || r.y + r.height > H) {
      issues.push({ severity: 'error', code: 'out_of_canvas', layerId: l.id, message: 'Le texte sort du canevas : il sera coupé.' });
    } else {
      const m = preset.margin;
      const tooClose = r.x < m - 1 || r.y < m - 1 || r.x + r.width > W - m + 1 || r.y + r.height > H - m + 1;
      if (tooClose) issues.push({ severity: 'warning', code: 'margin', layerId: l.id,
        message: `Texte à moins de ${m}px du bord (marge de sécurité du format ${preset.label}).` });
    }

    for (const z of preset.unsafe) {
      if (intersection(r, z)) issues.push({ severity: 'error', code: 'unsafe_zone', layerId: l.id,
        message: `Le texte passe sous « ${z.label} » (zone x${z.x} y${z.y} ${z.width}×${z.height}) : il sera masqué par l'interface.` });
    }

    if (lay.fontSize < preset.minReadableFont) {
      issues.push({ severity: 'warning', code: 'text_too_small', layerId: l.id,
        message: `${lay.fontSize}px est trop petit pour ${preset.label} (minimum lisible ≈ ${preset.minReadableFont}px).` });
    }

    const words = l.text.trim().split(/\s+/).length;
    if (preset.maxWordsPerText && words > preset.maxWordsPerText) {
      issues.push({ severity: 'warning', code: 'too_many_words', layerId: l.id,
        message: `${words} mots : pour ${preset.label}, vise ≤ ${preset.maxWordsPerText - 1} mots par texte.` });
    }

    if (r.width > 0 && r.height > 0) {
      const behind = l.background ? [parseColor(l.background.color)] : deps.sampleBehind(l.id, r);
      if (behind.length) {
        const { ratio, via } = legibility(l, lay.fontSize, behind);
        const large = lay.fontSize >= 24 || (lay.fontSize >= 18.66 && l.fontWeight >= 700);
        const need = large ? 3 : 4.5;
        if (ratio < need) {
          issues.push({ severity: 'error', code: 'low_contrast', layerId: l.id,
            message: `Contraste ${ratio.toFixed(2)}:1 (meilleur : ${via}) < ${need}:1. Ajoute un contour sombre/clair, une ombre, un bandeau, ou change la couleur.` });
        }
      }
    }
  }

  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = rects.get(texts[i].id);
      const b = rects.get(texts[j].id);
      if (!a || !b) continue;
      const o = intersection(a, b);
      if (o && o.width * o.height > 0.1 * Math.min(a.width * a.height, b.width * b.height)) {
        issues.push({ severity: 'warning', code: 'text_overlap', layerId: texts[j].id,
          message: `Chevauche le texte "${texts[i].id}".` });
      }
    }
  }

  // Hidden text: a later opaque photo or filled shape drawn over words. The luxury test missed this
  // because text_over_subject only checks text on top of a cut-out, not a full photo moved in front.
  // Conservative on purpose: normal blend, near-opaque, unrotated rectangle-like cover only.
  const opaqueCover = (l: FlatLayer) => {
    if (!l.visible || l.opacity < 0.95 || l.blendMode !== 'normal' || (l.rotation % 360) !== 0) return false;
    if (l.type === 'image') return !l.originalSrc && !l.gradientFade && !l.paintMask && (!l.mask || l.mask === 'none');
    if (l.type === 'shape') return l.shape !== 'line' && !!l.fill && paintColors(l.fill).every((c) => c.a >= 0.95);
    return false;
  };
  for (const t of texts) {
    const r = rects.get(t.id);
    if (!r || area(r) <= 0) continue;
    const ti = flat.indexOf(t);
    let worst: { id: string; share: number } | null = null;
    for (let i = ti + 1; i < flat.length; i++) {
      const cover = flat[i];
      if (!opaqueCover(cover)) continue;
      const o = intersection(r, layerBounds(cover));
      if (!o) continue;
      const share = area(o) / area(r);
      if (!worst || share > worst.share) worst = { id: cover.id, share };
    }
    if (worst && worst.share >= 0.35) {
      issues.push({ severity: worst.share >= 0.9 ? 'error' : 'warning', code: 'text_covered', layerId: t.id,
        message: `Le texte « ${t.id} » est recouvert à ${Math.round(worst.share * 100)} % par « ${worst.id} » posé devant lui : il est caché ou illisible. Remets le texte devant, déplace la photo/forme, ou réduis le recouvrement.` });
    }
  }

  // Vignelli: few typefaces. Spans count too. 3 families = warning, 4 or more = error.
  const families = new Set(texts.flatMap((t) => [t.fontFamily, ...(t.spans ?? []).map((s) => s.fontFamily).filter((f): f is string => !!f)]));
  if (families.size > 3) issues.push({ severity: 'error', code: 'too_many_fonts',
    message: `${families.size} familles de polices (${[...families].join(', ')}) : 2 conseillées, 3 au plus (Vignelli). La hiérarchie vient de la taille et de la graisse.` });
  else if (families.size === 3) issues.push({ severity: 'warning', code: 'too_many_fonts',
    message: `3 familles de polices (${[...families].join(', ')}) : 2 suffisent presque toujours (une d'affichage, une neutre).` });

  // Rand, Bass: one dominant element. Headline ≥ 2× the next text.
  if (texts.length >= 2) {
    const sizes = texts.map((t) => deps.layouts.get(t.id)?.fontSize ?? t.fontSize).sort((a, b) => b - a);
    const ratio = sizes[0] / sizes[1];
    if (ratio < 2) issues.push({ severity: ratio < 1.5 ? 'warning' : 'hint', code: 'weak_hierarchy',
      message: `Hiérarchie faible : le texte principal (${sizes[0]}px) n'est que ${ratio.toFixed(2)}× plus grand que le suivant (${sizes[1]}px). Un seul élément dominant, au moins 2× (Rand, Bass).` });
  }

  // Collision detector (the AI's "eyes"): real ink boxes of the visible layers, so the AI can move things
  // mathematically instead of eyeballing a preview. Text/text is handled above (text_overlap).

  // Text over a cut-out subject (face / product): the title must sit in a free zone, not on the subject.
  const subjects = flat.filter((l): l is Extract<FlatLayer, { type: 'image' }> => l.type === 'image' && l.visible && !!l.originalSrc);
  for (const img of subjects) {
    const subj = deps.inkBox?.(img.id) ?? layerBounds(img);
    if (!subj || area(subj) <= 0) continue;
    const imgIdx = flat.indexOf(img);
    for (const t of texts) {
      if (flat.indexOf(t) < imgIdx) continue; // only text drawn ON TOP of the subject
      const r = rects.get(t.id);
      if (!r) continue;
      const o = intersection(r, subj);
      if (o && area(o) > 0.12 * area(r)) {
        issues.push({ severity: 'warning', code: 'text_over_subject', layerId: t.id,
          message: `Le texte recouvre le sujet détouré « ${img.id} » (visage/produit). Place-le dans une zone libre (analyze_image donne les zones calmes).` });
      }
    }
  }

  // Text covering an icon (clock, phone, WhatsApp…), whichever is on top: an icon carries information,
  // a word over it hides both. The icon's real ink is used when available (icons are drawn "contain").
  const icons = flat.filter((l): l is Extract<FlatLayer, { type: 'icon' }> => l.type === 'icon' && l.visible && l.opacity > 0.01);
  for (const ic of icons) {
    const ib = deps.inkBox?.(ic.id) ?? layerBounds(ic);
    if (!ib || area(ib) <= 0) continue;
    for (const t of texts) {
      const r = rects.get(t.id);
      if (!r) continue;
      if (area(ib) > 4 * area(r)) continue; // a big watermark icon behind a word is a deliberate backdrop
      const o = intersection(r, ib);
      if (o && area(o) > 0.1 * area(ib)) {
        issues.push({ severity: 'warning', code: 'text_over_icon', layerId: t.id,
          message: `Le texte couvre l'icône « ${ic.id} » (${Math.round((100 * area(o)) / area(ib))} % de l'icône). Décale le texte (≥ 16 px après l'icône) ou mets les deux dans un groupe Auto-Layout row avec un gap.` });
      }
    }
  }

  // Text crossing the border of a frame (a shape with a visible stroke and no visible fill): it should sit
  // inside the frame or outside it, not straddling the line.
  const frames = flat.filter((l): l is Extract<FlatLayer, { type: 'shape' }> =>
    l.type === 'shape' && l.visible && l.shape !== 'line' && !!l.stroke && l.stroke.width > 0 && !inkless(l.stroke.color) && invisiblePaint(l.fill));
  for (const f of frames) {
    const b = layerBounds(f);
    const sw = f.stroke!.width;
    const inset: Rect = { x: b.x + sw, y: b.y + sw, width: Math.max(0, b.width - 2 * sw), height: Math.max(0, b.height - 2 * sw) };
    for (const t of texts) {
      const r = rects.get(t.id);
      if (!r) continue;
      const o = intersection(r, b);
      if (o && area(o) > 0.02 * area(r) && !rectContains(inset, r)) {
        issues.push({ severity: 'warning', code: 'text_on_border', layerId: t.id,
          message: `Le texte chevauche la bordure du cadre « ${f.id} ». Rentre-le dans le cadre (marge ≥ ${Math.ceil(sw)}px) ou sors-le complètement.` });
      }
    }
  }

  // Elements unintentionally cut off by the canvas edge (partly in, partly out). Text has its own out_of_canvas.
  for (const l of flat) {
    if (!l.visible || l.type === 'text') continue;
    const b = layerBounds(l); // the drawn box, not the canvas-clamped ink box
    if (area(b) <= 0) continue;
    const fullyIn = b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= W + 0.5 && b.y + b.height <= H + 0.5;
    const fullyOut = b.x + b.width <= 0 || b.y + b.height <= 0 || b.x >= W || b.y >= H;
    if (!fullyIn && !fullyOut) {
      issues.push({ severity: 'warning', code: 'clipped', layerId: l.id,
        message: `« ${l.id} » dépasse du canevas : une partie sera rognée. Repositionne-le ou réduis sa taille.` });
    }
  }

  // Invisible layers, group children included. A clip group's first child with no fill and no stroke is a
  // deliberate invisible mask: never reported.
  const masks = new Set<string>();
  for (const l of doc.layers) {
    const m = l.type === 'group' ? l.children[0] : null;
    if (l.type === 'group' && l.clip && l.children.length >= 2 && m?.type === 'shape' && m.shape !== 'line' && m.fill === null && m.stroke === null) masks.add(m.id);
  }
  for (const l of doc.layers) {
    if (!l.visible) continue;
    if (l.type === 'group' && l.opacity <= 0.01) {
      issues.push({ severity: 'error', code: 'invisible_layer', layerId: l.id, message: `Groupe invisible : opacité ${l.opacity}.` });
    }
  }
  for (const l of flattenLayers(doc.layers)) {
    if (!l.visible || masks.has(l.id)) continue;
    const why = invisibility(l, W, H, deps);
    if (why) issues.push({ severity: 'error', code: 'invisible_layer', layerId: l.id, message: `Calque invisible : ${why} Rends-le visible ou supprime-le.` });
  }

  issues.push(...designRules(doc, preset, flat, texts, rects, deps));
  issues.push(...antiSlop(doc, preset, flat, texts, rects, deps));

  if (!texts.length && !doc.layers.length) issues.push({ severity: 'hint', code: 'empty', message: 'Le design est vide.' });
  return issues;
}
