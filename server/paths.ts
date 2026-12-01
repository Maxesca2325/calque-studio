import { join, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The hosted bundle sets __CALQUE_ROOT__ to its own folder, where fonts/ is copied next to it.
export const ROOT = (globalThis as { __CALQUE_ROOT__?: string }).__CALQUE_ROOT__
  ?? join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.STUDIO_DATA ?? join(ROOT, 'data');
export const FONTS_DIR = join(ROOT, 'fonts');
export const ASSETS_DIR = join(DATA, 'assets');
export const EXPORTS_DIR = join(DATA, 'exports');
export const PROJECTS_DIR = join(DATA, 'projects');
export const WEB_DIST = join(ROOT, 'web', 'dist');
export const TEMPLATES_DIR = join(ROOT, 'templates');

/** Resolves `rel` inside `root`, or null if it escapes it. */
export function safeJoin(root: string, rel: string): string | null {
  const full = resolve(root, '.' + sep + decodeURIComponent(rel));
  return full.startsWith(resolve(root) + sep) ? full : null;
}
