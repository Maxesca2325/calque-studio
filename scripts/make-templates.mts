// Builds the showcase templates (templates/*.stak). Subjects are drawn here, on a busy backdrop, then cut out
// by the studio's own background removal, so every template ships a real cut-out with its original kept.
// Run: npx tsx scripts/make-templates.mts   (needs the ISNet model: downloaded on first run)
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { applyOps, type Operation } from '../core/ops';
import { SCHEMA_VERSION, type Document } from '../core/schema';
import { STAK_FORMAT, STAK_VERSION, fontRefs, type StakFile } from '../core/stak';
import { removeBackground } from '../server/matting';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates');
type G = SKRSContext2D;

function rand(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
}

/** A cluttered room-like backdrop, so the cut-out has real work to do. */
function backdrop(g: G, w: number, h: number, a: string, b: string, seed: number) {
  const lg = g.createLinearGradient(0, 0, w, h);
  lg.addColorStop(0, a); lg.addColorStop(1, b);
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  const r = rand(seed);
  // Clutter stays in the outer band: the subject sits in the middle and must not touch it.
  for (let i = 0; i < 40; i++) {
    const x = r() * w, y = r() * h, rad = 16 + r() * 50;
    const dx = (x - w / 2) / (w * 0.42), dy = (y - h / 2) / (h * 0.46);
    if (Math.hypot(dx, dy) < 1.15) continue;
    g.fillStyle = `hsla(${Math.round(r() * 360)},40%,${40 + Math.round(r() * 30)}%,${0.2 + r() * 0.3})`;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(0, h * 0.78, w, h * 0.22);
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 4;
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(0, h * (0.15 + i * 0.13)); g.lineTo(w * 0.3, h * (0.15 + i * 0.13)); g.stroke(); }
}

