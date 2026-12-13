/**
 * Free photo retouching, done on the server with the native canvas (no paid AI service):
 * - extendImage: more background around a photo (Photoshop "canvas size" + content fill, Canva "Magic Expand"
 *   for simple backgrounds): blurred stretch, mirror, edge colour or a flat colour.
 * - upscaleImage: classic enlargement (multi-step high quality resampling + unsharp mask). It makes a small photo
 *   usable at a larger size without the blocky look; it does not invent detail like an AI upscaler.
 * - retouchArea: removes a small object, spot, watermark or text on a fairly even background (inpainting by
 *   inward diffusion from the edges of the area, then matching grain). Big objects on busy backgrounds need an
 *   AI service.
 */
import { createCanvas, loadImage, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
import { applyAdjust, hashNoise } from '../core/adjust';

export class ImageOpError extends Error {}

const MAX_SIDE = 6000;

function canvasOf(img: { width: number; height: number }, w = img.width, h = img.height) {
  const c = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  return { c, x: c.getContext('2d') as SKRSContext2D };
}

export async function extendImage(buf: Buffer, pad: { top: number; right: number; bottom: number; left: number }, mode: 'blur' | 'mirror' | 'edge' | 'color', color = '#ffffff') {
  const img = await loadImage(buf);
  const W = img.width + pad.left + pad.right, H = img.height + pad.top + pad.bottom;
  if (W > MAX_SIDE || H > MAX_SIDE) throw new ImageOpError(`Result too large (${W}×${H}, max ${MAX_SIDE})`);
  const { c, x } = canvasOf({ width: W, height: H });
  const ox = pad.left, oy = pad.top;
  if (mode === 'color') { x.fillStyle = color; x.fillRect(0, 0, W, H); }
  else if (mode === 'blur') {
    // The photo stretched to cover the new frame, heavily blurred: reads as an out-of-focus continuation.
    const k = Math.max(W / img.width, H / img.height) * 1.08;
    x.filter = `blur(${Math.max(12, Math.min(W, H) * 0.035)}px)`;
    x.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
    x.filter = 'none';
  } else if (mode === 'mirror') {
    for (let ty = -1; ty <= 1; ty++) for (let tx = -1; tx <= 1; tx++) {
      x.save();
      x.translate(ox + tx * img.width + (tx ? img.width : 0), oy + ty * img.height + (ty ? img.height : 0));
      x.scale(tx ? -1 : 1, ty ? -1 : 1);
      x.drawImage(img, 0, 0);
      x.restore();
    }
    x.filter = `blur(${Math.max(4, Math.min(W, H) * 0.006)}px)`;
    x.drawImage(c, 0, 0);
    x.filter = 'none';
  } else {
    // Edge: stretch the outermost rows/columns outwards.
    x.drawImage(img, 0, 0, img.width, 1, ox, 0, img.width, oy);
    x.drawImage(img, 0, img.height - 1, img.width, 1, ox, oy + img.height, img.width, pad.bottom);
    x.drawImage(img, 0, 0, 1, img.height, 0, oy, ox, img.height);
    x.drawImage(img, img.width - 1, 0, 1, img.height, ox + img.width, oy, pad.right, img.height);
    x.drawImage(img, 0, 0, 1, 1, 0, 0, ox, oy);
    x.drawImage(img, img.width - 1, 0, 1, 1, ox + img.width, 0, pad.right, oy);
    x.drawImage(img, 0, img.height - 1, 1, 1, 0, oy + img.height, ox, pad.bottom);
    x.drawImage(img, img.width - 1, img.height - 1, 1, 1, ox + img.width, oy + img.height, pad.right, pad.bottom);
    x.filter = `blur(${Math.max(6, Math.min(W, H) * 0.01)}px)`;
    x.drawImage(c, 0, 0);
    x.filter = 'none';
  }
  // Original on top, with a feathered edge so the seam does not show.
  const feather = Math.max(2, Math.min(img.width, img.height) * 0.02);
  const { c: m, x: mx } = canvasOf(img);
  mx.drawImage(img, 0, 0);
  mx.globalCompositeOperation = 'destination-in';
  const edges: [number, number, number, number, boolean][] = [
    [0, 0, 0, feather, pad.top > 0], [0, img.height, 0, img.height - feather, pad.bottom > 0],
    [0, 0, feather, 0, pad.left > 0], [img.width, 0, img.width - feather, 0, pad.right > 0],
  ];
  for (const [x0, y0, x1, y1, on] of edges) {
    if (!on) continue;
    const g = mx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    mx.fillStyle = g;
    mx.fillRect(0, 0, img.width, img.height);
  }
  x.drawImage(m, ox, oy);
  return mode === 'color' ? c.encode('png') : c.encode('jpeg', 92);
}

export async function upscaleImage(buf: Buffer, factor: number) {
  const img = await loadImage(buf);
  const W = Math.round(img.width * factor), H = Math.round(img.height * factor);
  if (W > MAX_SIDE || H > MAX_SIDE) throw new ImageOpError(`Result too large (${W}×${H}, max ${MAX_SIDE})`);
  // Steps of ≤1.5x keep edges smoother than one big jump.
  let cur: Canvas | typeof img = img;
  let cw = img.width, ch = img.height;
  while (cw < W || ch < H) {
    const nw = Math.min(W, Math.round(cw * 1.5)), nh = Math.min(H, Math.round(ch * 1.5));
    const { c, x } = canvasOf({ width: nw, height: nh });
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(cur as never, 0, 0, nw, nh);
    cur = c; cw = nw; ch = nh;
  }
  const out = cur as Canvas;
  applyAdjust(out as never, { sharpen: Math.min(60, 20 + factor * 10), clarity: 6 }, 1, (w, h) => createCanvas(w, h) as never);
  const hasAlpha = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { buffer: hasAlpha ? await out.encode('png') : await out.encode('jpeg', 93), width: W, height: H };
}

/** Area in fractions (0-1) of the image. */
export interface Area { x: number; y: number; width: number; height: number; shape?: 'rect' | 'ellipse' }

export async function retouchArea(buf: Buffer, areas: Area[]) {
  const img = await loadImage(buf);
  const W = img.width, H = img.height;
  const { c, x } = canvasOf(img);
  x.drawImage(img, 0, 0);
  const data = x.getImageData(0, 0, W, H);
  const px = data.data;
  const unknown = new Uint8Array(W * H);
  for (const a of areas) {
    const x0 = Math.max(0, Math.floor(a.x * W)), y0 = Math.max(0, Math.floor(a.y * H));
    const x1 = Math.min(W, Math.ceil((a.x + a.width) * W)), y1 = Math.min(H, Math.ceil((a.y + a.height) * H));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
    for (let y = y0; y < y1; y++) for (let xx = x0; xx < x1; xx++) {
      if (a.shape === 'ellipse' && ((xx - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1) continue;
      unknown[y * W + xx] = 1;
    }
  }
  let todo = unknown.reduce((s, v) => s + v, 0);
  if (!todo) throw new ImageOpError('Empty area');
  if (todo > W * H * 0.25) throw new ImageOpError('Area too large for a clean retouch (max a quarter of the photo): crop or use a photo without the object');
  // Onion peel: fill the unknown border ring by ring from the known neighbours (weighted by distance).
  const known = new Uint8Array(W * H).map((_, i) => (unknown[i] ? 0 : 1));
  let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
  for (let i = 0; i < W * H; i++) if (unknown[i]) { const y = (i / W) | 0, xx = i % W; if (xx < bx0) bx0 = xx; if (xx > bx1) bx1 = xx; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  const R = 2;
  while (todo > 0) {
    const ring: number[] = [];
    for (let y = by0; y <= by1; y++) for (let xx = bx0; xx <= bx1; xx++) {
      const i = y * W + xx;
      if (known[i]) continue;
      if ((xx > 0 && known[i - 1]) || (xx < W - 1 && known[i + 1]) || (y > 0 && known[i - W]) || (y < H - 1 && known[i + W])) ring.push(i);
    }
    if (!ring.length) break;
    for (const i of ring) {
      const y = (i / W) | 0, xx = i % W;
      let r = 0, g = 0, b = 0, wsum = 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const X = xx + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X;
        if (!known[j]) continue;
        const w = 1 / (dx * dx + dy * dy + 0.5);
        r += px[j * 4] * w; g += px[j * 4 + 1] * w; b += px[j * 4 + 2] * w; wsum += w;
      }
      if (wsum) { px[i * 4] = r / wsum; px[i * 4 + 1] = g / wsum; px[i * 4 + 2] = b / wsum; px[i * 4 + 3] = 255; }
    }
    for (const i of ring) known[i] = 1;
    todo -= ring.length;
  }
  // Match the surrounding grain so the patch is not suspiciously smooth.
  let varSum = 0, n = 0;
  for (let i = 0; i < W * H; i += 7) {
    if (unknown[i] || i % W === 0 || i % W === W - 1) continue;
    const d = px[i * 4] - px[(i + 1) * 4];
    varSum += d * d; n++;
  }
  const amp = Math.min(18, Math.sqrt(varSum / Math.max(1, n)) * 0.7);
  for (let i = 0; i < W * H; i++) {
    if (!unknown[i]) continue;
    const nz = (hashNoise(i % W, (i / W) | 0, 11) - 0.5) * amp;
    for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.max(0, Math.min(255, px[i * 4 + k] + nz));
  }
  x.putImageData(data, 0, 0);
  const isPng = buf.subarray(0, 4).toString('hex') === '89504e47';
  return isPng ? c.encode('png') : c.encode('jpeg', 93);
}
