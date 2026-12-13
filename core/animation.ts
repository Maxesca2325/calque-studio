/**
 * Motion for reels, stories and WhatsApp statuses (Canva "Animate", Adobe Express animations):
 * each layer can enter, leave and loop; the document has a duration and a frame rate.
 * evalMotion() gives a layer's state at a time t; the renderer applies it, so a video frame is drawn by the same
 * engine as the still image.
 */
import { z } from 'zod';

export const ENTER_EFFECTS = ['fade', 'rise', 'drop', 'slide_left', 'slide_right', 'pop', 'zoom_in', 'zoom_out', 'blur_in', 'wipe_right', 'wipe_up', 'typewriter', 'spin'] as const;
export const EXIT_EFFECTS = ['fade', 'sink', 'lift', 'slide_left', 'slide_right', 'shrink', 'zoom_out', 'blur_out', 'wipe_right'] as const;
export const LOOP_EFFECTS = ['pulse', 'float', 'sway', 'spin', 'ken_burns', 'breathe', 'shake'] as const;
export const EASES = ['linear', 'ease_out', 'ease_in_out', 'back_out', 'bounce'] as const;

const Step = (effects: readonly [string, ...string[]]) => z.object({
  effect: z.enum(effects as [string, ...string[]]),
  start: z.number().min(0).max(60).default(0).describe('Seconds from the start of the video (exit: when the exit begins)'),
  duration: z.number().min(0.05).max(10).default(0.6).describe('Seconds'),
  ease: z.enum(EASES).default('ease_out'),
  distance: z.number().min(0).max(2000).optional().describe('Travel in px for rise/drop/slide (default 8% of the canvas)'),
});

export const Animation = z.object({
  enter: Step(ENTER_EFFECTS).optional().describe('How the layer appears. Stagger start times (0, 0.15, 0.3 s…) so elements arrive one after another, title first'),
  exit: Step(EXIT_EFFECTS).optional(),
  loop: z.object({
    effect: z.enum(LOOP_EFFECTS).describe('pulse: gentle scale beat (call to action) · float: up/down drift · sway: small rotation · spin: full turns · ken_burns: slow zoom on a photo · breathe: opacity breath · shake: attention shake'),
    period: z.number().min(0.2).max(20).default(2).describe('Seconds per cycle (ken_burns: whole video)'),
    amount: z.number().min(0).max(100).default(30).describe('Strength 0-100'),
  }).optional(),
}).describe('Motion for video export (export_video): enter, exit and loop');
export type Animation = z.infer<typeof Animation>;

export const Motion = z.object({
  duration: z.number().min(1).max(30).default(6).describe('Video length in seconds (reels/stories: 5-15 s; WhatsApp status ≤ 30 s)'),
  fps: z.union([z.literal(24), z.literal(25), z.literal(30)]).default(30),
}).describe('Video settings of the design');
export type Motion = z.infer<typeof Motion>;

export interface MotionState {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
  rotate: number;
  blur: number;
  /** Fraction of the layer box revealed, and from which side. */
  reveal: { amount: number; dir: 'right' | 'up' } | null;
  /** Fraction of the characters shown (typewriter). */
  chars: number;
}

