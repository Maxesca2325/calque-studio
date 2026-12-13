import { z } from 'zod';
import { Background, Document, Layer, MAX_LAYERS, type LayerType } from './schema';
import { getCanvasPreset, genericPreset, getTextStylePreset, scaleStyle } from './presets';
import { childToCanvas, layerBounds } from './geometry';

const LayerInput = z.object({ type: z.enum(['text', 'shape', 'image', 'icon']) }).passthrough();

export const Operation = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add'),
    layer: LayerInput.describe('Layer fields. id optional (pick a readable one like "title"). shape "path" requires d (SVG path data).'),
    index: z.number().int().optional().describe('Stack position, 0 = bottom. Default: top'),
    style: z.string().optional().describe('Text style preset id applied after creation'),
  }),
  z.object({
    op: z.literal('update'),
    id: z.string(),
    props: z.record(z.unknown()).describe('Fields to change; nested objects are replaced whole'),
  }),
  z.object({ op: z.literal('remove'), id: z.string() }),
  z.object({
    op: z.literal('move'),
    id: z.string(),
    to: z.union([z.enum(['front', 'back', 'forward', 'backward']), z.number().int()]),
  }),
  z.object({
    op: z.literal('duplicate'),
    id: z.string(),
    newId: z.string().optional(),
    dx: z.number().default(24),
    dy: z.number().default(24),
  }),
  z.object({
    op: z.literal('apply_text_style'),
    id: z.string(),
    style: z.string().describe('Preset id from list_text_styles'),
  }),
  z.object({
    op: z.literal('align'),
    ids: z.array(z.string()).min(1),
    to: z.enum(['canvas', 'safe_area']).default('safe_area'),
    horizontal: z.enum(['left', 'center', 'right']).optional(),
    vertical: z.enum(['top', 'middle', 'bottom']).optional(),
  }),
  z.object({
    op: z.literal('set_canvas'),
    width: z.number().int().min(16).max(10800).optional(),
    height: z.number().int().min(16).max(8000).optional(),
    background: Background.optional(),
    slides: z.number().int().min(1).max(10).optional().describe('Carousel: number of slides side by side. Width becomes slides × slide width (the slide width is the current width / current slides). Design across the seams for a seamless carousel; export_design cuts one file per slide'),
    grid: z.object({ columns: z.number().int().min(1).max(24), gutter: z.number().min(0).max(400), margin: z.number().min(0).max(800), baseline: z.number().min(0).max(200).optional() }).nullable().optional()
      .describe('Layout grid (columns + gutter + outer margin, per slide). Shown by render_preview guides=true; snap_to_grid uses it'),
    motion: z.object({ duration: z.number().min(1).max(30), fps: z.union([z.literal(24), z.literal(25), z.literal(30)]).default(30) }).nullable().optional()
      .describe('Video settings for export_video: duration (s) and fps'),
    fonts: z.array(z.object({ family: z.string().max(60), weight: z.number().int().min(100).max(900), src: z.string().startsWith('/assets/') })).max(20).optional()
      .describe('Uploaded fonts (set by import_font)'),
    name: z.string().max(120).optional(),
    art: z.object({ niche: z.string().max(40).optional(), style: z.string().max(40).optional() }).optional()
      .describe('Art direction of the design (niche + art style): stored on the project, checked by render_preview and export_design'),
    brand: z.string().max(40).nullable().optional().describe('Brand kit id (list_brand_kits) of the client, or null to detach it'),
  }),
  z.object({
    op: z.literal('distribute'),
    ids: z.array(z.string()).min(3).max(50),
    axis: z.enum(['horizontal', 'vertical']),
    gap: z.number().min(0).max(4000).optional().describe('Fixed gap in px; without it the first and last layers stay put and the space is shared equally'),
  }),
  z.object({
    op: z.literal('snap_to_grid'),
    ids: z.array(z.string()).min(1).max(50).describe('Layers whose left edge and width snap to the nearest grid columns (set_canvas grid first) and whose top snaps to the baseline'),
    span: z.boolean().default(true).describe('Also snap the width to whole columns'),
  }),
  z.object({
    op: z.literal('group'),
    ids: z.array(z.string()).min(2).max(50).describe('Layer ids to group (order preserved)'),
    groupId: z.string().optional().describe('Id for the new group layer'),
    clip: z.boolean().optional().describe('true: the bottom-most grouped layer (a shape) clips the others to its silhouette'),
  }),
  z.object({
    op: z.literal('ungroup'),
    id: z.string().describe('Group layer id to dissolve'),
  }),
]);
export type Operation = z.infer<typeof Operation>;

