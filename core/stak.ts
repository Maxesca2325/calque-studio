// `.stak`: a whole design in one portable JSON file (scene graph + metadata + asset and font references).
import { z } from 'zod';
import { Background, Canvas, Layer, SCHEMA_VERSION, type Document } from './schema';

export const STAK_FORMAT = 'calque.stak';
export const STAK_VERSION = 1;

export const StakAsset = z.object({
  src: z.string().describe('Path used by the layers, e.g. /assets/ab12.png'),
  url: z.string().url().optional().describe('Absolute address the file can be downloaded from'),
  data: z.string().optional().describe('The file itself, base64 (embedded assets)'),
  mime: z.string().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
export type StakAsset = z.infer<typeof StakAsset>;

export const StakFile = z.object({
  format: z.literal(STAK_FORMAT),
  stakVersion: z.literal(STAK_VERSION),
  schemaVersion: z.literal(SCHEMA_VERSION),
  meta: z.object({
    name: z.string().max(120),
    description: z.string().max(500).optional(),
    category: z.string().max(40).optional(),
    tags: z.array(z.string().max(30)).max(12).optional(),
    niche: z.string().max(40).optional().describe('Niche of the design (get_design_guidelines), for templates'),
    style: z.string().max(40).optional().describe('Art style of the niche the design follows'),
    createdAt: z.string().optional(),
    exportedAt: z.string(),
    generator: z.string().max(60).default('Calque Studio'),
  }),
  document: z.object({
    preset: z.string().nullable(),
    canvas: Canvas,
    layers: z.array(Layer).max(200),
  }),
  assets: z.array(StakAsset).max(100).default([]),
  fonts: z.array(z.object({ family: z.string(), weight: z.number().int() })).default([]),
});
export type StakFile = z.infer<typeof StakFile>;

/** Every image path a design uses: layers, group children, originals kept by remove_background, background. */
export function assetSrcs(layers: Layer[], background: Background): string[] {
  const out = new Set<string>();
  if (background.type === 'image') out.add(background.src);
  const visit = (l: Layer) => {
    if (l.type === 'image') { out.add(l.src); if (l.originalSrc) out.add(l.originalSrc); if (l.paintMask) out.add(l.paintMask); }
    if (l.type === 'text' && l.textureFill) out.add(l.textureFill.src);
    if (l.type === 'group') l.children.forEach(visit);
  };
  layers.forEach(visit);
  return [...out];
}

export function fontRefs(layers: Layer[]) {
  const seen = new Map<string, { family: string; weight: number }>();
  const visit = (l: Layer) => {
    if (l.type === 'text') seen.set(`${l.fontFamily}|${l.fontWeight}`, { family: l.fontFamily, weight: l.fontWeight });
    if (l.type === 'group') l.children.forEach(visit);
  };
  layers.forEach(visit);
  return [...seen.values()];
}

/** Rewrites image paths (after the assets were stored under new names). */
export function remapAssets<T extends { canvas: z.infer<typeof Canvas>; layers: Layer[] }>(doc: T, map: Map<string, string>): T {
  const m = (s: string) => map.get(s) ?? s;
  const visit = (l: Layer): Layer => {
    if (l.type === 'image') return { ...l, src: m(l.src), originalSrc: l.originalSrc ? m(l.originalSrc) : null, paintMask: l.paintMask ? m(l.paintMask) : null };
    if (l.type === 'text' && l.textureFill) return { ...l, textureFill: { ...l.textureFill, src: m(l.textureFill.src) } };
    if (l.type === 'group') return { ...l, children: l.children.map((c) => visit(c) as typeof c) };
    return l;
  };
  const bg = doc.canvas.background;
  return {
    ...doc,
    canvas: { ...doc.canvas, background: bg.type === 'image' ? { ...bg, src: m(bg.src) } : bg },
    layers: doc.layers.map(visit),
  };
}

/** A .stak whose assets are referenced by absolute URL on `origin` (the studio serves /assets/ publicly). */
export function toStak(doc: Document, origin: string, extra: Partial<StakFile['meta']> = {}): StakFile {
  return {
    format: STAK_FORMAT, stakVersion: STAK_VERSION, schemaVersion: SCHEMA_VERSION,
    meta: { name: doc.name, createdAt: doc.createdAt, exportedAt: new Date().toISOString(), generator: 'Calque Studio', ...extra },
    document: { preset: doc.preset, canvas: doc.canvas, layers: doc.layers },
    assets: assetSrcs(doc.layers, doc.canvas.background).map((src) => ({ src, ...(src.startsWith('/') ? { url: origin + src } : {}) })),
    fonts: fontRefs(doc.layers),
  };
}

export class StakError extends Error {}

export function parseStak(raw: unknown): StakFile {
  let v = raw;
  if (typeof raw === 'string') {
    try { v = JSON.parse(raw); } catch { throw new StakError('Invalid .stak file: not JSON'); }
  }
  const r = StakFile.safeParse(v);
  if (!r.success) throw new StakError(`Invalid .stak file — ${r.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
  return r.data;
}
