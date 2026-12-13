import type { TextLayer, TextSpan } from './schema';

export type Ctx = CanvasRenderingContext2D;

// ---------------------------------------------------------------- rich text (spans)

export interface StyledChar { ch: string; size: number; weight: number; family: string; italic: boolean; underline: boolean; color?: string }
export interface StyledLine { chars: StyledChar[]; text: string; width: number; size: number }

export const charFont = (c: StyledChar) => `${c.italic ? 'italic ' : ''}${c.weight} ${c.size}px "${c.family}"`;

function styledChars(layer: TextLayer, spans: TextSpan[], k: number): StyledChar[] {
  const out: StyledChar[] = [];
  for (const sp of spans) {
    const text = transformText(sp.text, layer.textTransform);
    const style = {
      size: (sp.fontSize ?? layer.fontSize) * k,
      weight: sp.fontWeight ?? layer.fontWeight,
      family: sp.fontFamily ?? layer.fontFamily,
      italic: sp.italic ?? false,
      underline: sp.underline ?? false,
      color: sp.color,
    };
    for (const ch of Array.from(text)) out.push({ ch, ...style });
  }
  return out;
}

const charWidth = (ctx: Ctx, c: StyledChar, ls: number) => { ctx.font = charFont(c); return ctx.measureText(c.ch).width + ls * c.size; };

function wrapStyled(ctx: Ctx, chars: StyledChar[], maxWidth: number, ls: number): StyledLine[] {
  const lines: StyledLine[] = [];
  const mk = (cs: StyledChar[]): StyledLine => {
    while (cs.length && /\s/.test(cs[cs.length - 1].ch) && cs[cs.length - 1].ch !== ' ') cs.pop();
    return { chars: cs, text: cs.map((c) => c.ch).join(''), width: cs.reduce((w, c) => w + charWidth(ctx, c, ls), 0), size: Math.max(0, ...cs.map((c) => c.size)) };
  };
  for (const para of splitKeep(chars, (c) => c.ch === '\n')) {
    let line: StyledChar[] = [];
    let lineW = 0;
    for (const word of words(para)) {
      const ww = word.reduce((w, c) => w + charWidth(ctx, c, ls), 0);
      const isSpace = word.every((c) => /\s/.test(c.ch) && c.ch !== ' ');
      if (line.length && lineW + ww > maxWidth + 0.5 && !isSpace) {
        lines.push(mk(line)); line = []; lineW = 0;
        if (ww > maxWidth) { for (const c of word) { const cw = charWidth(ctx, c, ls); if (line.length && lineW + cw > maxWidth) { lines.push(mk(line)); line = []; lineW = 0; } line.push(c); lineW += cw; } continue; }
      }
      line.push(...word); lineW += ww;
    }
    lines.push(mk(line));
  }
  return lines;
}

/** Splits into paragraphs on a predicate char (the char is dropped). */
function splitKeep(chars: StyledChar[], isBreak: (c: StyledChar) => boolean): StyledChar[][] {
  const out: StyledChar[][] = [[]];
  for (const c of chars) { if (isBreak(c)) out.push([]); else out[out.length - 1].push(c); }
  return out;
}
/** Groups chars into words and whitespace runs (no-break spaces stay inside words). */
function words(chars: StyledChar[]): StyledChar[][] {
  const out: StyledChar[][] = [];
  let cur: StyledChar[] = [];
  let sp = false;
  for (const c of chars) {
    const s = /\s/.test(c.ch) && c.ch !== ' ' && c.ch !== ' ';
    if (!cur.length || s === sp) { cur.push(c); sp = s; } else { out.push(cur); cur = [c]; sp = s; }
  }
  if (cur.length) out.push(cur);
  return out;
}

export interface SpanLayout { lay: TextLayout; lines: StyledLine[] }

export function spanLayout(ctx: Ctx, layer: TextLayer): SpanLayout {
  const spans = layer.spans!;
  const ls = layer.letterSpacing;
  const at = (k: number) => {
    const lines = wrapStyled(ctx, styledChars(layer, spans, k), layer.width, ls);
    const contentWidth = Math.max(0, ...lines.map((l) => l.width));
    const contentHeight = lines.reduce((h, l) => h + l.size * layer.lineHeight, 0);
    return { lines, contentWidth, contentHeight, fits: contentWidth <= layer.width + 0.5 && contentHeight <= layer.height + 0.5 };
  };
  let k = 1;
  let res = at(1);
  let shrunk = false;
  if (!res.fits && layer.fit === 'shrink') {
    let lo = Math.min(layer.minFontSize / layer.fontSize, 1);
    let hi = 1;
    if (at(lo).fits) { for (let i = 0; i < 14 && hi - lo > 0.01; i++) { const mid = (lo + hi) / 2; if (at(mid).fits) lo = mid; else hi = mid; } }
    k = lo; res = at(lo); shrunk = true;
  }
  const size = layer.fontSize * k;
  const lay: TextLayout = {
    fontSize: size, lines: res.lines.map((l) => ({ text: l.text, width: l.width })),
    lineHeightPx: size * layer.lineHeight, contentWidth: res.contentWidth, contentHeight: res.contentHeight,
    overflows: !res.fits, shrunk,
  };
  return { lay, lines: res.lines };
}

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

/** Text on a ring (warp circle): one line around the circle; shrinks only if it is longer than the ring. */
function ringLayout(ctx: Ctx, layer: TextLayer, text: string): TextLayout {
  const one = text.replace(/\s*\n\s*/g, ' ').trim();
  const k = Math.abs(layer.warp!.amount) / 100;
  const fits = (size: number) => {
    ctx.font = fontString(layer.fontWeight, size, layer.fontFamily);
    const R = Math.max(size, Math.min(layer.width, layer.height) / 2 - size * 0.6) * (0.6 + 0.4 * k);
    return measure(ctx, one, size, layer.letterSpacing) <= 2 * Math.PI * R * 0.97;
  };
  let size = layer.fontSize;
  let shrunk = false;
  if (!fits(size) && layer.fit === 'shrink') {
    let lo = Math.min(layer.minFontSize, size), hi = size;
    for (let i = 0; i < 14 && hi - lo > 0.5; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    size = Math.floor(lo * 2) / 2; shrunk = true;
  }
  ctx.font = fontString(layer.fontWeight, size, layer.fontFamily);
  const width = measure(ctx, one, size, layer.letterSpacing);
  return { fontSize: size, lines: [{ text: one, width }], lineHeightPx: size * layer.lineHeight,
    contentWidth: Math.min(layer.width, width), contentHeight: Math.min(layer.height, size), overflows: !fits(size), shrunk };
}

export function layoutText(ctx: Ctx, layer: TextLayer): TextLayout {
  const text = transformText(layer.text, layer.textTransform);
  if (layer.warp?.type === 'circle' && layer.warp.amount !== 0) return ringLayout(ctx, layer, text);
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