export class OpError extends Error {
  constructor(public index: number, message: string, public details?: unknown) {
    super(`Operation ${index}: ${message}`);
  }
}

export interface ApplyResult {
  doc: Document;
  created: string[];
  changed: string[];
  removed: string[];
  summary: string[];
}

/** A text added without align is left-aligned (grid layouts start on a left edge); set align: 'center' to centre it. */
const TEXT_DEFAULTS = { fontFamily: 'Montserrat', fontWeight: 800, fontSize: 96, text: 'Texte', align: 'left' as const };

function allIds(doc: Document) {
  const ids = new Set<string>();
  for (const l of doc.layers) {
    ids.add(l.id);
    if (l.type === 'group') for (const c of l.children) ids.add(c.id);
  }
  return ids;
}

function uniqueId(doc: Document, type: string, taken = allIds(doc)) {
  for (let i = 1; ; i++) {
    const id = `${type}-${i}`;
    if (!taken.has(id)) return id;
  }
}

/** Scales a group's children when the group box is resized, so they keep their place inside it. */
function scaleChildren(g: Extract<Layer, { type: 'group' }>, w: number, h: number) {
  const kx = w / g.width;
  const ky = h / g.height;
  const k = Math.min(kx, ky);
  const r = (n: number) => Math.round(n * 10) / 10;
  return g.children.map((c) => ({
    ...c, x: r(c.x * kx), y: r(c.y * ky), width: Math.max(1, r(c.width * kx)), height: Math.max(1, r(c.height * ky)),
    ...(c.type === 'text' ? { fontSize: Math.max(4, r(c.fontSize * k)), minFontSize: Math.max(4, r(c.minFontSize * k)) } : {}),
  }));
}

function formatZod(e: z.ZodError) {
  return e.issues.map((i) => `${i.path.join('.') || '(layer)'}: ${i.message}`).join('; ');
}

function parseLayer(index: number, raw: unknown): Layer {
  const r = Layer.safeParse(raw);
  if (!r.success) throw new OpError(index, `invalid layer — ${formatZod(r.error)}`, r.error.issues);
  return r.data;
}

function find(doc: Document, index: number, id: string) {
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0) throw new OpError(index, `no layer with id "${id}". Existing: ${doc.layers.map((l) => l.id).join(', ') || 'none'}`);
  return i;
}

function applyStyle(index: number, layer: Layer, styleId: string): Layer {
  if (layer.type !== 'text') throw new OpError(index, `text styles only apply to text layers ("${layer.id}" is ${layer.type})`);
  const p = getTextStylePreset(styleId);
  if (!p) throw new OpError(index, `unknown text style "${styleId}"`);
  return parseLayer(index, { ...layer, ...scaleStyle(p.style, layer.fontSize) });
}

const label = (l: Layer) => (l.type === 'text' ? `« ${l.text.slice(0, 24)} »` : l.type === 'icon' ? l.name ?? l.iconName : l.name ?? l.id);

