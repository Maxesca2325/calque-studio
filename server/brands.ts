import { BrandKit, BRAND_ID } from '../core/brand';
import type { FileStorage } from './files';
import { NotFoundError } from './store';

/**
 * Brand kits live in the file storage next to the exports (one JSON file per kit, "brandkit-<id>.json"),
 * so the hosted studio needs no new database table. The public /exports/ route never serves them.
 */
export const BRAND_PREFIX = 'brandkit-';
const fileOf = (id: string) => `${BRAND_PREFIX}${id}.json`;

export class BrandError extends Error {}

export class BrandStore {
  constructor(private files: FileStorage) {}

  async list(): Promise<BrandKit[]> {
    const names = await this.files.list('export', BRAND_PREFIX);
    const kits = await Promise.all(names.filter((n) => n.endsWith('.json')).map((n) => this.read(n.slice(BRAND_PREFIX.length, -5)).catch(() => null)));
    return kits.filter((k): k is BrandKit => !!k).sort((a, b) => a.name.localeCompare(b.name));
  }

  private async read(id: string): Promise<BrandKit | null> {
    if (!BRAND_ID.test(id)) return null;
    const f = await this.files.get('export', fileOf(id));
    if (!f) return null;
    return BrandKit.parse(JSON.parse(f.data.toString('utf8')));
  }

  async get(id: string): Promise<BrandKit> {
    const k = await this.read(id);
    if (!k) throw new NotFoundError(`Brand kit "${id}" not found. Use list_brand_kits.`);
    return k;
  }

  /** The kit, or null when the id is unknown (a project that points to a deleted kit). */
  async find(id: string | undefined): Promise<BrandKit | null> {
    if (!id) return null;
    try { return await this.read(id); } catch { return null; }
  }

  async save(input: unknown): Promise<BrandKit> {
    const kit = BrandKit.parse({ ...(input as object), updatedAt: new Date().toISOString() });
    await this.files.put('export', fileOf(kit.id), 'application/json', Buffer.from(JSON.stringify(kit, null, 1)));
    const back = await this.read(kit.id);
    if (!back) throw new BrandError(`The brand kit "${kit.id}" could not be saved (storage refused it).`);
    return back;
  }

  async remove(id: string) {
    await this.get(id);
    await this.files.remove('export', fileOf(id));
  }
}

/** "Nobody Corp" → "nobody-corp". */
export function brandId(name: string) {
  const s = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || 'marque';
}
