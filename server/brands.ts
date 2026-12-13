import { randomBytes } from 'node:crypto';
import { BrandKit, BRAND_ID } from '../core/brand';
import type { FileStorage } from './files';
import { NotFoundError } from './store';

/**
 * Brand kits live in the file storage next to the exports (one JSON file per kit), so the hosted studio needs
 * no new database table. The file name ends with 128 random bits ("brandkit-<id>-<hex>.json"): in the hosted
 * studio a file can be read by whoever knows its exact name, so a kit is only found by listing, which the
 * database limits to the caller's own workspace. The public /exports/ route never serves them either.
 */
export const BRAND_PREFIX = 'brandkit-';
export class BrandError extends Error {}

const FILE = /^brandkit-([a-z0-9][a-z0-9-]{0,39})-([0-9a-f]{32})\.json$/;

export class BrandStore {
  constructor(private files: FileStorage) {}

  /** Kit id → file name, for the kits of this workspace only. */
  private async names(prefix = BRAND_PREFIX) {
    const out = new Map<string, string>();
    for (const n of await this.files.list('export', prefix)) {
      const m = FILE.exec(n);
      if (m && !out.has(m[1])) out.set(m[1], n);
    }
    return out;
  }

  private async fileOf(id: string) {
    if (!BRAND_ID.test(id)) return null;
    return (await this.names(`${BRAND_PREFIX}${id}-`)).get(id) ?? null;
  }

  async list(): Promise<BrandKit[]> {
    const kits = await Promise.all([...(await this.names()).values()].map((n) => this.readFile(n).catch(() => null)));
    return kits.filter((k): k is BrandKit => !!k).sort((a, b) => a.name.localeCompare(b.name));
  }

  private async readFile(name: string): Promise<BrandKit | null> {
    const f = await this.files.get('export', name);
    if (!f) return null;
    return BrandKit.parse(JSON.parse(f.data.toString('utf8')));
  }

  private async read(id: string): Promise<BrandKit | null> {
    const name = await this.fileOf(id);
    return name ? this.readFile(name) : null;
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
    const name = (await this.fileOf(kit.id)) ?? `${BRAND_PREFIX}${kit.id}-${randomBytes(16).toString('hex')}.json`;
    await this.files.put('export', name, 'application/json', Buffer.from(JSON.stringify(kit, null, 1)));
    const back = await this.read(kit.id);
    if (!back) throw new BrandError(`The brand kit "${kit.id}" could not be saved (storage refused it).`);
    return back;
  }

  async remove(id: string) {
    await this.get(id);
    const name = await this.fileOf(id);
    if (name) await this.files.remove('export', name);
  }
}

/** "Nobody Corp" → "nobody-corp". */
export function brandId(name: string) {
  const s = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || 'marque';
}