export const STILL: MotionState = { opacity: 1, dx: 0, dy: 0, scale: 1, rotate: 0, blur: 0, reveal: null, chars: 1 };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
function ease(t: number, e: (typeof EASES)[number]) {
  t = clamp01(t);
  switch (e) {
    case 'linear': return t;
    case 'ease_in_out': return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case 'back_out': { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
    case 'bounce': {
      const n = 7.5625, d = 2.75;
      if (t < 1 / d) return n * t * t;
      if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
      if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
      return n * (t -= 2.625 / d) * t + 0.984375;
    }
    default: return 1 - Math.pow(1 - t, 3);
  }
}

/** State of a layer at time t (seconds). canvasMin = shorter canvas side, for default travel distances. */
export function evalMotion(a: Animation | undefined, t: number, canvasMin: number): MotionState {
  if (!a) return STILL;
  const s: MotionState = { ...STILL };
  const dist = (d?: number) => d ?? canvasMin * 0.08;
  if (a.enter) {
    const e = a.enter;
    const p = ease((t - e.start) / e.duration, e.ease);
    const lin = clamp01((t - e.start) / e.duration);
    const q = 1 - p;
    switch (e.effect) {
      case 'fade': s.opacity *= lin; break;
      case 'rise': s.opacity *= lin; s.dy += dist(e.distance) * q; break;
      case 'drop': s.opacity *= lin; s.dy -= dist(e.distance) * q; break;
      case 'slide_left': s.opacity *= lin; s.dx += dist(e.distance) * 1.5 * q; break;
      case 'slide_right': s.opacity *= lin; s.dx -= dist(e.distance) * 1.5 * q; break;
      case 'pop': s.opacity *= clamp01(lin * 3); s.scale *= 0.4 + 0.6 * p; break;
      case 'zoom_in': s.opacity *= lin; s.scale *= 0.7 + 0.3 * p; break;
      case 'zoom_out': s.opacity *= lin; s.scale *= 1.35 - 0.35 * p; break;
      case 'blur_in': s.opacity *= lin; s.blur += 24 * q; break;
      case 'wipe_right': s.reveal = { amount: p, dir: 'right' }; break;
      case 'wipe_up': s.reveal = { amount: p, dir: 'up' }; break;
      case 'typewriter': s.chars = lin; break;
      case 'spin': s.opacity *= lin; s.rotate += -180 * q; s.scale *= 0.5 + 0.5 * p; break;
    }
  }
  if (a.exit) {
    const e = a.exit;
    const p = ease((t - e.start) / e.duration, e.ease === 'ease_out' ? 'ease_in_out' : e.ease);
    const lin = clamp01((t - e.start) / e.duration);
    if (t >= e.start) switch (e.effect) {
      case 'fade': s.opacity *= 1 - lin; break;
      case 'sink': s.opacity *= 1 - lin; s.dy += dist(e.distance) * p; break;
      case 'lift': s.opacity *= 1 - lin; s.dy -= dist(e.distance) * p; break;
      case 'slide_left': s.opacity *= 1 - lin; s.dx -= dist(e.distance) * 1.5 * p; break;
      case 'slide_right': s.opacity *= 1 - lin; s.dx += dist(e.distance) * 1.5 * p; break;
      case 'shrink': s.opacity *= 1 - lin; s.scale *= 1 - 0.6 * p; break;
      case 'zoom_out': s.opacity *= 1 - lin; s.scale *= 1 + 0.3 * p; break;
      case 'blur_out': s.opacity *= 1 - lin; s.blur += 24 * p; break;
      case 'wipe_right': s.reveal = { amount: 1 - p, dir: 'right' }; break;
    }
  }
  if (a.loop) {
    const l = a.loop;
    const k = l.amount / 100;
    const ph = (t / l.period) * Math.PI * 2;
    switch (l.effect) {
      case 'pulse': s.scale *= 1 + 0.08 * k * (0.5 - 0.5 * Math.cos(ph)); break;
      case 'float': s.dy += Math.sin(ph) * canvasMin * 0.02 * k; break;
      case 'sway': s.rotate += Math.sin(ph) * 8 * k; break;
      case 'spin': s.rotate += (t / l.period) * 360; break;
      case 'ken_burns': s.scale *= 1 + 0.15 * k * clamp01(t / l.period); break;
      case 'breathe': s.opacity *= 1 - 0.5 * k * (0.5 - 0.5 * Math.cos(ph)); break;
      case 'shake': {
        const burst = (t % l.period) < 0.5 ? Math.sin((t % l.period) * Math.PI * 12) * (1 - (t % l.period) / 0.5) : 0;
        s.dx += burst * canvasMin * 0.015 * k; s.rotate += burst * 3 * k; break;
      }
    }
  }
  return s;
}

/** True when the document has any motion to export. */
export function hasMotion(layers: { animation?: Animation; type: string; children?: { animation?: Animation }[] }[]) {
  return layers.some((l) => !!l.animation || (l.type === 'group' && (l.children ?? []).some((c) => !!c.animation)));
}
