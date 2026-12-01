import type { Document, TextLayer } from './schema';
import type { TextLayout } from './text';
import { getCanvasPreset, genericPreset, type Rect } from './presets';
import { contrastRatio, paintColors, parseColor, type RGBA } from './color';
import { intersection, layerBounds } from './geometry';
import { textContentRect, flattenLayers } from './render';

export type Severity = 'error' | 'warning' | 'hint';

export interface Issue {
  severity: Severity;
  code: string;
  layerId?: string;
  message: string;
}

export interface LintDeps {
  layouts: Map<string, TextLayout>;
  /** Colors of the composited design behind `rect`, rendered without layer `id`. */
  sampleBehind(id: string, rect: Rect): RGBA[];
  knownFonts: Map<string, number[]>;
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

  const families = new Set(texts.map((t) => t.fontFamily));
  if (families.size > 3) issues.push({ severity: 'warning', code: 'too_many_fonts',
    message: `${families.size} polices différentes : 2 maximum en général, 3 au plus.` });

  if (texts.length >= 2) {
    const sizes = texts.map((t) => deps.layouts.get(t.id)?.fontSize ?? t.fontSize).sort((a, b) => b - a);
    if (sizes[0] < sizes[1] * 1.4) issues.push({ severity: 'hint', code: 'weak_hierarchy',
      message: `Hiérarchie faible : le texte principal (${sizes[0]}px) devrait être nettement plus grand que le suivant (${sizes[1]}px), idéalement ≥ 2×.` });
  }

  for (const l of doc.layers) {
    if (!l.visible || l.type === 'text') continue;
    const b = layerBounds(l);
    const covers = b.width * b.height >= 0.9 * W * H;
    if (!covers && (b.x + b.width < 0 || b.y + b.height < 0 || b.x > W || b.y > H)) {
      issues.push({ severity: 'warning', code: 'invisible', layerId: l.id, message: 'Calque entièrement hors du canevas.' });
    }
  }

  if (!texts.length && !doc.layers.length) issues.push({ severity: 'hint', code: 'empty', message: 'Le design est vide.' });
  return issues;
}
