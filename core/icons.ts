import type { IconLayer } from './schema';

/** Same-origin URL of an Iconify icon in one color, served by the studio (no CORS, no tainted canvas). */
export function iconSrc(l: Pick<IconLayer, 'iconName' | 'color'>) {
  const [prefix, name] = l.iconName.split(':');
  let hex = l.color.slice(1).toLowerCase();
  if (hex.length === 3) hex = hex.replace(/./g, (c) => c + c);
  return `/icons/${prefix}/${name}/${hex}.svg`;
}

/** Parses a src made by iconSrc. */
export function parseIconSrc(src: string) {
  const m = /^\/icons\/([a-z0-9-]+)\/([a-z0-9-]+)\/([0-9a-f]{6})\.svg$/.exec(src);
  return m ? { prefix: m[1], name: m[2], color: m[3] } : null;
}
