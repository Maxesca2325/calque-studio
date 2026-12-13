/**
 * Mockups: the finished design shown in context for a client (Placeit, Canva and Adobe Express mockups).
 * Built from native Calque layers (device body, frame, shadows, fabric), so the mockup itself stays editable.
 */
export const MOCKUPS = {
  phone: 'Smartphone face (story, reel, WhatsApp status or post on screen)',
  instagram_post: 'Post dans le fil Instagram (photo de profil, nom, icônes), sur fond neutre',
  poster_wall: 'Affiche encadrée au mur avec passe-partout et ombre réaliste',
  tshirt: 'T-shirt à plat, visuel imprimé sur la poitrine (marque de vêtements, merch, événement)',
  flyer_desk: 'Flyer posé sur une table, légèrement tourné, ombre douce',
} as const;
export type MockupKind = keyof typeof MOCKUPS;

type L = Record<string, unknown>;
const shadowStack = (k: number) => [
  { color: 'rgba(0,0,0,0.30)', blur: 4 * k, x: 0, y: 2 * k },
  { color: 'rgba(0,0,0,0.18)', blur: 22 * k, x: 0, y: 12 * k },
  { color: 'rgba(0,0,0,0.12)', blur: 60 * k, x: 0, y: 34 * k },
];

const TSHIRT = 'M31 3 C37 8 44 10 50 10 C56 10 63 8 69 3 L92 13 C95 14 97 17 98 20 L100 34 L84 41 L82 36 C81 55 82 78 83 99 C72 100 61 100 50 100 C39 100 28 100 17 99 C18 78 19 55 18 36 L16 41 L0 34 L2 20 C3 17 5 14 8 13 Z';

export interface MockupInput {
  src: string;
  /** Design size in px (aspect ratio). */
  width: number;
  height: number;
  background?: string;
  color?: string;
  handle?: string;
}

