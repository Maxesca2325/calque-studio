/**
 * Print export: a one-page PDF the printer can use as is.
 * - The design is rendered at 300 dpi with a bleed: everything that touches an edge of the canvas (background,
 *   colour blocks, full-bleed photos) is extended past the cut, so no white line shows after trimming.
 * - TrimBox and BleedBox tell the printer's software where to cut; crop marks are drawn in the margin around it,
 *   with a small slug line (name, finished size, bleed).
 * The PDF is written by hand (one JPEG image, a few vector lines): no extra dependency.
 */
import { createCanvas } from '@napi-rs/canvas';
import type { Document, Layer } from '../core/schema';
import { layerBounds } from '../core/geometry';
import { getCanvasPreset } from '../core/presets';
import { renderDocument, imageSources } from '../core/render';
import type { Ctx } from '../core/text';
import type { Assets } from './assets';

const MM = 72 / 25.4; // points per millimetre

export interface PdfOptions {
  /** Finished width in mm. Default: the canvas at 300 dpi (A5 flyer → 148 mm). */
  widthMm?: number;
  bleedMm?: number;
  cropMarks?: boolean;
  quality?: number;
}

/** The canvas at its finished size, plus the bleed: layers that touch an edge are pushed out by `b` px on that side. */
export function withBleed(doc: Document, b: number): Document {
  const W = doc.canvas.width, H = doc.canvas.height;
  const extend = (l: Layer): Layer => {
    const shifted = { ...l, x: l.x + b, y: l.y + b };
    if (l.type === 'text' || l.type === 'group' || l.type === 'icon' || l.rotation) return shifted as Layer;
    const r = layerBounds(l);
    const t = 1.5;
    const left = r.x <= t, top = r.y <= t, right = r.x + r.width >= W - t, bottom = r.y + r.height >= H - t;
    if (!left && !top && !right && !bottom) return shifted as Layer;
    // A cut-out that bleeds off one edge (a person cut at the bottom) grows evenly from its other side: never stretched.
    if (l.type === 'image' && l.originalSrc && !(left && right) && !(top && bottom)) {
      const ext = (left || right ? b : 0) + 0, exv = (top || bottom ? b : 0);
      const k = Math.max((l.width + ext) / l.width, (l.height + exv) / l.height);
      const w = l.width * k, h = l.height * k;
      const x = left ? shifted.x - (w - l.width) : right ? shifted.x : shifted.x - (w - l.width) / 2;
      const y = top ? shifted.y - (h - l.height) : bottom ? shifted.y : shifted.y - (h - l.height) / 2;
      return { ...shifted, x, y, width: w, height: h } as Layer;
    }
    const x = shifted.x - (left ? b : 0), y = shifted.y - (top ? b : 0);
    const w = l.width + (left ? b : 0) + (right ? b : 0), h = l.height + (top ? b : 0) + (bottom ? b : 0);
    return { ...shifted, x, y, width: w, height: h } as Layer;
  };
  return { ...doc, canvas: { ...doc.canvas, width: W + 2 * b, height: H + 2 * b }, layers: doc.layers.map(extend) };
}

const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[\r\n]+/g, ' ');
const latin1 = (s: string) => Buffer.from(s.normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\xff]/g, '?'), 'latin1');
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();

