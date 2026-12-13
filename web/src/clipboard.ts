// Copy/paste of layers. Uses the system clipboard so it works across tabs and projects, with an in-memory
// fallback for browsers that restrict clipboard reads. Assets (/assets, /icons) are shared between projects,
// so a pasted image or icon keeps working in another project.
import type { Layer } from '../../core/schema';

const ENVELOPE = '__stak_layers__';
const OLD_ENVELOPE = '__calque_layers__'; // copied from a tab opened before the rename
let memory: Layer[] | null = null;

export function copyLayers(layers: Layer[]) {
  memory = layers.map((l) => structuredClone(l));
  try { void navigator.clipboard?.writeText(JSON.stringify({ [ENVELOPE]: 1, layers: memory })); } catch { /* denied: memory still holds it */ }
}

/** Layers from a clipboard text payload, or null if it is not ours. */
export function parseLayers(text: string | undefined | null): Layer[] | null {
  if (!text) return null;
  try {
    const o = JSON.parse(text) as { [k: string]: unknown; layers?: Layer[] };
    if (o && (o[ENVELOPE] === 1 || o[OLD_ENVELOPE] === 1) && Array.isArray(o.layers) && o.layers.length) return o.layers as Layer[];
  } catch { /* not JSON */ }
  return null;
}

export async function readLayers(): Promise<Layer[] | null> {
  try {
    const t = await navigator.clipboard?.readText();
    const r = parseLayers(t);
    if (r) return r;
  } catch { /* no permission: use memory */ }
  return memory;
}

let counter = 0;
export const freshId = (type: string) => `${type}-${Date.now().toString(36).slice(-4)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 4)}`;

/** A clone with brand-new ids (group children included), so pasting never collides with existing layers. */
export function withFreshIds(l: Layer): Layer {
  const copy = structuredClone(l);
  copy.id = freshId(copy.type);
  if (copy.type === 'group') copy.children = copy.children.map((c) => ({ ...c, id: freshId(c.type) }));
  return copy;
}