function trophy(): Buffer {
  const W = 900, H = 1000;
  const c = createCanvas(W, H); const g = c.getContext('2d');
  backdrop(g, W, H, '#5b6b7a', '#2c3440', 7);
  const gold = (x0: number, x1: number) => {
    const lg = g.createLinearGradient(x0, 0, x1, 0);
    lg.addColorStop(0, '#8a5a00'); lg.addColorStop(0.35, '#ffe27a'); lg.addColorStop(0.55, '#f5b81c'); lg.addColorStop(1, '#7a4a00');
    return lg;
  };
  // base
  g.fillStyle = '#2a1d12'; g.fillRect(270, 800, 360, 110);
  g.fillStyle = gold(270, 630); g.fillRect(330, 830, 240, 44);
  g.fillStyle = '#3a2817'; g.fillRect(300, 760, 300, 50);
  // stem
  g.fillStyle = gold(400, 500); g.beginPath(); g.moveTo(410, 760); g.lineTo(490, 760); g.lineTo(470, 600); g.lineTo(430, 600); g.closePath(); g.fill();
  g.beginPath(); g.ellipse(450, 600, 70, 22, 0, 0, Math.PI * 2); g.fill();
  // handles
  g.strokeStyle = gold(150, 750); g.lineWidth = 34; g.lineCap = 'round';
  g.beginPath(); g.arc(235, 320, 95, Math.PI * 0.45, Math.PI * 1.55); g.stroke();
  g.beginPath(); g.arc(665, 320, 95, -Math.PI * 0.55, Math.PI * 0.55); g.stroke();
  // cup
  g.fillStyle = gold(220, 680);
  g.beginPath(); g.moveTo(220, 170); g.lineTo(680, 170); g.bezierCurveTo(680, 470, 580, 580, 450, 590); g.bezierCurveTo(320, 580, 220, 470, 220, 170); g.closePath(); g.fill();
  g.fillStyle = '#fff3b0'; g.beginPath(); g.ellipse(450, 170, 230, 34, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#b07a08'; g.beginPath(); g.ellipse(450, 176, 205, 24, 0, 0, Math.PI * 2); g.fill();
  // shine + star
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.ellipse(310, 330, 26, 110, -0.15, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff8d6'; g.beginPath();
  for (let i = 0; i < 10; i++) { const rr = i % 2 ? 26 : 62; const a = -Math.PI / 2 + i * Math.PI / 5; g[i ? 'lineTo' : 'moveTo'](470 + Math.cos(a) * rr, 360 + Math.sin(a) * rr); }
  g.closePath(); g.fill();
  return c.toBuffer('image/jpeg', 90);
}

function basketball(): Buffer {
  const W = 900, H = 900;
  const c = createCanvas(W, H); const g = c.getContext('2d');
  backdrop(g, W, H, '#7a4b2a', '#2b1a10', 11);
  const cx = 450, cy = 440, R = 330;
  const rg = g.createRadialGradient(cx - 120, cy - 140, 30, cx, cy, R);
  rg.addColorStop(0, '#ffb067'); rg.addColorStop(0.55, '#f06a12'); rg.addColorStop(1, '#8a3200');
  g.fillStyle = rg; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  g.strokeStyle = '#2a1206'; g.lineWidth = 14;
  g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.stroke();
  g.beginPath(); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
  g.beginPath(); g.ellipse(cx - R * 0.95, cy, R * 0.62, R * 1.1, 0, -Math.PI / 2, Math.PI / 2); g.stroke();
  g.beginPath(); g.ellipse(cx + R * 0.95, cy, R * 0.62, R * 1.1, 0, Math.PI / 2, Math.PI * 1.5); g.stroke();
  for (let i = 0; i < 2600; i++) { const a = Math.random() * Math.PI * 2; const d = Math.random() * R; g.fillStyle = 'rgba(60,20,0,0.18)'; g.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2, 2); }
  g.restore();
  const hl = g.createRadialGradient(cx - 150, cy - 170, 5, cx - 150, cy - 170, 160);
  hl.addColorStop(0, 'rgba(255,255,255,0.45)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  return c.toBuffer('image/jpeg', 90);
}

function perfume(): Buffer {
  const W = 800, H = 1000;
  const c = createCanvas(W, H); const g = c.getContext('2d');
  backdrop(g, W, H, '#9aa7a0', '#4d5a55', 23);
  // body
  const glass = g.createLinearGradient(170, 0, 630, 0);
  glass.addColorStop(0, '#d8a24a'); glass.addColorStop(0.3, '#ffd88a'); glass.addColorStop(0.7, '#e09a2c'); glass.addColorStop(1, '#8c5512');
  g.fillStyle = glass;
  const r = 70, x = 170, y = 380, w = 460, h = 540;
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.65)'; g.lineWidth = 6; g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(215, 420, 34, 440);
  // label
  g.fillStyle = 'rgba(255,250,240,0.92)'; g.fillRect(260, 560, 280, 170);
  g.fillStyle = '#3a2614'; g.font = '700 56px serif'; g.textAlign = 'center'; g.fillText('AMBRE', 400, 640);
  g.font = '400 24px serif'; g.fillText('EAU DE PARFUM', 400, 690);
  // neck + cap
  g.fillStyle = '#c9a25a'; g.fillRect(340, 320, 120, 70);
  const cap = g.createLinearGradient(290, 0, 510, 0);
  cap.addColorStop(0, '#5c3d0a'); cap.addColorStop(0.4, '#f2d27a'); cap.addColorStop(1, '#6b470c');
  g.fillStyle = cap; g.fillRect(290, 140, 220, 190);
  g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(320, 150, 22, 170);
  return c.toBuffer('image/jpeg', 90);
}

async function cutout(original: Buffer) { return { original, cut: await removeBackground(original) }; }

const blank = (preset: string, width: number, height: number): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 't', name: 't', preset, version: 0, createdAt: '', updatedAt: '',
  canvas: { width, height, background: { type: 'solid', color: '#000000' } }, layers: [],
});

