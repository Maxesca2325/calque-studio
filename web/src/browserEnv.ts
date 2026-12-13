import type { Document } from '../../core/schema';
import { clearRenderCache, fontFaces, imageSources, type RenderEnv } from '../../core/render';
import type { FontFamily } from './api';

type Listener = () => void;
const listeners = new Set<Listener>();
export const onAssetsReady = (fn: Listener) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const notify = () => { for (const fn of listeners) fn(); };

const images = new Map<string, HTMLImageElement>();
const loaded = new Set<string>();

function requestImage(src: string) {
  if (images.has(src)) return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => { loaded.add(src); notify(); };
  img.src = src;
  images.set(src, img);
}

export const browserEnv: RenderEnv = {
  createCanvas: (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  },
  getImage: (src) => {
    requestImage(src);
    return loaded.has(src) ? images.get(src) : undefined;
  },
};

let catalogue: FontFamily[] = [];
const fontLoads = new Map<string, Promise<void>>();

export function setFontCatalogue(fonts: FontFamily[]) { catalogue = fonts; }

/** Loads the same TTF the server renders with. Resolves when usable. */
export function loadFont(family: string, weight?: number): Promise<void> {
  const fam = catalogue.find((f) => f.family === family);
  if (!fam) return Promise.resolve();
  const faces = weight === undefined ? fam.weights : [fam.weights.reduce((a, b) => (Math.abs(b.weight - weight) < Math.abs(a.weight - weight) ? b : a))];
  return Promise.all(faces.map((w) => {
    const key = w.file;
    let p = fontLoads.get(key);
    if (!p) {
      const face = new FontFace(family, `url(/fonts/${w.file})`, { weight: String(w.weight) });
      p = face.load().then((f) => { document.fonts.add(f); }).catch(() => undefined);
      fontLoads.set(key, p);
    }
    return p;
  })).then(() => undefined);
}

/** Fonts uploaded to the design (import_font), served from its assets. */
function loadDocFonts(doc: Document) {
  const out: Promise<void>[] = [];
  for (const f of doc.fonts ?? []) {
    if (fontLoads.has(f.src)) continue;
    const p = new FontFace(f.family, `url(${f.src})`, { weight: String(f.weight) }).load()
      .then((face) => { document.fonts.add(face); }).catch(() => undefined);
    fontLoads.set(f.src, p);
    out.push(p);
  }
  return out;
}

let pending = 0;
/** Starts loading every font and image `doc` needs; re-renders when they arrive. */
export function prepare(doc: Document) {
  for (const src of imageSources(doc)) requestImage(src);
  const custom = loadDocFonts(doc);
  if (custom.length) { pending++; void Promise.all(custom).then(() => { pending--; clearRenderCache(); notify(); }); }
  const missing = fontFaces(doc).filter(({ family }) => !catalogue.length || catalogue.some((f) => f.family === family));
  const loads = missing.map(({ family, weight }) => {
    const before = fontLoads.size;
    const p = loadFont(family, weight);
    return fontLoads.size > before ? p : null;
  }).filter(Boolean);
  if (!loads.length) return;
  pending++;
  void Promise.all(loads).then(() => {
    pending--;
    clearRenderCache();
    notify();
  });
}

export const isLoading = () => pending > 0;
