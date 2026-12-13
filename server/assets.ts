import { createHash } from 'node:crypto';
import { loadImage, type Image } from '@napi-rs/canvas';
import { SupabaseFiles, type FileStorage } from './files';
import { parseIconSrc } from '../core/icons';
import { iconSvg, sizedSvg } from './icons';
import { trackStockUse } from './stock';

const ICON_RASTER = 1024;
import { MIME_BY_EXT } from './files';

// Hosted functions reject request bodies above ~4.5 MB; the editor downsizes photos before upload.
export const MAX_ASSET_BYTES = 15 * 1024 * 1024;

function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf.subarray(0, 3).toString('ascii') === 'GIF') return 'gif';
  return null;
}

/** Refuses URLs that point at the server's own machine or private network. */
export function publicUrl(url: string): URL {
  const u = new URL(url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) URLs');
  const h = u.hostname.replace(/^\[|\]$/g, '');
  if (h === 'localhost' || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|f[cd]|fe80)/i.test(h)) {
    throw new Error('Private network addresses are not allowed');
  }
  return u;
}

export interface StoredAsset { src: string; width: number; height: number; bytes: number }

// Decoded images, shared by every workspace: an asset name is a content hash, so the same name is the same image.
const images = new Map<string, Image>();

export class Assets {
  private images = images;
  /**
   * salt: the workspace id in hosted mode. Names then depend on the workspace too, so nobody can find
   * out whether another workspace holds a given image, and nobody can guess a name from the picture.
   */
  constructor(private files: FileStorage, private salt = '') {}

  /** Hosted studio: files live in the database, where a file can be read by anyone who knows its name. */
  get hosted() { return this.files instanceof SupabaseFiles; }

  /** A file name that depends on this workspace (salt) and a key, so it cannot be found from the key alone. */
  privateName(prefix: string, key: string, ext: string) {
    return `${prefix}${createHash('sha256').update(`${this.salt}|${process.env.CALQUE_SERVER_KEY ?? ''}|${key}`).digest('hex').slice(0, 40)}.${ext}`;
  }

  /** Stores a non-image file (an uploaded font) under a workspace-salted content name. */
  async saveFile(buf: Buffer, ext: string, mime: string) {
    const name = `${createHash('sha1').update(this.salt).update(buf).digest('hex').slice(0, this.salt ? 32 : 20)}.${ext}`;
    await this.files.put('asset', name, mime, buf);
    return `/assets/${name}`;
  }

  async save(buf: Buffer): Promise<StoredAsset> {
    if (buf.length > MAX_ASSET_BYTES) throw new Error(`Image too large (max ${MAX_ASSET_BYTES / 1024 / 1024} MB)`);
    const ext = sniff(buf);
    if (!ext) throw new Error('Unsupported image: PNG, JPEG, WebP or GIF only');
    const img = await loadImage(buf);
    const name = `${createHash('sha1').update(this.salt).update(buf).digest('hex').slice(0, this.salt ? 32 : 20)}.${ext}`;
    await this.files.put('asset', name, MIME_BY_EXT[ext], buf, { width: img.width, height: img.height });
    const src = `/assets/${name}`;
    this.images.set(src, img);
    return { src, width: img.width, height: img.height, bytes: buf.length };
  }

  async importFromUrl(url: string): Promise<StoredAsset> {
    const u = publicUrl(url);
    // An explicit client name: some image CDNs refuse anonymous requests.
    const res = await fetch(u, { signal: AbortSignal.timeout(20000), redirect: 'follow', headers: { 'user-agent': 'CalqueStudio/1.0 (image import)', accept: 'image/*' } });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    if (Number(res.headers.get('content-length') ?? 0) > MAX_ASSET_BYTES) throw new Error('Image too large');
    const asset = await this.save(Buffer.from(await res.arrayBuffer()));
    void trackStockUse(url);
    return asset;
  }

  /** Raw bytes of a stored asset, or null. */
  async getBuffer(src: string): Promise<Buffer | null> {
    if (!src.startsWith('/assets/')) return null;
    const f = await this.files.get('asset', src.slice('/assets/'.length));
    return f ? f.data : null;
  }

  /** Loads every asset src into the in-memory cache used by the server renderer. */
  async preload(srcs: string[]) {
    await Promise.all(srcs.map(async (src) => {
      if (this.images.has(src)) return;
      const icon = parseIconSrc(src);
      if (icon) {
        // Rasterized once, large: icons stay sharp when drawn smaller at any export scale.
        try { this.images.set(src, await loadImage(Buffer.from(sizedSvg(await iconSvg(icon.prefix, icon.name, icon.color), ICON_RASTER)))); } catch { /* missing_image */ }
        return;
      }
      if (!src.startsWith('/assets/')) return;
      const f = await this.files.get('asset', src.slice('/assets/'.length));
      if (!f) return;
      try { this.images.set(src, await loadImage(f.data)); } catch { /* reported as missing_image */ }
    }));
  }

  get = (src: string) => this.images.get(src);

  async has(src: string) {
    return src.startsWith('/assets/') && !!(await this.files.get('asset', src.slice('/assets/'.length)));
  }

  /**
   * Cuts the subject out of a stored image and stores the result as a new PNG asset, auto-cropping the
   * fully-transparent margins so the subject is tight in the frame. `frac` gives the subject's opaque bounds
   * as fractions of the untrimmed cut-out, so a caller can keep the subject where it was on the canvas.
   */
  async removeBackground(src: string): Promise<StoredAsset & { trimmed: boolean; frac: { x: number; y: number; width: number; height: number } }> {
    if (!src.startsWith('/assets/')) throw new Error('Only images imported into the studio can be cut out');
    const f = await this.files.get('asset', src.slice('/assets/'.length));
    if (!f) throw new Error(`Image not found: ${src}`);
    const { removeBackground } = await import('./matting');
    const cut = await removeBackground(f.data);
    const asset = await this.save(cut.buffer);
    return { ...asset, trimmed: cut.trimmed, frac: cut.frac };
  }
}