export function applyOps(input: Document, ops: Operation[]): ApplyResult {
  const doc: Document = structuredClone(input);
  const created: string[] = [];
  const changed = new Set<string>();
  const removed: string[] = [];
  const summary: string[] = [];

  ops.forEach((op, index) => {
    switch (op.op) {
      case 'add': {
        if (doc.layers.length >= MAX_LAYERS) throw new OpError(index, `max ${MAX_LAYERS} layers`);
        const raw: Record<string, unknown> = { ...(op.layer.type === 'text' ? TEXT_DEFAULTS : {}), ...op.layer };
        if (raw.id && allIds(doc).has(raw.id as string)) throw new OpError(index, `id "${raw.id}" already exists`);
        raw.id ??= uniqueId(doc, op.layer.type);
        let layer = parseLayer(index, raw);
        if (op.style) layer = applyStyle(index, layer, op.style);
        const at = op.index === undefined ? doc.layers.length : Math.max(0, Math.min(op.index, doc.layers.length));
        doc.layers.splice(at, 0, layer);
        created.push(layer.id);
        summary.push(`ajout ${layer.type} ${label(layer)}`);
        break;
      }
      case 'update': {
        const i = find(doc, index, op.id);
        const { id: _id, type: _type, ...props } = op.props as Record<string, unknown>;
        if (_type !== undefined && _type !== doc.layers[i].type) throw new OpError(index, 'type cannot change; remove and add instead');
        if (_id !== undefined && _id !== op.id) throw new OpError(index, 'id cannot change');
        const prev = doc.layers[i];
        if (prev.type === 'group' && !('children' in props)) {
          const w = typeof props.width === 'number' ? props.width : prev.width;
          const h = typeof props.height === 'number' ? props.height : prev.height;
          if (w !== prev.width || h !== prev.height) props.children = scaleChildren(prev, w, h);
        }
        doc.layers[i] = parseLayer(index, { ...prev, ...props });
        changed.add(op.id);
        summary.push(`${label(doc.layers[i])}: ${Object.keys(props).join(', ')}`);
        break;
      }
      case 'remove': {
        const i = find(doc, index, op.id);
        summary.push(`suppression ${label(doc.layers[i])}`);
        doc.layers.splice(i, 1);
        removed.push(op.id);
        changed.delete(op.id);
        break;
      }
      case 'move': {
        const i = find(doc, index, op.id);
        const [layer] = doc.layers.splice(i, 1);
        const n = doc.layers.length;
        const to = op.to === 'front' ? n : op.to === 'back' ? 0
          : op.to === 'forward' ? Math.min(n, i + 1) : op.to === 'backward' ? Math.max(0, i - 1)
          : Math.max(0, Math.min(n, op.to));
        doc.layers.splice(to, 0, layer);
        changed.add(op.id);
        summary.push(`ordre ${label(layer)}`);
        break;
      }
      case 'duplicate': {
        const i = find(doc, index, op.id);
        const taken = allIds(doc);
        if (op.newId && taken.has(op.newId)) throw new OpError(index, `id "${op.newId}" already exists`);
        const src = doc.layers[i];
        const raw = structuredClone(src) as Layer;
        raw.id = op.newId ?? uniqueId(doc, src.type, taken);
        taken.add(raw.id);
        if (raw.type === 'group') {
          for (const c of raw.children) { c.id = uniqueId(doc, c.type, taken); taken.add(c.id); }
        }
        const copy = parseLayer(index, { ...raw, x: src.x + op.dx, y: src.y + op.dy });
        doc.layers.splice(i + 1, 0, copy);
        created.push(copy.id);
        summary.push(`duplication ${label(src)}`);
        break;
      }
      case 'apply_text_style': {
        const i = find(doc, index, op.id);
        doc.layers[i] = applyStyle(index, doc.layers[i], op.style);
        changed.add(op.id);
        summary.push(`style ${op.style} sur ${label(doc.layers[i])}`);
        break;
      }
      case 'align': {
        const preset = getCanvasPreset(doc.preset) ?? genericPreset(doc.canvas.width, doc.canvas.height);
        const m = op.to === 'safe_area' ? preset.margin : 0;
        const area = { x: m, y: m, width: doc.canvas.width - 2 * m, height: doc.canvas.height - 2 * m };
        for (const id of op.ids) {
          const i = find(doc, index, id);
          const l = doc.layers[i];
          const b = layerBounds(l);
          let dx = 0;
          let dy = 0;
          if (op.horizontal === 'left') dx = area.x - b.x;
          if (op.horizontal === 'center') dx = area.x + area.width / 2 - (b.x + b.width / 2);
          if (op.horizontal === 'right') dx = area.x + area.width - (b.x + b.width);
          if (op.vertical === 'top') dy = area.y - b.y;
          if (op.vertical === 'middle') dy = area.y + area.height / 2 - (b.y + b.height / 2);
          if (op.vertical === 'bottom') dy = area.y + area.height - (b.y + b.height);
          doc.layers[i] = { ...l, x: Math.round(l.x + dx), y: Math.round(l.y + dy) };
          changed.add(id);
        }
        summary.push(`alignement ${op.ids.join(', ')}`);
        break;
      }
      case 'set_canvas': {
        if (op.width) doc.canvas.width = op.width;
        if (op.height) doc.canvas.height = op.height;
        if (op.background) doc.canvas.background = op.background;
        if (op.name) doc.name = op.name;
        if (op.art) doc.art = { ...doc.art, ...op.art };
        if (op.brand !== undefined) { if (op.brand) doc.brand = op.brand; else delete doc.brand; }
        if (op.slides !== undefined) {
          const slideW = doc.canvas.width / (doc.slides ?? 1);
          const w = Math.round(slideW * op.slides);
          if (w > 10800) throw new OpError(index, `carousel too wide: ${op.slides} × ${Math.round(slideW)} px > 10800`);
          doc.canvas.width = w;
          if (op.slides > 1) doc.slides = op.slides; else delete doc.slides;
        }
        if (op.grid !== undefined) { if (op.grid) doc.grid = op.grid; else delete doc.grid; }
        if (op.motion !== undefined) { if (op.motion) doc.motion = op.motion; else delete doc.motion; }
        if (op.fonts !== undefined) { if (op.fonts.length) doc.fonts = op.fonts; else delete doc.fonts; }
        summary.push(op.background ? 'arrière-plan' : op.art ? 'direction artistique' : op.slides ? `carrousel ${op.slides} slides` : op.brand !== undefined ? 'kit de marque' : 'canevas');
        break;
      }
      case 'distribute': {
        const items = op.ids.map((id) => { const i = find(doc, index, id); return { i, b: layerBounds(doc.layers[i]) }; });
        const h = op.axis === 'horizontal';
        items.sort((a, b) => (h ? a.b.x - b.b.x : a.b.y - b.b.y));
        const size = (b: { width: number; height: number }) => (h ? b.width : b.height);
        const pos = (b: { x: number; y: number }) => (h ? b.x : b.y);
        const first = items[0].b, last = items[items.length - 1].b;
        const total = items.reduce((a, it) => a + size(it.b), 0);
        const gap = op.gap ?? ((pos(last) + size(last) - pos(first)) - total) / (items.length - 1);
        let cur = pos(first);
        for (const it of items) {
          const l = doc.layers[it.i];
          const d = cur - pos(it.b);
          doc.layers[it.i] = { ...l, ...(h ? { x: Math.round(l.x + d) } : { y: Math.round(l.y + d) }) } as Layer;
          changed.add(l.id);
          cur += size(it.b) + gap;
        }
        summary.push(`répartition ${op.ids.length} calques`);
        break;
      }
      case 'snap_to_grid': {
        if (!doc.grid) throw new OpError(index, 'no grid: set_canvas {grid:{columns,gutter,margin}} first');
        const g = doc.grid;
        const slideW = doc.canvas.width / (doc.slides ?? 1);
        const colW = (slideW - 2 * g.margin - (g.columns - 1) * g.gutter) / g.columns;
        for (const id of op.ids) {
          const i = find(doc, index, id);
          const l = doc.layers[i];
          const slide = Math.max(0, Math.floor((l.x + l.width / 2) / slideW));
          const ox = slide * slideW + g.margin;
          const col = Math.max(0, Math.min(g.columns - 1, Math.round((l.x - ox) / (colW + g.gutter))));
          const x = ox + col * (colW + g.gutter);
          const n = Math.max(1, Math.min(g.columns - col, Math.round((l.width + g.gutter) / (colW + g.gutter))));
          const width = op.span && l.type !== 'group' ? n * colW + (n - 1) * g.gutter : l.width;
          const y = g.baseline ? Math.round(l.y / g.baseline) * g.baseline : l.y;
          doc.layers[i] = parseLayer(index, { ...l, x: Math.round(x), y: Math.round(y), width: Math.round(width) });
          changed.add(id);
        }
        summary.push(`grille ${op.ids.join(', ')}`);
        break;
      }
      case 'group': {
        const indices = op.ids.map((id) => find(doc, index, id));
        const minI = Math.min(...indices);
        const childIds = [...new Set(op.ids)];
        if (childIds.length < 2) throw new OpError(index, 'need at least 2 layers to group');
        // Keep the stacking order of the document, not the order the ids were given in.
        const childLayers = doc.layers.filter((l) => childIds.includes(l.id)).map((l) => structuredClone(l));
        if (childLayers.some((l) => l.type === 'group')) throw new OpError(index, 'groups cannot be nested; ungroup first');
        childLayers.forEach((l) => { l.locked = false; });
        const xs = childLayers.map((l) => l.x);
        const ys = childLayers.map((l) => l.y);
        const rs = childLayers.map((l) => l.x + l.width);
        const bs = childLayers.map((l) => l.y + l.height);
        const gx = Math.min(...xs);
        const gy = Math.min(...ys);
        const gw = Math.max(...rs) - gx;
        const gh = Math.max(...bs) - gy;
        const gid = op.groupId ?? uniqueId(doc, 'group');
        if (op.groupId && allIds(doc).has(gid)) throw new OpError(index, `id "${gid}" already exists`);
        doc.layers = doc.layers.filter((l) => !childIds.includes(l.id));
        for (const cl of childLayers) { cl.x -= gx; cl.y -= gy; }
        const group = parseLayer(index, {
          type: 'group', id: gid, x: gx, y: gy, width: gw, height: gh,
          children: childLayers, rotation: 0, opacity: 1, visible: true, locked: false, blendMode: 'normal',
          ...(op.clip !== undefined ? { clip: op.clip } : {}),
        });
        doc.layers.splice(Math.min(minI, doc.layers.length), 0, group);
        created.push(gid);
        for (const id of childIds) removed.push(id);
        summary.push(`groupe ${gid} (${childIds.length} calques)`);
        break;
      }
      case 'ungroup': {
        const i = find(doc, index, op.id);
        const g = doc.layers[i];
        if (g.type !== 'group') throw new OpError(index, `"${op.id}" is not a group`);
        // Bake the group's transform, opacity and visibility into each child so nothing moves or changes look.
        const childLayers = g.children.map((c) => ({
          ...structuredClone(c), ...childToCanvas(g, c),
          opacity: Math.round(c.opacity * g.opacity * 1000) / 1000,
          visible: c.visible && g.visible,
          locked: c.locked || g.locked,
        })) as Layer[];
        doc.layers.splice(i, 1);
        doc.layers.splice(i, 0, ...childLayers);
        removed.push(op.id);
        for (const cl of childLayers) created.push(cl.id);
        summary.push(`dégroupement ${op.id}`);
        break;
      }
    }
  });

  const check = Document.safeParse(doc);
  if (!check.success) throw new OpError(-1, `resulting document invalid — ${formatZod(check.error)}`);
  return { doc: check.data, created, changed: [...changed], removed, summary };
}