export async function renderPdf(doc: Document, assets: Assets | null, opts: PdfOptions = {}) {
  const W = doc.canvas.width, H = doc.canvas.height;
  const preset = getCanvasPreset(doc.preset);
  const widthMm = opts.widthMm ?? (W / 300) * 25.4;
  const heightMm = widthMm * (H / W);
  const bleedMm = opts.bleedMm ?? 3;
  const marks = opts.cropMarks ?? true;
  // Render scale: 300 dpi at the finished size, capped to keep the file reasonable (~ 8000 px).
  const pxPerMm = 300 / 25.4;
  const scale = Math.min((widthMm * pxPerMm) / W, 8000 / Math.max(W, H));
  const bleedPx = bleedMm * pxPerMm / scale; // in canvas px
  const bled = withBleed(doc, bleedPx);
  await assets?.preload(imageSources(bled));
  const cw = Math.round(bled.canvas.width * scale), ch = Math.round(bled.canvas.height * scale);
  const canvas = createCanvas(cw, ch);
  const ctx = canvas.getContext('2d') as unknown as Ctx;
  const env = { createCanvas: (w: number, h: number) => createCanvas(w, h) as never, getImage: (src: string) => assets?.get(src) as unknown as CanvasImageSource | undefined };
  const result = renderDocument(ctx, bled, env, { scale });
  const jpeg = await canvas.encode('jpeg', opts.quality ?? 95);
  const dpi = Math.round(cw / ((widthMm + 2 * bleedMm) / 25.4));

  // Page geometry in points: slug margin around the bleed for the crop marks.
  const slug = marks ? 12 : 0;
  const trimW = widthMm * MM, trimH = heightMm * MM, bl = bleedMm * MM, sl = slug * MM;
  const pageW = trimW + 2 * (bl + sl), pageH = trimH + 2 * (bl + sl);
  const tx = bl + sl, ty = bl + sl; // trim box origin (PDF origin is bottom-left)
  const ops: string[] = ['q', `${n(trimW + 2 * bl)} 0 0 ${n(trimH + 2 * bl)} ${n(sl)} ${n(sl)} cm`, '/Im0 Do', 'Q'];
  if (marks) {
    const off = bl + 1 * MM, len = 6 * MM;
    ops.push('q', '0.3 w', '0 0 0 RG');
    for (const [x, y] of [[tx, ty], [tx + trimW, ty], [tx, ty + trimH], [tx + trimW, ty + trimH]] as const) {
      const sx = x === tx ? -1 : 1, sy = y === ty ? -1 : 1;
      ops.push(`${n(x + sx * off)} ${n(y)} m ${n(x + sx * (off + len))} ${n(y)} l S`);
      ops.push(`${n(x)} ${n(y + sy * off)} m ${n(x)} ${n(y + sy * (off + len))} l S`);
    }
    ops.push('Q');
    const label = `${doc.name}  -  format fini ${Math.round(widthMm * 10) / 10} x ${Math.round(heightMm * 10) / 10} mm, fond perdu ${bleedMm} mm, ${dpi} dpi${preset ? `  -  ${preset.label}` : ''}`;
    ops.push('BT', '/F1 6 Tf', '0 0 0 rg', `${n(tx)} ${n(3 * MM)} Td`, `(${esc(latin1(label).toString('latin1'))}) Tj`, 'ET');
  }
  const content = Buffer.from(ops.join('\n'), 'latin1');

  const objs: Buffer[] = [];
  const obj = (body: Buffer | string) => { objs.push(typeof body === 'string' ? Buffer.from(body, 'latin1') : body); return objs.length; };
  const catalog = obj('');
  const pages = obj('');
  const imgHead = `<< /Type /XObject /Subtype /Image /Width ${cw} /Height ${ch} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`;
  const img = obj(Buffer.concat([Buffer.from(imgHead, 'latin1'), jpeg, Buffer.from('\nendstream', 'latin1')]));
  const font = obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const cont = obj(Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream', 'latin1')]));
  const box = (x: number, y: number, w: number, h: number) => `[${n(x)} ${n(y)} ${n(x + w)} ${n(y + h)}]`;
  const page = obj(`<< /Type /Page /Parent ${pages} 0 R /MediaBox ${box(0, 0, pageW, pageH)} /BleedBox ${box(sl, sl, trimW + 2 * bl, trimH + 2 * bl)} /TrimBox ${box(tx, ty, trimW, trimH)} /Resources << /XObject << /Im0 ${img} 0 R >> /Font << /F1 ${font} 0 R >> >> /Contents ${cont} 0 R >>`);
  objs[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pages} 0 R >>`, 'latin1');
  objs[pages - 1] = Buffer.from(`<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`, 'latin1');
  const info = obj(`<< /Title (${esc(latin1(doc.name).toString('latin1'))}) /Producer (Calque Studio) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets: number[] = [];
  let pos = parts[0].length;
  objs.forEach((b, i) => {
    offsets.push(pos);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), b, Buffer.from('\nendobj\n', 'latin1')]);
    parts.push(chunk);
    pos += chunk.length;
  });
  const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return {
    buffer: Buffer.concat(parts), result, dpi,
    trim: { widthMm: Math.round(widthMm * 10) / 10, heightMm: Math.round(heightMm * 10) / 10 },
    bleedMm, cropMarks: marks, page: { widthMm: Math.round((pageW / MM) * 10) / 10, heightMm: Math.round((pageH / MM) * 10) / 10 },
  };
}

/** Effective print resolution of each photo at the finished size: under 300 dpi is soft, under 150 dpi blurry. */
export function photoDpi(doc: Document, widthMm: number, size: (src: string) => { width: number; height: number } | null) {
  const pxPerMm = doc.canvas.width / widthMm;
  const out: { id: string; dpi: number }[] = [];
  for (const l of doc.layers) {
    if (l.type !== 'image' || !l.visible || l.fillIn) continue;
    const nat = size(l.src);
    if (!nat) continue;
    const cw = nat.width * (l.crop?.width ?? 1), chh = nat.height * (l.crop?.height ?? 1);
    const k = l.fit === 'contain' ? Math.min(l.width / cw, l.height / chh) : Math.max(l.width / cw, l.height / chh);
    // canvas px per source px = k; mm per canvas px = 1 / pxPerMm.
    out.push({ id: l.id, dpi: Math.round(25.4 * pxPerMm / k) });
  }
  return out;
}
