// Background removal with ISNet general-use (DIS, Apache-2.0), run on the CPU by onnxruntime.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Canvas, createCanvas, loadImage } from '@napi-rs/canvas';
import type { InferenceSession } from 'onnxruntime-node';

const MODEL_URL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx';
const MODEL_SHA256 = '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a';
const SIZE = 1024;
const MEAN = [0.485, 0.456, 0.406];
/** Longest side of the cut-out PNG: keeps the file under the asset size limit. */
const MAX_OUT = 2560;

const modelDir = () => process.env.STUDIO_MODELS ?? join(tmpdir(), 'calque-models');

async function sha256(file: string) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk as Buffer);
  return h.digest('hex');
}

async function ensureModel(): Promise<string> {
  const dir = modelDir();
  const file = join(dir, 'isnet-general-use.onnx');
  if (existsSync(file)) return file;
  await mkdir(dir, { recursive: true });
  const res = await fetch(MODEL_URL, { signal: AbortSignal.timeout(120_000), redirect: 'follow' });
  if (!res.ok) throw new Error(`Model download failed: HTTP ${res.status}`);
  const part = `${file}.${process.pid}.part`;
  await writeFile(part, Buffer.from(await res.arrayBuffer()));
  if ((await sha256(part)) !== MODEL_SHA256) {
    await rm(part, { force: true });
    throw new Error('Downloaded model does not match its expected checksum');
  }
  await rename(part, file);
  return file;
}

type Ort = typeof import('onnxruntime-node');
const loadOrt = async (): Promise<Ort> => {
  const m = await import('onnxruntime-node');
  return ((m as { default?: Ort }).default ?? m) as Ort;
};

let session: Promise<InferenceSession> | null = null;
function getSession() {
  session ??= (async () => {
    const ort = await loadOrt();
    // Without the arena, memory goes back to the OS after each run (peak ~850 MB instead of growing).
    return ort.InferenceSession.create(await ensureModel(), {
      executionProviders: ['cpu'], enableCpuMemArena: false, enableMemPattern: false, graphOptimizationLevel: 'all',
    });
  })().catch((e) => { session = null; throw e; });
  return session;
}

/** Returns a PNG of the image with its background made transparent, at the original aspect ratio. */
export async function removeBackground(input: Buffer): Promise<Cutout> {
  const img = await loadImage(input);
  const ort = await loadOrt();
  const s = await getSession();

  const small = createCanvas(SIZE, SIZE);
  const sctx = small.getContext('2d');
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(img, 0, 0, SIZE, SIZE);
  const px = sctx.getImageData(0, 0, SIZE, SIZE).data;
  let max = 1;
  for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
  const plane = SIZE * SIZE;
  const tensor = new Float32Array(3 * plane);
  for (let i = 0, p = 0; p < plane; i += 4, p++) {
    tensor[p] = px[i] / max - MEAN[0];
    tensor[plane + p] = px[i + 1] / max - MEAN[1];
    tensor[2 * plane + p] = px[i + 2] / max - MEAN[2];
  }
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', tensor, [1, 3, SIZE, SIZE]) }, [s.outputNames[0]]);
  const pred = out[s.outputNames[0]].data as Float32Array;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of pred) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;

  const maskCanvas = createCanvas(SIZE, SIZE);
  const mctx = maskCanvas.getContext('2d');
  const mask = mctx.createImageData(SIZE, SIZE);
  for (let p = 0; p < plane; p++) mask.data[p * 4 + 3] = Math.round(((pred[p] - lo) / span) * 255);
  mctx.putImageData(mask, 0, 0);

  const k = Math.min(1, MAX_OUT / Math.max(img.width, img.height));
  const W = Math.max(1, Math.round(img.width * k));
  const H = Math.max(1, Math.round(img.height * k));
  const outCanvas = createCanvas(W, H);
  const o = outCanvas.getContext('2d');
  o.imageSmoothingQuality = 'high';
  o.drawImage(img, 0, 0, W, H);
  o.globalCompositeOperation = 'destination-in';
  o.drawImage(maskCanvas, 0, 0, W, H);
  return trim(outCanvas, W, H);
}

export interface Cutout {
  buffer: Buffer; width: number; height: number; trimmed: boolean;
  /** Opaque bounds as fractions (0-1) of the untrimmed cut-out: used to keep the subject in place. */
  frac: { x: number; y: number; width: number; height: number };
}

/** Crops fully-transparent margins so the subject is tight in its box (centre/align at the pixel). */
async function trim(canvas: Canvas, W: number, H: number): Promise<Cutout> {
  const data = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  let minX = W; let minY = H; let maxX = -1; let maxY = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (data[(y * W + x) * 4 + 3] > 8) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  const whole = { x: 0, y: 0, width: 1, height: 1 };
  if (maxX < 0) return { buffer: await canvas.encode('png'), width: W, height: H, trimmed: false, frac: whole };
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const frac = { x: minX / W, y: minY / H, width: tw / W, height: th / H };
  if (tw === W && th === H) return { buffer: await canvas.encode('png'), width: W, height: H, trimmed: false, frac: whole };
  const cut = createCanvas(tw, th);
  cut.getContext('2d').drawImage(canvas, minX, minY, tw, th, 0, 0, tw, th);
  return { buffer: await cut.encode('png'), width: tw, height: th, trimmed: true, frac };
}
