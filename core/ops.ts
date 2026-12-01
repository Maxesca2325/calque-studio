import { z } from 'zod';
import { Background, Document, Layer, MAX_LAYERS, type LayerType } from './schema';
import { getCanvasPreset, genericPreset, getTextStylePreset, scaleStyle } from './presets';
import { layerBounds } from './geometry';

const LayerInput = z.object({ type: z.enum(['text', 'shape', 'image']) }).passthrough();

export const Operation = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add'),
    layer: LayerInput.describe('Layer fields. id optional (pick a readable one like "title").'),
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
    width: z.number().int().min(16).max(8000).optional(),
    height: z.number().int().min(16).max(8000).optional(),
    background: Background.optional(),
    name: z.string().max(120).optional(),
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

const TEXT_DEFAULTS = { fontFamily: 'Montserrat', fontWeight: 800, fontSize: 96, text: 'Texte' };

function uniqueId(doc: Document, type: LayerType) {
  const taken = new Set(doc.layers.map((l) => l.id));
  for (let i = 1; ; i++) {
    const id = `${type}-${i}`;
    if (!taken.has(id)) return id;
  }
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

const label = (l: Layer) => (l.type === 'text' ? `« ${l.text.slice(0, 24)} »` : l.name ?? l.id);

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
        if (raw.id && doc.layers.some((l) => l.id === raw.id)) throw new OpError(index, `id "${raw.id}" already exists`);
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
        doc.layers[i] = parseLayer(index, { ...doc.layers[i], ...props });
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
        if (op.newId && doc.layers.some((l) => l.id === op.newId)) throw new OpError(index, `id "${op.newId}" already exists`);
        const src = doc.layers[i];
        const copy = parseLayer(index, {
          ...structuredClone(src),
          id: op.newId ?? uniqueId(doc, src.type),
          x: src.x + op.dx,
          y: src.y + op.dy,
        });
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
        summary.push(op.background ? 'arrière-plan' : 'canevas');
        break;
      }
    }
  });

  const check = Document.safeParse(doc);
  if (!check.success) throw new OpError(-1, `resulting document invalid — ${formatZod(check.error)}`);
  return { doc: check.data, created, changed: [...changed], removed, summary };
}
