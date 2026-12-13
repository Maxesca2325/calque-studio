/**
 * Procedural patterns and textures drawn inside a shape (Canva "textures", Kittl texture overlays):
 * dots, grid, stripes, halftone, noise grain, paper, checker, waves, crosshatch, confetti.
 * Generated, so there is no licence to clear, and seeded, so the editor and the export match.
 */
import { z } from 'zod';
import { hashNoise, type Canvasish } from './adjust';

export const PATTERN_KINDS = ['dots', 'grid', 'stripes', 'halftone', 'noise', 'paper', 'checker', 'waves', 'crosshatch', 'confetti'] as const;

export const Pattern = z.object({
  kind: z.enum(PATTERN_KINDS).describe('dots: polka/dot grid · grid: thin lines · stripes: parallel bands · halftone: dots that grow along a gradient (comic, retro print) · noise: film grain · paper: paper fibres · checker: chequerboard · waves: wavy lines · crosshatch: engraving hatch · confetti: scattered short dashes'),
  color: z.string().describe('Colour of the marks, #rrggbb or rgba()'),
  size: z.number().min(2).max(400).default(24).describe('Cell size in px (dot spacing, stripe period, grain scale for noise/paper)'),
  thickness: z.number().min(0.05).max(0.95).default(0.3).describe('Mark size as a fraction of the cell'),
  angle: z.number().min(-180).max(180).default(0).describe('Rotation of the pattern, degrees (45 = diagonal stripes)'),
  opacity: z.number().min(0).max(1).default(1),
  blendMode: z.enum(['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'darken', 'lighten']).default('normal')
    .describe('multiply for paper/grain on light fills, screen on dark fills, overlay/soft-light for subtle grain'),
  fade: z.enum(['none', 'top', 'bottom', 'left', 'right', 'center']).default('none')
    .describe('Fades the pattern out towards that side (halftone/dots that vanish into the fill)'),
  seed: z.number().int().min(0).max(9999).default(3),
}).describe('Pattern or texture drawn over the shape fill, clipped to the shape');
export type Pattern = z.infer<typeof Pattern>;

type C2D = CanvasRenderingContext2D;

/** One repeatable tile, in device pixels. */
function tile(p: Pattern, k: number, createCanvas: (w: number, h: number) => Canvasish): Canvasish {
  const s = Math.max(2, p.size * k);
  const t = p.thickness;
  const big = p.kind === 'noise' || p.kind === 'paper' || p.kind === 'confetti';
  const W = Math.max(2, Math.round(big ? Math.max(256, s * 8) : p.kind === 'checker' || p.kind === 'crosshatch' ? s * 2 : s));
  const H = W;
  const c = createCanvas(W, H);
  const x = c.getContext('2d') as C2D;
  x.fillStyle = p.color;
  x.strokeStyle = p.color;
  switch (p.kind) {
    case 'dots':
    case 'halftone': {
      x.beginPath(); x.arc(W / 2, H / 2, (s * t) / 2, 0, Math.PI * 2); x.fill(); break;
    }
    case 'grid': {
      const lw = Math.max(1, s * t * 0.15);
      x.fillRect(0, 0, W, lw); x.fillRect(0, 0, lw, H); break;
    }
    case 'stripes': x.fillRect(0, 0, W * t, H); break;
    case 'checker': x.fillRect(0, 0, W / 2, H / 2); x.fillRect(W / 2, H / 2, W / 2, H / 2); break;
    case 'crosshatch': {
      x.lineWidth = Math.max(1, s * t * 0.12);
      x.beginPath(); x.moveTo(0, 0); x.lineTo(W, H); x.moveTo(W, 0); x.lineTo(0, H);
      x.moveTo(-W / 2, H / 2); x.lineTo(W / 2, H * 1.5); x.moveTo(W / 2, -H / 2); x.lineTo(W * 1.5, H / 2); x.stroke(); break;
    }
    case 'waves': {
      x.lineWidth = Math.max(1, s * t * 0.25);
      x.beginPath();
      for (let i = 0; i <= W; i++) { const yy = H / 2 + Math.sin((i / W) * Math.PI * 2) * H * 0.25; if (i) x.lineTo(i, yy); else x.moveTo(i, yy); }
      x.stroke(); break;
    }
    case 'confetti': {
      x.lineCap = 'round';
      x.lineWidth = Math.max(1, s * t * 0.25);
      const n = Math.round((W * H) / (s * s) * 0.6);
      for (let i = 0; i < n; i++) {
        const cx = hashNoise(i, 1, p.seed) * W, cy = hashNoise(i, 2, p.seed) * H, a = hashNoise(i, 3, p.seed) * Math.PI;
        const len = s * (0.25 + 0.3 * hashNoise(i, 4, p.seed));
        x.beginPath(); x.moveTo(cx - Math.cos(a) * len / 2, cy - Math.sin(a) * len / 2); x.lineTo(cx + Math.cos(a) * len / 2, cy + Math.sin(a) * len / 2); x.stroke();
      }
      break;
    }
    case 'noise':
    case 'paper': {
      const img = x.createImageData(W, H);
      const d = img.data;
      const [r, g, b] = rgbOf(p.color);
      const cell = Math.max(1, (p.kind === 'noise' ? p.size / 12 : p.size / 6) * k);
      for (let yy = 0, i = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++, i += 4) {
        let n: number;
        if (p.kind === 'noise') n = hashNoise((xx / cell) | 0, (yy / cell) | 0, p.seed);
        else {
          // Paper: soft blotches + horizontal fibres.
          // Paper: soft blotches at two scales plus a fine tooth, no visible repeat lines.
          const blot = smoothNoise(xx / (cell * 6), yy / (cell * 6), p.seed) * 0.55 + smoothNoise(xx / (cell * 2), yy / (cell * 2), p.seed + 1) * 0.3;
          const tooth = hashNoise(xx, yy, p.seed + 2) * 0.15;
          n = Math.min(1, blot + tooth);
        }
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
        d[i + 3] = Math.round(255 * Math.pow(n, p.kind === 'noise' ? 1 : 2) * Math.min(1, t * 2.2));
      }
      x.putImageData(img, 0, 0);
      break;
    }
  }
  return c;
}

function smoothNoise(x: number, y: number, seed: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hashNoise(x0, y0, seed), b = hashNoise(x0 + 1, y0, seed), c = hashNoise(x0, y0 + 1, seed), d = hashNoise(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function rgbOf(color: string): [number, number, number] {
  const m = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return [+m[1], +m[2], +m[3]];
  let h = color.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const tiles = new Map<string, Canvasish>();

/**
 * Fills the current clip (a w × h box in the current user space) with the pattern. ctx must already be clipped
 * to the shape. scale = device pixels per canvas unit.
 */
export function fillPattern(ctx: C2D, p: Pattern, w: number, h: number, scale: number, createCanvas: (w: number, h: number) => Canvasish) {
  const k = Math.max(0.05, scale);
  const key = JSON.stringify([p.kind, p.color, p.size, p.thickness, p.seed, Math.round(k * 100)]);
  let t = tiles.get(key);
  if (!t) { t = tile(p, k, createCanvas); if (tiles.size > 64) tiles.delete(tiles.keys().next().value as string); tiles.set(key, t); }

  // Draw the pattern on its own buffer (rotation, halftone grading, fade), then composite it.
  const W = Math.max(1, Math.ceil(w * k)), H = Math.max(1, Math.ceil(h * k));
  const buf = createCanvas(W, H);
  const b = buf.getContext('2d') as C2D;
  const pat = b.createPattern(t as unknown as CanvasImageSource, 'repeat');
  if (!pat) return;
  b.save();
  b.translate(W / 2, H / 2);
  b.rotate((p.angle * Math.PI) / 180);
  const R = Math.ceil(Math.sqrt(W * W + H * H));
  b.translate(-R / 2, -R / 2);
  if (p.kind === 'halftone') {
    // Halftone: dots shrink along the gradient (drawn dot by dot so each keeps its own size).
    const s = Math.max(2, p.size * k);
    b.fillStyle = p.color;
    for (let yy = 0; yy < R + s; yy += s) for (let xx = 0; xx < R + s; xx += s) {
      const f = 1 - yy / R; // big at the top of the rotated frame
      const rr = (s * p.thickness) / 2 * (0.15 + 0.85 * f) * 1.6;
      if (rr < 0.3) continue;
      b.beginPath(); b.arc(xx + s / 2, yy + s / 2, Math.min(rr, s * 0.7), 0, Math.PI * 2); b.fill();
    }
  } else {
    b.fillStyle = pat;
    b.fillRect(0, 0, R, R);
  }
  b.restore();
  if (p.fade !== 'none') {
    const g = p.fade === 'center' ? b.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) / 2)
      : b.createLinearGradient(p.fade === 'right' ? 0 : p.fade === 'left' ? W : 0, p.fade === 'bottom' ? 0 : p.fade === 'top' ? H : 0,
        p.fade === 'right' ? W : 0, p.fade === 'bottom' ? H : 0);
    if (p.fade === 'center') { g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); }
    else { g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
    b.globalCompositeOperation = 'destination-in';
    b.fillStyle = g;
    b.fillRect(0, 0, W, H);
  }
  ctx.save();
  ctx.globalAlpha *= p.opacity;
  if (p.blendMode !== 'normal') ctx.globalCompositeOperation = p.blendMode as GlobalCompositeOperation;
  ctx.drawImage(buf as unknown as CanvasImageSource, 0, 0, w, h);
  ctx.restore();
}