function stak(id: string, meta: Omit<StakFile['meta'], 'exportedAt' | 'generator'>, doc: Document, files: Record<string, Buffer>): [string, StakFile] {
  return [id, {
    format: STAK_FORMAT, stakVersion: STAK_VERSION, schemaVersion: SCHEMA_VERSION,
    meta: { ...meta, exportedAt: new Date().toISOString(), generator: 'Calque Studio' },
    document: { preset: doc.preset, canvas: doc.canvas, layers: doc.layers },
    assets: Object.entries(files).map(([src, buf]) => ({ src, data: buf.toString('base64'), mime: src.endsWith('.png') ? 'image/png' : 'image/jpeg' })),
    fonts: fontRefs(doc.layers),
  }];
}

const build = (preset: string, w: number, h: number, ops: Operation[]) => applyOps(blank(preset, w, h), ops).doc;

const t = await cutout(trophy());
const b = await cutout(basketball());
const p = await cutout(perfume());

const templates = [
  stak('01-youtube-miniature', {
    name: 'Miniature YouTube — Victoire', category: 'YouTube', tags: ['miniature', 'détourage', 'YouTube Impact'],
    description: 'Sujet détouré avec halo, titre YouTube Impact, chiffre Gold 3D. Coin du badge durée laissé libre.',
  }, build('youtube_thumbnail', 1280, 720, [
    { op: 'set_canvas', background: { type: 'radial', stops: [{ offset: 0, color: '#4a1020' }, { offset: 1, color: '#0c0306' }] } },
    { op: 'add', layer: { type: 'shape', id: 'halo', name: 'Halo', shape: 'ellipse', x: 640, y: 20, width: 640, height: 640, blendMode: 'screen',
      fill: { type: 'radial', stops: [{ offset: 0, color: '#ffcf4a' }, { offset: 0.45, color: '#ff7a1a88' }, { offset: 1, color: '#ff000000' }] } } },
    { op: 'add', layer: { type: 'image', id: 'sujet', name: 'Sujet détouré', src: 'tpl:trophy-cut.png', originalSrc: 'tpl:trophy.jpg', x: 700, y: 30, width: 540, height: 600, fit: 'contain',
      shadow: { color: 'rgba(0,0,0,0.6)', blur: 30, x: 0, y: 18 } } },
    { op: 'add', style: 'youtube_impact', layer: { type: 'text', id: 'titre', text: 'J’AI\nGAGNÉ !', x: 64, y: 70, width: 640, height: 400, fontSize: 190, align: 'left' } },
    { op: 'add', style: 'gold_3d', layer: { type: 'text', id: 'chiffre', text: '100 000 €', x: 64, y: 480, width: 620, height: 160, fontSize: 120, align: 'left' } },
  ]), { 'tpl:trophy.jpg': t.original, 'tpl:trophy-cut.png': t.cut }),

  stak('02-affiche-sport', {
    name: 'Affiche Sport — Finale', category: 'Événement', tags: ['affiche', 'fondu', 'mode de fusion', 'Sport Bold'],
    description: 'Ballon détouré qui se fond dans le fond (fondu progressif), lumières en mode Écran, titre Sport Bold.',
  }, build('instagram_portrait', 1080, 1350, [
    { op: 'set_canvas', background: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#0b1a3a' }, { offset: 1, color: '#02040a' }] } },
    { op: 'add', layer: { type: 'shape', id: 'lumiere', name: 'Lumière (Écran)', shape: 'ellipse', x: 420, y: -160, width: 900, height: 900, blendMode: 'screen',
      fill: { type: 'radial', stops: [{ offset: 0, color: '#ff8a1f' }, { offset: 1, color: '#ff8a1f00' }] } } },
    { op: 'add', layer: { type: 'image', id: 'ballon', name: 'Ballon (fondu)', src: 'tpl:ball-cut.png', originalSrc: 'tpl:ball.jpg', x: 190, y: 60, width: 700, height: 700, fit: 'contain',
      gradientFade: { direction: 'bottom', start: 55, intensity: 100 } } },
    { op: 'add', layer: { type: 'shape', id: 'faisceau', name: 'Faisceau (Écran)', x: -200, y: 520, width: 1500, height: 160, rotation: -14, blendMode: 'screen',
      fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#3ff3ff00' }, { offset: 0.5, color: '#3ff3ff66' }, { offset: 1, color: '#3ff3ff00' }] } } },
    { op: 'add', style: 'sport_bold', layer: { type: 'text', id: 'titre', text: 'FINALE', x: 64, y: 720, width: 952, height: 330, fontSize: 330 } },
    { op: 'add', style: 'news_banner', layer: { type: 'text', id: 'date', text: 'SAMEDI 14 JUIN · 20H', x: 170, y: 1080, width: 740, height: 90, fontSize: 52 } },
    { op: 'add', layer: { type: 'text', id: 'lieu', text: 'Palais des sports · Entrée libre', x: 120, y: 1196, width: 840, height: 70, fontSize: 40, fontFamily: 'Inter', fontWeight: 600,
      fill: { type: 'solid', color: '#c9d6ff' }, letterSpacing: 0.02 } },
  ]), { 'tpl:ball.jpg': b.original, 'tpl:ball-cut.png': b.cut }),

  stak('03-flyer-produit', {
    name: 'Flyer Produit — Promo', category: 'Produit', tags: ['flyer', 'détourage', 'ombre douce', 'Clean Studio'],
    description: 'Produit détouré avec ombre douce, hiérarchie marque / titre / offre / prix / bouton.',
  }, build('instagram_post', 1080, 1080, [
    { op: 'set_canvas', background: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#f6efe6' }, { offset: 1, color: '#e7d7c4' }] } },
    { op: 'add', layer: { type: 'shape', id: 'disque', name: 'Disque', shape: 'ellipse', x: 520, y: 170, width: 560, height: 560, fill: { type: 'solid', color: '#ecc9a0' } } },
    { op: 'add', layer: { type: 'image', id: 'produit', name: 'Produit détouré', src: 'tpl:perfume-cut.png', originalSrc: 'tpl:perfume.jpg', x: 560, y: 150, width: 460, height: 575, fit: 'contain',
      shadow: { color: 'rgba(60,35,10,0.32)', blur: 46, x: 0, y: 34 } } },
    { op: 'add', layer: { type: 'text', id: 'marque', text: 'MAISON ÉLÉA', x: 80, y: 110, width: 420, height: 56, fontSize: 36, fontFamily: 'Inter', fontWeight: 600, align: 'left',
      letterSpacing: 0.22, fill: { type: 'solid', color: '#6b4f3a' } } },
    { op: 'add', style: 'clean_studio', layer: { type: 'text', id: 'titre', text: 'Ambre\nSolaire', x: 80, y: 180, width: 470, height: 300, fontSize: 150, align: 'left' } },
    { op: 'update', id: 'titre', props: { fill: { type: 'solid', color: '#2b1d14' }, shadow: { color: 'rgba(90,55,20,0.18)', blur: 18, x: 0, y: 6 } } },
    { op: 'add', layer: { type: 'shape', id: 'pastille', name: 'Pastille offre', x: 80, y: 530, width: 330, height: 150, radius: 30, fill: { type: 'solid', color: '#2b1d14' },
      rotation: -4 } },
    { op: 'add', style: 'gold_3d', layer: { type: 'text', id: 'offre', text: '-30 %', x: 96, y: 545, width: 298, height: 120, fontSize: 110, rotation: -4 } },
    { op: 'group', ids: ['pastille', 'offre'], groupId: 'badge-offre' },
    { op: 'add', layer: { type: 'text', id: 'prix', text: '49 € au lieu de 70 €', x: 80, y: 730, width: 460, height: 60, fontSize: 40, fontFamily: 'Inter', fontWeight: 600, align: 'left',
      fill: { type: 'solid', color: '#4a3526' } } },
    { op: 'add', layer: { type: 'shape', id: 'bouton', name: 'Bouton', x: 80, y: 840, width: 380, height: 100, radius: 50, fill: { type: 'solid', color: '#2b1d14' } } },
    { op: 'add', layer: { type: 'text', id: 'cta', text: 'Commander', x: 80, y: 840, width: 380, height: 100, fontSize: 42, fontFamily: 'Inter', fontWeight: 800,
      fill: { type: 'solid', color: '#ffffff' } } },
    { op: 'group', ids: ['bouton', 'cta'], groupId: 'bouton-commander' },
  ]), { 'tpl:perfume.jpg': p.original, 'tpl:perfume-cut.png': p.cut }),

  stak('04-cover-tiktok', {
    name: 'Cover TikTok / Reels — Néon', category: 'TikTok', tags: ['story', 'Neon Glow', 'zones de sécurité'],
    description: 'Titre Neon Glow et formes lumineuses, tout le texte dans la zone visible (hors légende et boutons TikTok).',
  }, build('tiktok_cover', 1080, 1920, [
    { op: 'set_canvas', background: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#16023a' }, { offset: 1, color: '#020008' }] } },
    { op: 'add', layer: { type: 'shape', id: 'anneau', name: 'Anneau néon', shape: 'ellipse', x: 150, y: 330, width: 640, height: 640, fill: null,
      stroke: { color: '#3ff3ff', width: 10 }, shadow: { color: '#3ff3ff', blur: 40, x: 0, y: 0 } } },
    { op: 'add', layer: { type: 'shape', id: 'brume', name: 'Brume (Écran)', shape: 'ellipse', x: -100, y: 900, width: 1100, height: 700, blendMode: 'screen',
      fill: { type: 'radial', stops: [{ offset: 0, color: '#ff3fd255' }, { offset: 1, color: '#ff3fd200' }] } } },
    { op: 'add', layer: { type: 'text', id: 'episode', text: 'ÉPISODE 03', x: 120, y: 230, width: 700, height: 70, fontSize: 48, fontFamily: 'Inter', fontWeight: 800,
      letterSpacing: 0.3, fill: { type: 'solid', color: '#3ff3ff' } } },
    { op: 'add', style: 'neon', layer: { type: 'text', id: 'titre', text: 'NUIT\nBLANCHE', x: 70, y: 500, width: 800, height: 520, fontSize: 210 } },
    { op: 'add', layer: { type: 'text', id: 'accroche', text: 'Tu choisis la suite.\nVote en commentaire.', x: 100, y: 1150, width: 740, height: 170, fontSize: 56,
      fontFamily: 'Inter', fontWeight: 800, fill: { type: 'solid', color: '#ffffff' }, lineHeight: 1.2 } },
    { op: 'add', layer: { type: 'shape', id: 'pastille', name: 'Pastille', x: 170, y: 1400, width: 600, height: 110, radius: 55, fill: { type: 'solid', color: '#ff3fd2' },
      shadow: { color: '#ff3fd2', blur: 36, x: 0, y: 0 } } },
    { op: 'add', layer: { type: 'text', id: 'cta', text: 'PARTIE 2 →', x: 170, y: 1400, width: 600, height: 110, fontSize: 56, fontFamily: 'Inter', fontWeight: 800,
      fill: { type: 'solid', color: '#ffffff' }, letterSpacing: 0.06 } },
  ]), {}),
];

await mkdir(OUT, { recursive: true });
for (const [id, s] of templates) {
  await writeFile(join(OUT, `${id}.stak`), JSON.stringify(s));
  console.log(id, Math.round(JSON.stringify(s).length / 1024), 'Ko');
}