/** Fits a w×h box inside maxW×maxH. */
function fit(w: number, h: number, maxW: number, maxH: number) {
  const k = Math.min(maxW / w, maxH / h);
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

export function buildMockup(kind: MockupKind, d: MockupInput): { width: number; height: number; background: L; layers: L[] } {
  const bg = d.background ?? '#ece9e4';
  const W = 1080, H = 1350;
  const soft = { type: 'linear', angle: 90, stops: [{ offset: 0, color: bg }, { offset: 1, color: shade(bg, -0.06) }] };
  switch (kind) {
    case 'phone': {
      const pw = 560, ph = 1140, px = (W - pw) / 2, py = (H - ph) / 2;
      const bezel = 22, sw = pw - bezel * 2, sh = ph - bezel * 2;
      const scr = fit(d.width, d.height, sw, sh);
      const full = scr.w >= sw - 2 && scr.h >= sh - 2;
      return { width: W, height: H, background: soft, layers: [
        { type: 'shape', id: 'phone_body', name: 'Téléphone', shape: 'rect', x: px, y: py, width: pw, height: ph, radius: 86, fill: { type: 'solid', color: '#16171a' }, stroke: { color: '#3a3c42', width: 3 }, shadows: shadowStack(1.4) },
        // A post that is not full screen sits in a light app screen, like in the Instagram feed.
        { type: 'shape', id: 'phone_screen', name: 'Écran', shape: 'rect', x: px + bezel, y: py + bezel, width: sw, height: sh, radius: 66, fill: { type: 'solid', color: full ? '#000000' : '#ffffff' } },
        { type: 'image', id: 'design', name: 'Visuel', src: d.src, x: px + bezel + (sw - scr.w) / 2, y: py + bezel + (sh - scr.h) / 2, width: scr.w, height: scr.h, fit: 'cover', radius: full ? 66 : 0 },
        ...(full ? [{ type: 'shape', id: 'island', name: 'Encoche', shape: 'rect', x: W / 2 - 62, y: py + bezel + 18, width: 124, height: 36, radius: 18, fill: { type: 'solid', color: '#000000' } }] : []),
        { type: 'shape', id: 'button_side', name: 'Bouton', shape: 'rect', x: px + pw - 1, y: py + 250, width: 6, height: 110, radius: 3, fill: { type: 'solid', color: '#2a2c31' } },
        ...(full ? [{ type: 'shape', id: 'glare', name: 'Reflet', shape: 'rect', x: px + bezel, y: py + bezel, width: sw, height: sh, radius: 66, blendMode: 'screen', opacity: 0.35,
          fill: { type: 'linear', angle: 60, stops: [{ offset: 0, color: 'rgba(255,255,255,0.18)' }, { offset: 0.35, color: 'rgba(255,255,255,0)' }, { offset: 1, color: 'rgba(255,255,255,0)' }] } }] : []),
      ] };
    }
    case 'instagram_post': {
      const cw = 900, img = fit(d.width, d.height, cw, cw * 1.25);
      const ch = 104 + img.h + 150;
      const cx = (W - cw) / 2, cy = Math.max(40, (H - ch) / 2);
      const handle = (d.handle ?? 'votre_marque').replace(/^@/, '').slice(0, 30);
      const icon = (id: string, name: string, x: number) => ({ type: 'icon', id, iconName: name, x, y: cy + 104 + img.h + 22, width: 52, height: 52, color: '#111111' });
      return { width: W, height: H, background: soft, layers: [
        { type: 'shape', id: 'card', name: 'Carte', shape: 'rect', x: cx, y: cy, width: cw, height: ch, radius: 18, fill: { type: 'solid', color: '#ffffff' }, shadows: shadowStack(1) },
        { type: 'shape', id: 'avatar', name: 'Photo de profil', shape: 'ellipse', x: cx + 24, y: cy + 24, width: 56, height: 56, fill: { type: 'linear', angle: 45, stops: [{ offset: 0, color: '#f9a825' }, { offset: 1, color: '#d81b60' }] } },
        { type: 'text', id: 'handle', name: 'Nom du compte', text: handle, x: cx + 96, y: cy + 30, width: 600, height: 44, fontFamily: 'Montserrat', fontWeight: 700, fontSize: 30, align: 'left', fill: { type: 'solid', color: '#111111' } },
        { type: 'image', id: 'design', name: 'Visuel', src: d.src, x: cx + (cw - img.w) / 2, y: cy + 104, width: img.w, height: img.h, fit: 'cover' },
        icon('ic_like', 'mdi:heart-outline', cx + 24), icon('ic_comment', 'mdi:chat-outline', cx + 96), icon('ic_send', 'mdi:send-outline', cx + 168), icon('ic_save', 'mdi:bookmark-outline', cx + cw - 76),
      ] };
    }
    case 'poster_wall': {
      const art = fit(d.width, d.height, 600, 820);
      const mat = 56, frame = 22;
      const fw = art.w + 2 * (mat + frame), fh = art.h + 2 * (mat + frame);
      const fx = (W - fw) / 2, fy = Math.max(70, (H - fh) / 2 - 60);
      const wall = d.background ?? '#e9e4dc';
      return { width: W, height: H, background: { type: 'linear', angle: 90, stops: [{ offset: 0, color: shade(wall, 0.03) }, { offset: 0.78, color: wall }, { offset: 0.781, color: shade(wall, -0.2) }, { offset: 1, color: shade(wall, -0.26) }] }, layers: [
        { type: 'shape', id: 'wall_texture', name: 'Texture du mur', shape: 'rect', x: 0, y: 0, width: W, height: H * 0.78, fill: null, pattern: { kind: 'paper', color: '#6b5e4a', size: 28, thickness: 0.25, blendMode: 'multiply', opacity: 0.35 } },
        { type: 'shape', id: 'light', name: 'Lumière', shape: 'ellipse', x: -200, y: -300, width: 1100, height: 1000, blendMode: 'soft-light', fill: { type: 'radial', stops: [{ offset: 0, color: 'rgba(255,248,235,0.9)' }, { offset: 1, color: 'rgba(255,248,235,0)' }] } },
        { type: 'shape', id: 'frame', name: 'Cadre', shape: 'rect', x: fx, y: fy, width: fw, height: fh, fill: { type: 'solid', color: d.color ?? '#1d1b19' }, shadows: [
          { color: 'rgba(0,0,0,0.35)', blur: 6, x: 0, y: 4 }, { color: 'rgba(0,0,0,0.22)', blur: 40, x: 14, y: 30 }, { color: 'rgba(0,0,0,0.10)', blur: 90, x: 30, y: 60 }] },
        { type: 'shape', id: 'mat', name: 'Passe-partout', shape: 'rect', x: fx + frame, y: fy + frame, width: fw - 2 * frame, height: fh - 2 * frame, fill: { type: 'solid', color: '#f7f5f1' }, shadow: { color: 'rgba(0,0,0,0.25)', blur: 10, x: 0, y: 3 } },
        { type: 'image', id: 'design', name: 'Visuel', src: d.src, x: fx + frame + mat, y: fy + frame + mat, width: art.w, height: art.h, fit: 'cover', shadow: { color: 'rgba(0,0,0,0.18)', blur: 3, x: 0, y: 1 } },
        { type: 'shape', id: 'glass', name: 'Reflet du verre', shape: 'rect', x: fx + frame, y: fy + frame, width: fw - 2 * frame, height: fh - 2 * frame, blendMode: 'screen', opacity: 0.5,
          fill: { type: 'linear', angle: 35, stops: [{ offset: 0, color: 'rgba(255,255,255,0.16)' }, { offset: 0.4, color: 'rgba(255,255,255,0)' }, { offset: 1, color: 'rgba(255,255,255,0)' }] } },
      ] };
    }
    case 'tshirt': {
      const tw = 880, th = 900, tx = (W - tw) / 2, ty = (H - th) / 2;
      const tee = d.color ?? '#f4f4f2';
      const print = fit(d.width, d.height, 340, 400);
      return { width: W, height: H, background: soft, layers: [
        { type: 'shape', id: 'tshirt', name: 'T-shirt', shape: 'path', d: TSHIRT, x: tx, y: ty, width: tw, height: th, fill: { type: 'solid', color: tee }, shadows: shadowStack(1.2),
          pattern: { kind: 'noise', color: '#000000', size: 10, thickness: 0.25, blendMode: 'multiply', opacity: 0.18 } },
        { type: 'shape', id: 'collar', name: 'Col', shape: 'path', d: 'M0 0 C20 70 80 70 100 0', x: tx + tw * 0.3, y: ty + th * 0.04, width: tw * 0.4, height: th * 0.07, fill: null, stroke: { color: isDark(tee) ? shade(tee, 0.18) : shade(tee, -0.14), width: 6, lineCap: 'round' } },
        { type: 'image', id: 'design', name: 'Impression', src: d.src, x: W / 2 - print.w / 2, y: ty + th * 0.24, width: print.w, height: print.h, fit: 'cover', blendMode: isDark(tee) ? 'screen' : 'multiply', opacity: 0.94 },
        { type: 'shape', id: 'folds', name: 'Plis du tissu', shape: 'path', d: TSHIRT, x: tx, y: ty, width: tw, height: th, blendMode: 'soft-light', opacity: 0.6,
          fill: { type: 'linear', angle: 0, stops: [{ offset: 0, color: 'rgba(0,0,0,0.35)' }, { offset: 0.2, color: 'rgba(255,255,255,0.25)' }, { offset: 0.5, color: 'rgba(0,0,0,0.08)' }, { offset: 0.8, color: 'rgba(255,255,255,0.25)' }, { offset: 1, color: 'rgba(0,0,0,0.35)' }] } },
      ] };
    }
    case 'flyer_desk': {
      const f = fit(d.width, d.height, 720, 960);
      const table = d.background ?? '#c9b79c';
      return { width: W, height: H, background: { type: 'solid', color: table }, layers: [
        { type: 'shape', id: 'table_texture', name: 'Grain de la table', shape: 'rect', x: 0, y: 0, width: W, height: H, fill: null, pattern: { kind: 'paper', color: '#3d2f1e', size: 40, thickness: 0.35, blendMode: 'multiply', opacity: 0.45, angle: 90 } },
        { type: 'image', id: 'design', name: 'Flyer', src: d.src, x: (W - f.w) / 2, y: (H - f.h) / 2, width: f.w, height: f.h, rotation: -4, fit: 'cover', shadows: shadowStack(1) },
        { type: 'shape', id: 'light', name: 'Lumière', shape: 'rect', x: 0, y: 0, width: W, height: H, blendMode: 'soft-light',
          fill: { type: 'linear', angle: 45, stops: [{ offset: 0, color: 'rgba(255,250,240,0.6)' }, { offset: 1, color: 'rgba(0,0,0,0.35)' }] } },
      ] };
    }
  }
}

function shade(hex: string, k: number) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return hex;
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
function isDark(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 110;
}
