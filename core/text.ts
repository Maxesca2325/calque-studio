import type { TextLayer } from './schema';

export type Ctx = CanvasRenderingContext2D;

/** Breaking whitespace: every space except no-break spaces (French « NON ! » must stay together). */
const BREAK = /([^\S\u00a0\u202f]+)/;
const BREAK_SPLIT = /[^\S\u00a0\u202f]+/;

export interface TextLine { text: string; width: number }

export interface TextLayout {
  fontSize: number;
  lines: TextLine[];
  lineHeightPx: number;
  contentWidth: number;
  contentHeight: number;
  /** Rendered text does not fit the layer box even after shrinking. */
  overflows: boolean;
  /** fit=shrink had to reduce the font size. */
  shrunk: boolean;
}

export const fontString = (weight: number, size: number, family: string) =>
  `${weight} ${size}px "${family}"`;

export function transformText(text: string, t: TextLayer['textTransform']) {
  if (t === 'uppercase') return text.toLocaleUpperCase('fr');
  if (t === 'lowercase') return text.toLocaleLowerCase('fr');
  return text;
}

/** Width of a string with letter spacing applied per glyph (matches drawGlyphs). */
export function measure(ctx: Ctx, text: string, size: number, letterSpacingEm: number) {
  const w = ctx.measureText(text).width;
  if (!letterSpacingEm) return w;
  return w + letterSpacingEm * size * Array.from(text).length;
}

function wrapParagraph(ctx: Ctx, para: string, maxWidth: number, size: number, ls: number): TextLine[] {
  const words = para.split(BREAK).filter((w) => w.length);
  const lines: TextLine[] = [];
  let current = '';
  const push = (t: string) => {
    const trimmed = t.trimEnd();
    lines.push({ text: trimmed, width: measure(ctx, trimmed, size, ls) });
  };
  for (const token of words) {
    const candidate = current + token;
    if (!current || measure(ctx, candidate.trimEnd(), size, ls) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (BREAK_SPLIT.test(token) && !token.replace(BREAK_SPLIT, '')) continue;
    push(current);
    current = '';
    // Break words longer than the box character by character.
    if (measure(ctx, token, size, ls) > maxWidth) {
      let chunk = '';
      for (const ch of Array.from(token)) {
        if (chunk && measure(ctx, chunk + ch, size, ls) > maxWidth) {
          push(chunk);
          chunk = '';
        }
        chunk += ch;
      }
      current = chunk;
    } else {
      current = token;
    }
  }
  if (current.trim() || !lines.length) push(current);
  return lines;
}

function layoutAt(ctx: Ctx, layer: TextLayer, size: number, text: string) {
  ctx.font = fontString(layer.fontWeight, size, layer.fontFamily);
  const curved = layer.curve !== 0;
  const lines: TextLine[] = [];
  for (const para of text.split('\n')) {
    if (curved) lines.push({ text: para, width: measure(ctx, para, size, layer.letterSpacing) });
    else lines.push(...wrapParagraph(ctx, para, layer.width, size, layer.letterSpacing));
  }
  const lineHeightPx = size * layer.lineHeight;
  const contentWidth = Math.max(0, ...lines.map((l) => l.width));
  const contentHeight = lineHeightPx * (lines.length - 1) + size * Math.max(1, Math.min(layer.lineHeight, 1.2));
  // Breaking a word in the middle counts as not fitting: shrinking is preferable.
  const brokeWord = !curved && text.split(BREAK_SPLIT).some((w) => w && measure(ctx, w, size, layer.letterSpacing) > layer.width);
  const fits = contentWidth <= layer.width + 0.5 && contentHeight <= layer.height + 0.5 && !brokeWord;
  return { lines, lineHeightPx, contentWidth, contentHeight, fits };
}

export function layoutText(ctx: Ctx, layer: TextLayer): TextLayout {
  const text = transformText(layer.text, layer.textTransform);
  let size = layer.fontSize;
  let res = layoutAt(ctx, layer, size, text);
  let shrunk = false;
  if (!res.fits && layer.fit === 'shrink') {
    // Binary search for the largest size that fits.
    let lo = Math.min(layer.minFontSize, layer.fontSize);
    let hi = layer.fontSize;
    let best = layoutAt(ctx, layer, lo, text);
    let bestSize = lo;
    if (best.fits) {
      for (let i = 0; i < 14 && hi - lo > 0.5; i++) {
        const mid = (lo + hi) / 2;
        const r = layoutAt(ctx, layer, mid, text);
        if (r.fits) { lo = mid; best = r; bestSize = mid; } else hi = mid;
      }
    }
    size = Math.floor(bestSize * 2) / 2;
    res = layoutAt(ctx, layer, size, text);
    shrunk = true;
  }
  return {
    fontSize: size,
    lines: res.lines,
    lineHeightPx: res.lineHeightPx,
    contentWidth: res.contentWidth,
    contentHeight: res.contentHeight,
    overflows: !res.fits,
    shrunk,
  };
}
