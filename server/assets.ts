import { createHash } from 'node:crypto';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { loadImage, type Image } from '@napi-rs/canvas';
import { ASSETS_DIR, safeJoin } from './paths';

export const MAX_ASSET_BYTES = 15 * 1024 * 1024;

function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (buf.subarray(0, 3).toString('ascii') === 'GIF') return 'gif';
  return null;
}

export interface StoredAsset { src: string; width: number; height: number; bytes: number }

export async function saveAsset(buf: Buffer): Promise<StoredAsset> {
  if (buf.length > MAX_ASSET_BYTES) throw new Error(`Image too large (max ${MAX_ASSET_BYTES / 1024 / 1024} MB)`);
  const ext = sniff(buf);
  if (!ext) throw new Error('Unsupported image: PNG, JPEG, WebP or GIF only');
  const name = `${createHash('sha1').update(buf).digest('hex').slice(0, 20)}.${ext}`;
  await mkdir(ASSETS_DIR, { recursive: true });
  const dest = join(ASSETS_DIR, name);
  try { await access(dest); } catch { await writeFile(dest, buf); }
  const img = await loadImage(buf);
  return { src: `/assets/${name}`, width: img.width, height: img.height, bytes: buf.length };
}

export async function importFromUrl(url: string): Promise<StoredAsset> {
  const u = new URL(url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) URLs');
  const h = u.hostname.replace(/^\[|\]$/g, '');
  if (h === 'localhost' || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|f[cd]|fe80)/i.test(h)) {
    throw new Error('Private network addresses are not allowed');
  }
  const res = await fetch(u, { signal: AbortSignal.timeout(20000), redirect: 'follow' });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_ASSET_BYTES) throw new Error('Image too large');
  return saveAsset(Buffer.from(await res.arrayBuffer()));
}

const images = new Map<string, Image>();

/** Loads every asset src into the in-memory cache used by the server renderer. */
export async function preloadImages(srcs: string[]) {
  await Promise.all(srcs.map(async (src) => {
    if (images.has(src) || !src.startsWith('/assets/')) return;
    const file = safeJoin(ASSETS_DIR, src.slice('/assets/'.length));
    if (!file) return;
    try { images.set(src, await loadImage(file)); } catch { /* reported as missing_image by the renderer */ }
  }));
}

export const getLoadedImage = (src: string) => images.get(src);
