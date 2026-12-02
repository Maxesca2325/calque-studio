// Iconify (free public API, no key): search and single-color SVGs, cached in memory.
const API = 'https://api.iconify.design';
/** Clean, consistent sets first; simple-icons covers brand logos (WhatsApp, Instagram…). */
export const ICON_PREFIXES = ['lucide', 'mdi', 'ph', 'tabler', 'simple-icons', 'ri'];

export class IconError extends Error {}

const svgCache = new Map<string, string>();
const SVG_CACHE_MAX = 500;

/** Iconify SVG for `prefix:name`, with currentColor replaced by `#color` (6 hex digits). */
export async function iconSvg(prefix: string, name: string, color: string): Promise<string> {
  if (!/^[a-z0-9-]+$/.test(prefix) || !/^[a-z0-9-]+$/.test(name) || !/^[0-9a-f]{6}$/.test(color)) throw new IconError('Invalid icon');
  const key = `${prefix}:${name}:${color}`;
  const hit = svgCache.get(key);
  if (hit) return hit;
  const res = await fetch(`${API}/${prefix}/${name}.svg?color=%23${color}`, { signal: AbortSignal.timeout(15000) });
  const body = await res.text();
  if (!res.ok || !body.startsWith('<svg')) throw new IconError(`Icon "${prefix}:${name}" not found on Iconify. Use search_icons.`);
  if (svgCache.size >= SVG_CACHE_MAX) svgCache.delete(svgCache.keys().next().value as string);
  svgCache.set(key, body);
  return body;
}

/** Gives the SVG a real pixel size (Iconify uses 1em) that keeps its viewBox ratio: `size` = longest side. */
export function sizedSvg(svg: string, size: number) {
  const vb = /viewBox="[\d.\-]+ [\d.\-]+ ([\d.]+) ([\d.]+)"/.exec(svg);
  const w = vb ? Number(vb[1]) : 1;
  const h = vb ? Number(vb[2]) : 1;
  const k = size / Math.max(w, h);
  return svg.replace(/<svg([^>]*?)\swidth="[^"]*"/, `<svg$1 width="${Math.round(w * k)}"`)
    .replace(/<svg([^>]*?)\sheight="[^"]*"/, `<svg$1 height="${Math.round(h * k)}"`);
}

export async function searchIcons(query: string, limit = 24): Promise<string[]> {
  const q = query.trim().slice(0, 80);
  if (!q) return [];
  const url = `${API}/search?query=${encodeURIComponent(q)}&limit=${Math.max(32, Math.min(limit * 3, 96))}&prefixes=${ICON_PREFIXES.join(',')}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new IconError(`Iconify search failed: HTTP ${res.status}`);
  const icons = ((await res.json()) as { icons?: string[] }).icons ?? [];
  // Iconify returns many weights of the same glyph: prefer the listed sets in order, one style each first.
  const rank = (id: string) => ICON_PREFIXES.indexOf(id.split(':')[0]);
  const plain = icons.filter((id) => !/-(duotone|thin|light|bold|fill|filled|line|outline)$/.test(id));
  const rest = icons.filter((id) => !plain.includes(id));
  return [...plain.sort((a, b) => rank(a) - rank(b)), ...rest].slice(0, Math.min(Math.max(limit, 1), 48));
}
