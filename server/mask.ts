// Server-side painted masks for image layers: build a mask from a shape/text/path silhouette, or invert one.
// The mask is a PNG whose alpha keeps the image pixels (destination-in in the renderer).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Document, ImageLayer, Layer } from '../core/schema';
import type { Assets } from './assets';
import { NotFoundError, type Store } from './store';
import { renderToBuffer } from './renderer';

export class MaskError extends Error {}

const MASK_MAX = 1600;

function getImage(doc: Document, id: string): ImageLayer {
  const l = doc.layers.find((x) => x.id === id);
  if (!l) throw new NotFoundError(`no layer with id "${id}"`);
  if (l.type !== 'image') throw new MaskError(`"${id}" is not a top-level image layer`);
  return l;
}

/** Renders one layer, opaque and white, into the image's local box; its alpha becomes the mask. */
async function silhouette(image: ImageLayer, layer: Layer, feather: number, assets: Assets) {
  const clone = structuredClone(layer) as Layer;
  clone.x -= image.x;
  clone.y -= image.y;
  clone.opacity = 1;
  clone.blendMode = 'normal';
  clone.backdropBlur = undefined;
  clone.blur = feather > 0 ? feather : undefined;
  if ('fill' in clone) (clone as { fill: unknown }).fill = { type: 'solid', color: '#ffffff' };
  if ('stroke' in clone) (clone as { stroke: unknown }).stroke = null;
  if ('shadow' in clone) (clone as { shadow: unknown }).shadow = null;
  const temp: Document = {
    ...image2doc(image), layers: [clone],
  };
  const scale = Math.min(1, MASK_MAX / Math.max(image.width, image.height));
  const { buffer } = await renderToBuffer(temp, scale, 'png');
  return (await assets.save(buffer)).src;
}

function image2doc(image: ImageLayer): Document {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1, id: 'mask', name: 'mask', preset: null, version: 0, createdAt: now, updatedAt: now,
    canvas: { width: Math.round(image.width), height: Math.round(image.height), background: { type: 'solid', color: 'transparent' } },
    layers: [],
  };
}

export async function maskImageFromLayer(store: Store, assets: Assets, projectId: string, imageId: string, fromId: string, feather: number) {
  const doc = await store.doc(projectId);
  const image = getImage(doc, imageId);
  const from = doc.layers.find((l) => l.id === fromId);
  if (!from) throw new NotFoundError(`no layer with id "${fromId}"`);
  if (from.id === image.id) throw new MaskError('from_layer must be a different layer');
  const src = await silhouette(image, from, feather, assets);
  const r = await store.mutate(projectId, [{ op: 'update', id: imageId, props: { paintMask: src } }], 'agent');
  return { version: r.doc.version, paintMask: src };
}

export async function maskImageFromPath(store: Store, assets: Assets, projectId: string, imageId: string, d: string, fillRule: 'nonzero' | 'evenodd', feather: number) {
  const doc = await store.doc(projectId);
  const image = getImage(doc, imageId);
  const shape: Layer = {
    type: 'shape', id: 'm', shape: 'path', d, fillRule, x: 0, y: 0, width: image.width, height: image.height,
    rotation: 0, opacity: 1, visible: true, locked: false, blendMode: 'normal',
    fill: { type: 'solid', color: '#ffffff' }, stroke: null, radius: 0, shadow: null,
    blur: feather > 0 ? feather : undefined,
  } as unknown as Layer;
  const temp: Document = { ...image2doc(image), layers: [shape] };
  const scale = Math.min(1, MASK_MAX / Math.max(image.width, image.height));
  const { buffer } = await renderToBuffer(temp, scale, 'png');
  const src = (await assets.save(buffer)).src;
  const r = await store.mutate(projectId, [{ op: 'update', id: imageId, props: { paintMask: src } }], 'agent');
  return { version: r.doc.version, paintMask: src };
}

export async function clearImageMask(store: Store, projectId: string, imageId: string) {
  const doc = await store.doc(projectId);
  getImage(doc, imageId);
  const r = await store.mutate(projectId, [{ op: 'update', id: imageId, props: { paintMask: null } }], 'agent');
  return { version: r.doc.version, paintMask: null };
}

export async function invertImageMask(store: Store, assets: Assets, projectId: string, imageId: string) {
  const doc = await store.doc(projectId);
  const image = getImage(doc, imageId);
  if (!image.paintMask) throw new MaskError('this image has no mask to invert');
  const file = await assets.getBuffer(image.paintMask);
  if (!file) throw new MaskError('mask image not found');
  const img = await loadImage(file);
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height);
  for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255 - data.data[i];
  ctx.putImageData(data, 0, 0);
  const src = (await assets.save(await c.encode('png'))).src;
  const r = await store.mutate(projectId, [{ op: 'update', id: imageId, props: { paintMask: src } }], 'agent');
  return { version: r.doc.version, paintMask: src };
}
