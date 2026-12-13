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

export const MIME_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', json: 'application/json' };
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

export class SupabaseFiles implements FileStorage {
  constructor(private db: Rest) {}

  async put(kind: FileKind, name: string, mime: string, data: Buffer, size?: { width: number; height: number }) {
    if (!validName(name)) throw new Error('Invalid file name');
    if (kind === 'asset' && await this.exists(name)) return;
    await this.db.remove('files', `name=eq.${encodeURIComponent(name)}`);
    await this.db.insert('files', {
      name, kind, mime, data: '\\x' + data.toString('hex'), width: size?.width ?? null, height: size?.height ?? null,
    });
  }

  private async exists(name: string) {
    return (await this.db.select<{ name: string }>('files', `name=eq.${encodeURIComponent(name)}&select=name`)).length > 0;
  }

  async get(kind: FileKind, name: string) {
    if (!validName(name)) return null;
    const [r] = await this.db.select<{ mime: string; data: string }>('files', `name=eq.${encodeURIComponent(name)}&kind=eq.${kind}&select=mime,data`);
    if (!r) return null;
    return { mime: r.mime, data: Buffer.from(r.data.replace(/^\\x/, ''), 'hex') };
  }

  async list(kind: FileKind, prefix: string) {
    if (!/^[\w.-]{0,60}$/.test(prefix)) return [];
    const rows = await this.db.select<{ name: string }>('files', `name=like.${encodeURIComponent(prefix)}*&kind=eq.${kind}&select=name&order=name.asc&limit=500`);
    return rows.map((r) => r.name);
  }

  async remove(kind: FileKind, name: string) {
    if (!validName(name)) return;
    await this.db.remove('files', `name=eq.${encodeURIComponent(name)}&kind=eq.${kind}`);
  }
}
