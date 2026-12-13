import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Document, Layer } from '../core/schema';
import { parseStak, remapAssets, StakError, type StakFile } from '../core/stak';
import type { Assets } from './assets';
import { NotFoundError, type Origin, type Store } from './store';
import { TEMPLATES_DIR } from './paths';

/** Stores every asset a .stak needs (embedded data, already here, or downloaded) and returns the path changes. */
async function bringAssets(stak: StakFile, assets: Assets, shipped = false) {
  const map = new Map<string, string>();
  // Templates shipped with the app point to images already stored in the hosted studio (readable by name from any
  // workspace): nothing to check or copy there. Checking meant reading every whole photo from the database, and
  // doing it for all the templates at once on the home page saturated it (13 December 2026).
  if (shipped && assets.hosted) return map;
  for (const a of stak.assets) {
    if (a.data) { map.set(a.src, (await assets.save(Buffer.from(a.data, 'base64'))).src); continue; }
    if (await assets.has(a.src)) continue;
    if (a.url) { map.set(a.src, (await assets.importFromUrl(a.url)).src); continue; }
    throw new StakError(`Asset ${a.src} is missing: the .stak gives neither its data nor a URL`);
  }
  return map;
}

/** The design of a .stak with its images stored in this studio. */
export async function materialize(stak: StakFile, assets: Assets, shipped = false) {
  return remapAssets(stak.document, await bringAssets(stak, assets, shipped));
}

export async function importStak(raw: unknown, assets: Assets, store: Store, origin: Origin, name?: string): Promise<Document> {
  const stak = parseStak(raw);
  const d = await materialize(stak, assets);
  return store.create({
    name: name ?? stak.meta.name, preset: d.preset ?? undefined,
    width: d.canvas.width, height: d.canvas.height, background: d.canvas.background, layers: d.layers,
  }, origin);
}

export async function duplicateProject(id: string, store: Store, origin: Origin): Promise<Document> {
  const src = await store.doc(id);
  return store.create({
    name: `${src.name} (copie)`.slice(0, 120), preset: src.preset ?? undefined,
    width: src.canvas.width, height: src.canvas.height, background: src.canvas.background, layers: structuredClone(src.layers) as Layer[],
    extra: docExtra(src),
  }, origin);
}

/** Settings beyond canvas and layers that a copy keeps (art direction, carousel, grid, video, uploaded fonts). */
export function docExtra(d: Document) {
  const out: Record<string, unknown> = {};
  for (const k of ['art', 'brand', 'slides', 'grid', 'motion', 'fonts'] as const) if (d[k] !== undefined) out[k] = structuredClone(d[k]);
  return out as Partial<Pick<Document, 'art' | 'brand' | 'slides' | 'grid' | 'motion' | 'fonts'>>;
}

// ---------------------------------------------------------------- templates (showcase .stak files shipped with the app)

export interface TemplateInfo {
  id: string;
  name: string;
  description?: string;
  category?: string;
  tags?: string[];
  niche?: string;
  style?: string;
  /** Number of fill-in zones (texts and photos the client replaces). */
  fillIn: number;
  format: string | null;
  width: number;
  height: number;
}

let catalogue: Promise<Map<string, StakFile>> | null = null;
function templates() {
  catalogue ??= (async () => {
    const files = (await readdir(TEMPLATES_DIR).catch(() => [] as string[])).filter((f) => f.endsWith('.stak')).sort();
    const out = new Map<string, StakFile>();
    for (const f of files) out.set(f.slice(0, -'.stak'.length), parseStak(await readFile(join(TEMPLATES_DIR, f), 'utf8')));
    return out;
  })().catch((e) => { catalogue = null; throw e; });
  return catalogue;
}

const info = (id: string, s: StakFile): TemplateInfo => ({
  id, name: s.meta.name, description: s.meta.description, category: s.meta.category, tags: s.meta.tags,
  ...(s.meta.niche ? { niche: s.meta.niche } : {}), ...(s.meta.style ? { style: s.meta.style } : {}),
  fillIn: s.document.layers.filter((l) => 'fillIn' in l && l.fillIn).length,
  format: s.document.preset, width: s.document.canvas.width, height: s.document.canvas.height,
});

export interface TemplateFilter { niche?: string; style?: string; format?: string }
export async function listTemplates(f: TemplateFilter = {}): Promise<TemplateInfo[]> {
  return [...(await templates())].map(([id, s]) => info(id, s))
    .filter((t) => (!f.niche || t.niche === f.niche) && (!f.style || t.style === f.style) && (!f.format || t.format === f.format));
}

/**
 * The templates with their designs as shipped, for the home page thumbnails. Nothing is read from the storage:
 * the thumbnails load their images by address like any picture, and the browser and the CDN keep them.
 */
export async function templateCatalogue() {
  return [...(await templates())].map(([id, s]) => ({ ...info(id, s), document: s.document }));
}

const ready = new Map<string, Promise<StakFile['document']>>();
/** A template's design with its images stored here, for previews. Stored once per process (assets are content-addressed). */
export async function templateDocument(id: string, assets: Assets) {
  const s = (await templates()).get(id);
  if (!s) throw new NotFoundError(`Unknown template "${id}". Use list_templates.`);
  if (!ready.has(id)) ready.set(id, materialize(s, assets, true).catch((e) => { ready.delete(id); throw e; }));
  return { info: info(id, s), document: await ready.get(id)! };
}

export async function createFromTemplate(id: string, assets: Assets, store: Store, origin: Origin, name?: string) {
  const { info: t, document: d } = await templateDocument(id, assets);
  return store.create({
    name: name ?? t.name, preset: d.preset ?? undefined,
    width: d.canvas.width, height: d.canvas.height, background: d.canvas.background, layers: structuredClone(d.layers),
    ...(t.niche ? { extra: { art: { niche: t.niche, ...(t.style ? { style: t.style } : {}) } } } : {}),
  }, origin);
}
