/**
 * Carousel checks. A carousel is one strip of N slides (doc.slides): pictures and shapes may run across the seams
 * (seamless carousel, the swipe reveals the rest), but a word cut between two slides is unreadable.
 */
import type { Document } from './schema';
import type { Issue } from './lint';
import type { RenderResult } from './render';
import { flattenLayers, textContentRect } from './render';
import { getCanvasPreset, genericPreset } from './presets';

export function slideOf(doc: Document, x: number) {
  const sw = doc.canvas.width / (doc.slides ?? 1);
  return Math.max(0, Math.min((doc.slides ?? 1) - 1, Math.floor(x / sw)));
}

export function carouselIssues(doc: Document, result: RenderResult): Issue[] {
  const slides = doc.slides ?? 1;
  if (slides < 2) return [];
  const sw = doc.canvas.width / slides;
  const preset = getCanvasPreset(doc.preset) ?? genericPreset(sw, doc.canvas.height);
  const m = Math.min(preset.margin, sw * 0.08);
  const out: Issue[] = [];
  const perSlide = new Array(slides).fill(0);
  for (const l of flattenLayers(doc.layers)) {
    if (l.type !== 'text' || !l.visible || !l.text.trim()) continue;
    const lay = result.text.get(l.id);
    const r = lay ? textContentRect(l, lay) : { x: l.x, y: l.y, width: l.width, height: l.height };
    const a = slideOf(doc, r.x + 1), b = slideOf(doc, r.x + r.width - 1);
    perSlide[a]++;
    if (a !== b) {
      out.push({ severity: 'error', code: 'text_on_seam', layerId: l.id,
        message: `Texte coupé entre la slide ${a + 1} et la slide ${b + 1} : sur Instagram chaque slide est vue seule. Garde chaque texte dans une seule slide (seules les images et formes peuvent traverser la jointure).` });
      continue;
    }
    const left = a * sw, right = (a + 1) * sw;
    if ((a > 0 && r.x < left + m) || (a < slides - 1 && r.x + r.width > right - m)) {
      out.push({ severity: 'warning', code: 'text_near_seam', layerId: l.id,
        message: `Texte à moins de ${Math.round(m)} px de la jointure de la slide ${a + 1} : garde la même marge qu'au bord de la slide.` });
    }
  }
  if (!perSlide[0]) out.push({ severity: 'warning', code: 'carousel_no_hook', message: 'La slide 1 n\'a pas de texte : elle doit donner envie de faire glisser (promesse ou question forte).' });
  perSlide.forEach((n, i) => {
    if (!n && i > 0) out.push({ severity: 'hint', code: 'carousel_empty_slide', message: `La slide ${i + 1} n'a pas de texte : vérifie qu'elle apporte quelque chose (photo, chiffre) ou retire-la.` });
  });
  return out;
}
