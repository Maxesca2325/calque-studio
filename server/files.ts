import { mkdir, readFile, writeFile, access, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { safeJoin } from './paths';
import type { Rest } from './supabase';

export type FileKind = 'asset' | 'export';
export interface StoredFile { mime: string; data: Buffer }

/** Uploaded images and rendered exports, addressed by a flat file name. */
export interface FileStorage {
  put(kind: FileKind, name: string, mime: string, data: Buffer, size?: { width: number; height: number }): Promise<void>;
  get(kind: FileKind, name: string): Promise<StoredFile | null>;
  /** Names of the stored files of a kind that start with `prefix`. */
  list(kind: FileKind, prefix: string): Promise<string[]>;
  remove(kind: FileKind, name: string): Promise<void>;
}

export const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf',
  mp4: 'video/mp4', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', json: 'application/json',
};
const mimeOf = (name: string) => MIME_BY_EXT[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const validName = (name: string) => /^[\w.-]{1,120}$/.test(name);

export class LocalFiles implements FileStorage {
  constructor(private dirs: Record<FileKind, string>) {}

  async put(kind: FileKind, name: string, _mime: string, data: Buffer) {
    if (!validName(name)) throw new Error('Invalid file name');
    await mkdir(this.dirs[kind], { recursive: true });
    const dest = join(this.dirs[kind], name);
    try { await access(dest); if (kind === 'asset') return; } catch { /* new file */ }
    await writeFile(dest, data);
  }

  async get(kind: FileKind, name: string) {
    const file = validName(name) ? safeJoin(this.dirs[kind], name) : null;
    if (!file) return null;
    try { return { mime: mimeOf(name), data: await readFile(file) }; } catch { return null; }
  }

  async list(kind: FileKind, prefix: string) {
    try { return (await readdir(this.dirs[kind])).filter((f) => f.startsWith(prefix) && validName(f)).sort(); } catch { return []; }
  }

  async remove(kind: FileKind, name: string) {
    const file = validName(name) ? safeJoin(this.dirs[kind], name) : null;
    if (file) await rm(file, { force: true });
  }
}

/** Where the bytes of hosted files live: the public bucket calque-files, written through the calque-files function. */
export interface FileBucket { url: string; serverKey: string }

/** Brand kits and client review files are never put in the public bucket. */
const PRIVATE_FILE = /^(review-|reviewidx-|brandkit-)/;

/**
 * Files in Supabase. A row of public.files per file, limited to the caller's workspace by row-level security
 * for writing and listing. The bytes are in the public Storage bucket calque-files (1 GB apart from the
 * 500 MB database), or still in the row for older files and private ones. Reading goes through calque_file,
 * which answers whoever knows the exact name (images are shown with plain <img> tags and export links are
 * opened without headers, so the unguessable name is the key): the bucket follows the same rule.
 */
export class SupabaseFiles implements FileStorage {
  constructor(private db: Rest, private bucket?: FileBucket) {}

  private useBucket(name: string) { return !!this.bucket && !PRIVATE_FILE.test(name); }

  private async callBucket(action: string, init: RequestInit) {
    const res = await fetch(`${this.bucket!.url}/functions/v1/calque-files/${action}`, {
      ...init, method: 'POST',
      headers: { 'x-calque-server': this.bucket!.serverKey, ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`Stockage des fichiers ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  async put(kind: FileKind, name: string, mime: string, data: Buffer, size?: { width: number; height: number }) {
    if (!validName(name)) throw new Error('Invalid file name');
    if (kind === 'asset' && await this.exists(name)) return;
    await this.db.remove('files', `name=eq.${encodeURIComponent(name)}`);
    const inBucket = this.useBucket(name);
    try {
      // The row first: it checks the workspace and its quota before anything is stored.
      await this.db.insert('files', {
        name, kind, mime, data: inBucket ? null : '\\x' + data.toString('hex'), size: data.length, in_storage: inBucket,
        width: size?.width ?? null, height: size?.height ?? null,
      });
    } catch (e) {
      if (/quota/.test((e as Error).message)) throw new Error('Ton espace Calque est plein (50 Mo d’images et d’exports).');
      throw e;
    }
    if (!inBucket) return;
    try {
      await this.callBucket('put', { headers: { 'x-kind': kind, 'x-name': name, 'x-mime': mime }, body: new Uint8Array(data) });
    } catch (e) {
      await this.db.remove('files', `name=eq.${encodeURIComponent(name)}`).catch(() => undefined);
      throw e;
    }
  }

  private async exists(name: string) {
    return (await this.db.select<{ name: string }>('files', `name=eq.${encodeURIComponent(name)}&select=name`)).length > 0;
  }

  async get(kind: FileKind, name: string) {
    if (!validName(name)) return null;
    const [r] = await this.db.rpc<{ mime: string; data: string | null; in_storage?: boolean }[]>('calque_file', { p_name: name, p_kind: kind });
    if (!r) return null;
    if (r.data != null) return { mime: r.mime, data: Buffer.from(r.data.replace(/^\\x/, ''), 'hex') };
    if (!r.in_storage || !this.bucket) return null;
    const res = await fetch(`${this.bucket.url}/storage/v1/object/public/calque-files/${kind}/${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    return { mime: r.mime, data: Buffer.from(await res.arrayBuffer()) };
  }

  async list(kind: FileKind, prefix: string) {
    if (!/^[\w.-]{0,60}$/.test(prefix)) return [];
    const rows = await this.db.select<{ name: string }>('files', `name=like.${encodeURIComponent(prefix)}*&kind=eq.${kind}&select=name&order=name.asc&limit=500`);
    return rows.map((r) => r.name);
  }

  async remove(kind: FileKind, name: string) {
    if (!validName(name)) return;
    const gone = await this.db.select<{ name: string; in_storage?: boolean }>('files', `name=eq.${encodeURIComponent(name)}&kind=eq.${kind}&select=name,in_storage`);
    await this.db.remove('files', `name=eq.${encodeURIComponent(name)}&kind=eq.${kind}`);
    // Only the owner could see the row, so only the owner removes the bytes.
    if (gone[0]?.in_storage && this.bucket) {
      await this.callBucket('remove', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, name }) }).catch(() => undefined);
    }
  }
}
