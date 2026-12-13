import type { TextLayer, Paint } from './schema';

export interface Rect { x: number; y: number; width: number; height: number }
export interface UnsafeZone extends Rect { label: string }

export interface CanvasPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  /** Minimum distance between important content and the canvas edge. */
  margin: number;
  /** Areas covered by platform UI: text there gets hidden. */
  unsafe: UnsafeZone[];
  /** Smallest font size (px, at canvas scale) that stays readable where the design is seen. */
  minReadableFont: number;
  /** Size from which a text counts as display type (title, price) rather than reading text. Default 2 x minReadableFont. */
  displayFont?: number;
  /** Advice on text quantity, used by the linter. */
  maxWordsPerText?: number;
  /** Advice on the total number of words on the canvas (Rams: as little design as possible). */
  maxWordsTotal?: number;
  /** Columns of the layout grid (Müller-Brockmann): put blocks on column edges. */
  gridColumns?: number;
  /** Minimum share of the canvas left empty (0-1). Default 0.2. */
  minWhitespace?: number;
  /** Printed format: bleed, 300 dpi photos and hairline checks apply. */
  print?: boolean;
  tips: string[];
}

export const CANVAS_PRESETS: CanvasPreset[] = [
  {
    id: 'youtube_thumbnail', label: 'Miniature YouTube', width: 1280, height: 720, margin: 48,
    maxWordsTotal: 5, gridColumns: 12, unsafe: [{ x: 1280 - 200, y: 720 - 80, width: 200, height: 80, label: 'Badge durée de la vidéo' }],
    minReadableFont: 56, maxWordsPerText: 5,
    tips: [
      'Seen at ~168 px wide on mobile: one focal point, ≤ 4 words of text, huge type.',
      'Thumbnail text must not repeat the title: it carries the other half of the story.',
      'Keep the bottom-right corner clear (duration badge).',
    ],
  },
  {
    id: 'instagram_post', label: 'Post Instagram carré', width: 1080, height: 1080, margin: 64,
    maxWordsTotal: 30, gridColumns: 6, unsafe: [], minReadableFont: 24, displayFont: 72,
    tips: ['Profile grids center-crop to 1:1: keep key content central.'],
  },
  {
    id: 'instagram_portrait', label: 'Post Instagram portrait', width: 1080, height: 1350, margin: 64,
    maxWordsTotal: 30, gridColumns: 6, unsafe: [], minReadableFont: 24, displayFont: 72,
    tips: ['Grid shows a 3:4 crop: keep text away from top and bottom 90 px.'],
  },
  {
    id: 'carousel', label: 'Carrousel (Instagram / LinkedIn)', width: 1080, height: 1350, margin: 80,
    maxWordsTotal: 60, gridColumns: 6, unsafe: [
      { x: 0, y: 0, width: 1080, height: 60, label: 'Rogné dans la grille du profil' },
      { x: 0, y: 1350 - 60, width: 1080, height: 60, label: 'Rogné dans la grille du profil' },
    ],
    minReadableFont: 34, maxWordsPerText: 40,
    tips: [
      'One idea per slide; slide 1 is the hook, the last slide the call to action.',
      'Keep the same margins, fonts and title position on every slide so the swipe feels continuous.',
    ],
  },
  {
    id: 'story', label: 'Story / Reels / Shorts', width: 1080, height: 1920, margin: 64,
    maxWordsTotal: 20, gridColumns: 4, unsafe: [
      { x: 0, y: 0, width: 1080, height: 250, label: 'Profil et barre de progression' },
      { x: 0, y: 1920 - 340, width: 1080, height: 340, label: 'Légende, son et bouton répondre' },
      { x: 1080 - 150, y: 900, width: 150, height: 1920 - 340 - 900, label: 'Boutons j\'aime / partage (Reels, Shorts)' },
    ],
    minReadableFont: 44,
    tips: ['Keep text in the central column x 64–930, y 250–1580: the right rail and the caption cover the rest.'],
  },
  {
    id: 'tiktok_cover', label: 'Couverture TikTok', width: 1080, height: 1920, margin: 64,
    maxWordsTotal: 20, gridColumns: 4, unsafe: [
      { x: 0, y: 0, width: 1080, height: 150, label: 'Onglets TikTok' },
      { x: 0, y: 1920 - 300, width: 1080, height: 300, label: 'Légende' },
      { x: 1080 - 140, y: 150, width: 140, height: 1920 - 450, label: 'Boutons j\'aime / commentaires' },
    ],
    minReadableFont: 44,
    tips: ['Right-side icon rail covers ~140 px.'],
  },
  {
    id: 'whatsapp_status', label: 'Statut WhatsApp', width: 1080, height: 1920, margin: 64,
    maxWordsTotal: 25, gridColumns: 4, unsafe: [
      { x: 0, y: 0, width: 1080, height: 200, label: 'Barre de progression et nom du contact' },
      { x: 0, y: 1920 - 220, width: 1080, height: 220, label: 'Champ « Répondre »' },
    ],
    minReadableFont: 40,
    tips: ['Seen full screen for a few seconds: one offer, a big title, the number or "Écris-moi" clearly visible above the reply field.'],
  },
  {
    id: 'facebook_cover', label: 'Couverture Facebook', width: 820, height: 312, margin: 24,
    maxWordsTotal: 15, gridColumns: 12, unsafe: [
      { x: 0, y: 0, width: 90, height: 312, label: 'Rogné sur mobile' },
      { x: 820 - 90, y: 0, width: 90, height: 312, label: 'Rogné sur mobile' },
    ],
    minReadableFont: 22, tips: ['Mobile crops both sides: keep content in the center ~640 px.'],
  },
  {
    id: 'linkedin_post', label: 'Post LinkedIn', width: 1200, height: 627, margin: 40,
    maxWordsTotal: 30, gridColumns: 12, unsafe: [], minReadableFont: 32, tips: [],
  },
  {
    id: 'x_post', label: 'Image X / Twitter', width: 1200, height: 675, margin: 40,
    maxWordsTotal: 30, gridColumns: 12, unsafe: [], minReadableFont: 32, tips: ['Timeline previews center-crop.'],
  },
  {
    id: 'pinterest_pin', label: 'Épingle Pinterest', width: 1000, height: 1500, margin: 60,
    maxWordsTotal: 40, gridColumns: 6, unsafe: [], minReadableFont: 24, displayFont: 72, tips: ['Put the value proposition in the top third.'],
  },
  {
    id: 'flyer_a5', label: 'Flyer A5 (impression)', width: 1748, height: 2480, margin: 118,
    maxWordsTotal: 60, gridColumns: 6, print: true, unsafe: [], minReadableFont: 34, tips: ['Print: keep 5 mm (≈ 59 px) bleed-safe on top of the margin.'],
  },
  {
    id: 'flyer_a4', label: 'Flyer / affiche A4 (impression)', width: 2480, height: 3508, margin: 165,
    maxWordsTotal: 80, gridColumns: 6, print: true, unsafe: [], minReadableFont: 40, tips: ['Print at 300 dpi: background to the edge, keep text 5 mm (≈ 59 px) inside the margin.'],
  },
  {
    id: 'poster', label: 'Affiche', width: 1080, height: 1528, margin: 72,
    maxWordsTotal: 40, gridColumns: 6, unsafe: [], minReadableFont: 24, displayFont: 64, tips: [],
  },
  {
    id: 'logo', label: 'Logo carré', width: 1000, height: 1000, margin: 100,
    maxWordsTotal: 5, gridColumns: 4, unsafe: [], minReadableFont: 40, tips: ['Must stay legible at 64 px: few words, simple shapes.'],
  },
];

export const getCanvasPreset = (id: string | null | undefined) =>
  CANVAS_PRESETS.find((p) => p.id === id);

/** Fallback rules for custom sizes. */
export function genericPreset(width: number, height: number): CanvasPreset {
  const m = Math.round(Math.min(width, height) * 0.05);
  return {
    id: 'custom', label: 'Personnalisé', width, height, margin: m, unsafe: [],
    minReadableFont: Math.round(Math.min(width, height) * 0.03), tips: [],
  };
}

export type TextStyle = Partial<Pick<TextLayer,
  'fontFamily' | 'fontWeight' | 'fill' | 'strokes' | 'shadow' | 'glow' | 'extrude' |
  'background' | 'letterSpacing' | 'lineHeight' | 'textTransform' |
  'bevel' | 'innerStroke' | 'textureFill' | 'curve' | 'gradientFill' | 'material3d'>>;

export interface TextStylePreset {
  id: string;
  label: string;
  use: string;
  style: TextStyle;
}

const solid = (color: string): Paint => ({ type: 'solid', color });
const linear = (angle: number, ...colors: string[]): Paint => ({
  type: 'linear', angle,
  stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color })),
});

/**
 * Effect sizes are relative to a 100 px font and scaled to the layer's
 * font size when applied (see scaleStyle), so a preset looks the same at any size.
 */
export const TEXT_STYLE_PRESETS: TextStylePreset[] = [
  {
    id: 'youtube_impact', label: 'YouTube Impact', use: 'Miniatures, titres courts très lisibles',
    style: {
      fontFamily: 'Anton', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0, lineHeight: 1.0,
      fill: solid('#ffffff'), strokes: [{ color: '#000000', width: 6 }],
      shadow: { color: 'rgba(0,0,0,0.55)', blur: 0, x: 5, y: 6 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'gold_3d', label: 'Gold 3D', use: 'Annonces premium, récompenses, chiffres-clés',
    style: {
      fontFamily: 'Archivo Black', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.01, lineHeight: 1.0,
      fill: linear(90, '#fff6c9', '#f5c542', '#b8860b', '#ffe38a'), strokes: [{ color: '#5a3a06', width: 2.5 }],
      shadow: { color: 'rgba(0,0,0,0.55)', blur: 14, x: 0, y: 10 }, glow: null,
      extrude: { depth: 11, angle: 70, color: '#6b4508' }, background: null,
    },
  },
  {
    id: 'sport_bold', label: 'Sport Bold', use: 'Sport, matchs, événements, affiches dynamiques',
    style: {
      fontFamily: 'Teko', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.01, lineHeight: 0.88,
      fill: linear(90, '#ffffff', '#dfe7ff'), strokes: [{ color: '#0a1a3a', width: 4 }, { color: '#ffd400', width: 3.5 }],
      shadow: { color: 'rgba(0,0,0,0.5)', blur: 0, x: 6, y: 6 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'clean_studio', label: 'Clean Studio', use: 'Produit, studio, marque, présentation sobre',
    style: {
      fontFamily: 'Inter', fontWeight: 800, textTransform: 'none', letterSpacing: -0.04, lineHeight: 1.02,
      fill: solid('#ffffff'), strokes: [],
      shadow: { color: 'rgba(0,0,0,0.28)', blur: 24, x: 0, y: 8 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'neon', label: 'Neon Glow', use: 'Fonds sombres, nuit, musique, covers TikTok',
    style: {
      fontFamily: 'Righteous', fontWeight: 400, textTransform: 'none', letterSpacing: 0.02, lineHeight: 1.1,
      fill: solid('#fff0fb'), strokes: [{ color: '#ff3fd2', width: 2 }],
      shadow: null, glow: { color: '#ff3fd2', blur: 22, strength: 3 }, extrude: null, background: null,
    },
  },
  {
    id: 'youtube_yellow', label: 'Jaune contour noir', use: 'Miniatures, mot-choc',
    style: {
      fontFamily: 'Luckiest Guy', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.01, lineHeight: 1.0,
      fill: solid('#ffd400'), strokes: [{ color: '#000000', width: 7 }],
      shadow: null, glow: null, extrude: { depth: 7, angle: 60, color: '#000000' }, background: null,
    },
  },
  {
    id: 'sticker', label: 'Sticker découpé', use: 'Texte sur photo chargée',
    style: {
      fontFamily: 'Lilita One', fontWeight: 400, textTransform: 'none', letterSpacing: 0, lineHeight: 1.05,
      fill: solid('#1a1a2e'), strokes: [{ color: '#ffffff', width: 9 }],
      shadow: { color: 'rgba(0,0,0,0.35)', blur: 10, x: 0, y: 5 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'comic_pop', label: 'BD / Comic', use: 'Ton fun, gaming',
    style: {
      fontFamily: 'Bangers', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.03, lineHeight: 1.0,
      fill: linear(90, '#fff36b', '#ffb800'), strokes: [{ color: '#111111', width: 5 }],
      shadow: null, glow: null, extrude: { depth: 9, angle: 50, color: '#d7261e' }, background: null,
    },
  },
  {
    id: 'retro_3d', label: 'Rétro 3D', use: 'Années 80, gaming, événements',
    style: {
      fontFamily: 'Bungee', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.02, lineHeight: 1.05,
      fill: linear(90, '#fff7d6', '#ffc15e'), strokes: [{ color: '#2b1b3d', width: 3 }],
      shadow: null, glow: null, extrude: { depth: 14, angle: 45, color: '#ff4f81' }, background: null,
    },
  },
  {
    id: 'horror_blood', label: 'Horreur sang', use: 'Horreur, Halloween, creepypasta',
    style: {
      fontFamily: 'Creepster', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.04, lineHeight: 1.0,
      fill: linear(90, '#ff4a3d', '#c40000'), strokes: [{ color: '#0a0000', width: 4 }],
      shadow: null, glow: { color: 'rgba(255,0,0,0.6)', blur: 24, strength: 2 }, extrude: null, background: null,
    },
  },
  {
    id: 'horror_protocol', label: 'Protocole (machine à écrire)', use: 'Horreur analogique, dossiers, rapports',
    style: {
      fontFamily: 'Special Elite', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.08, lineHeight: 1.2,
      fill: solid('#e8e2d0'), strokes: [],
      shadow: { color: 'rgba(0,0,0,0.8)', blur: 6, x: 0, y: 3 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'luxury_gold', label: 'Luxe doré', use: 'Événements, mariage, premium',
    style: {
      fontFamily: 'Cinzel', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.12, lineHeight: 1.15,
      fill: linear(90, '#fff3c4', '#d4a73a', '#8a6414'), strokes: [],
      shadow: { color: 'rgba(0,0,0,0.5)', blur: 8, x: 0, y: 4 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'elegant_serif', label: 'Élégant serif', use: 'Citations, éditorial, affiches',
    style: {
      fontFamily: 'Playfair Display', fontWeight: 900, textTransform: 'none', letterSpacing: -0.02, lineHeight: 1.05,
      fill: solid('#ffffff'), strokes: [],
      shadow: { color: 'rgba(0,0,0,0.45)', blur: 14, x: 0, y: 4 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'clean_bold', label: 'Moderne net', use: 'Business, tuto, LinkedIn',
    style: {
      fontFamily: 'Montserrat', fontWeight: 900, textTransform: 'none', letterSpacing: -0.03, lineHeight: 1.05,
      fill: solid('#111827'), strokes: [], shadow: null, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'gradient_pop', label: 'Dégradé pop', use: 'Réseaux sociaux, promo',
    style: {
      fontFamily: 'Poppins', fontWeight: 800, textTransform: 'none', letterSpacing: -0.02, lineHeight: 1.05,
      fill: linear(0, '#ff3d77', '#ff9a3d'), strokes: [{ color: '#ffffff', width: 4 }],
      shadow: { color: 'rgba(0,0,0,0.3)', blur: 12, x: 0, y: 6 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'news_banner', label: 'Bandeau info', use: 'Annonce, breaking news, sous-titre',
    style: {
      fontFamily: 'Oswald', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.02, lineHeight: 1.1,
      fill: solid('#ffffff'), strokes: [], shadow: null, glow: null, extrude: null,
      background: { color: '#e11d2e', paddingX: 22, paddingY: 10, radius: 6 },
    },
  },
  {
    id: 'marker', label: 'Marqueur', use: 'Annotations, ton perso',
    style: {
      fontFamily: 'Permanent Marker', fontWeight: 400, textTransform: 'none', letterSpacing: 0, lineHeight: 1.1,
      fill: solid('#ffffff'), strokes: [{ color: '#000000', width: 4 }],
      shadow: null, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'chrome_3d', label: 'Chrome 3D', use: 'Métal/chrome, titres premium, gaming, sport',
    style: {
      fontFamily: 'Archivo Black', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.01, lineHeight: 1.0,
      // True metallic chrome: curved bevel + studio-horizon reflection computed per pixel from the SDF normals.
      fill: solid('#c7ced8'),
      material3d: { type: 'chrome', gloss: 0.9, lightAngle: 120 },
      // Only a thin metallic edge on the face (no thick sticker outline).
      strokes: [{ color: '#2a3340', width: 1.5 }],
      // Deep red 3D, only as back relief (straight down).
      extrude: { depth: 14, angle: 90, color: '#6a0000', gradient: { startColor: '#ff3b3b', endColor: '#3a0000' }, shading: 0.5 },
      // Contact shadow glued to the letters, not a separate blurred ellipse.
      shadow: { color: 'rgba(0,0,0,0.55)', blur: 4, x: 0, y: 4 }, glow: null, background: null,
    },
  },
  {
    id: 'leather_patch', label: 'Patch cuir cousu', use: 'Badge, écusson, mode, outdoor, vintage',
    style: {
      fontFamily: 'Lilita One', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.01, lineHeight: 1.02,
      // Tooled-leather surface: a warm top sheen fading to a deep worn bottom, clipped into the letters.
      fill: solid('#7a4a1f'),
      gradientFill: { type: 'linear', angle: 90, stops: [
        { offset: 0, color: '#c08a4e' }, { offset: 0.35, color: '#8a5a2b' }, { offset: 0.72, color: '#5e3818' }, { offset: 1, color: '#3f2410' },
      ] },
      // The cut edge of the patch (dark, slightly uneven look via a mid stroke).
      strokes: [{ color: '#241405', width: 3 }],
      // Puffy tooled leather: bumped grain + bombed profile + edge darkening, all from the SDF relief.
      material3d: { type: 'leather', gloss: 0.4, depth: 1.1, lightAngle: 120 },
      // Cream topstitch running parallel to the edge (true inner contour via the distance field).
      innerStroke: { color: '#efdcb0', width: 2, inset: 9, dash: [7, 6], opacity: 0.95 },
      // Soft shadow of the patch sitting on fabric.
      shadow: { color: 'rgba(0,0,0,0.42)', blur: 12, x: 0, y: 7 }, glow: null, extrude: null, background: null,
    },
  },
  {
    id: 'arcade_3d', label: 'Arcade 3D', use: 'Rétro gaming, années 80, événements fun',
    style: {
      fontFamily: 'Bungee', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.02, lineHeight: 1.05,
      // Glossy plastic face: a bright top sheen to a saturated gold bottom.
      fill: solid('#ffcf5c'),
      gradientFill: { type: 'linear', angle: 90, stops: [
        { offset: 0, color: '#ffffff' }, { offset: 0.3, color: '#ffe9a0' }, { offset: 0.6, color: '#ffc04a' }, { offset: 1, color: '#ff8f1f' },
      ] },
      // Double contour: dark keyline + cyan neon rim.
      strokes: [{ color: '#1a0f2e', width: 2.5 }, { color: '#19e3ff', width: 3 }],
      // Rounded glossy plastic.
      bevel: { depth: 6, angle: 120, highlightColor: 'rgba(255,255,255,0.95)', shadowColor: 'rgba(60,20,10,0.5)', softness: 3, style: 'inner' },
      // Deep magenta 3D body as back relief.
      extrude: { depth: 16, angle: 90, color: '#7a0040', gradient: { startColor: '#ff5fbf', endColor: '#3a0030' }, shading: 0.55 },
      // Subtle cyan halo + contact shadow.
      glow: { color: 'rgba(25,227,255,0.55)', blur: 16, strength: 1 },
      curve: 10, shadow: { color: 'rgba(0,0,0,0.5)', blur: 6, x: 0, y: 6 }, background: null,
    },
  },
  {
    id: 'balloon_3d', label: 'Balloon 3D', use: 'Fun, kids, sale/promo, pop, gaming cartoon',
    style: {
      fontFamily: 'Lilita One', fontWeight: 400, textTransform: 'uppercase', letterSpacing: 0.01, lineHeight: 1.0,
      // Inflated glossy plastic: vivid orange base relit as a dome with a bright specular and rim light.
      fill: solid('#ff7a00'),
      gradientFill: { type: 'linear', angle: 90, stops: [
        { offset: 0, color: '#ffb800' }, { offset: 1, color: '#e63900' },
      ] },
      material3d: { type: 'balloon', gloss: 0.9, lightAngle: 125 },
      // Soft floating drop shadow.
      strokes: [], glow: null, extrude: null, background: null,
      shadow: { color: 'rgba(120,30,0,0.35)', blur: 18, x: 0, y: 11 },
    },
  },
];

export const getTextStylePreset = (id: string) => TEXT_STYLE_PRESETS.find((p) => p.id === id);

/** Scales size-dependent effect values from the 100 px reference to `fontSize`. */
export function scaleStyle(style: TextStyle, fontSize: number): TextStyle {
  const k = fontSize / 100;
  const r = (n: number) => Math.round(n * k * 10) / 10;
  return {
    ...style,
    strokes: style.strokes?.map((s) => ({ ...s, width: r(s.width) })),
    shadow: style.shadow && { ...style.shadow, blur: r(style.shadow.blur), x: r(style.shadow.x), y: r(style.shadow.y) },
    glow: style.glow && { ...style.glow, blur: Math.max(1, r(style.glow.blur)) },
    extrude: style.extrude && { ...style.extrude, depth: Math.max(1, r(style.extrude.depth)) },
    bevel: style.bevel && { ...style.bevel, depth: Math.max(1, r(style.bevel.depth)), softness: r(style.bevel.softness) },
    innerStroke: style.innerStroke && {
      ...style.innerStroke,
      width: Math.max(0.5, r(style.innerStroke.width)),
      inset: r(style.innerStroke.inset),
      dash: style.innerStroke.dash?.map((d) => r(d)),
    },
    textureFill: style.textureFill && {
      ...style.textureFill,
      offsetX: r(style.textureFill.offsetX),
      offsetY: r(style.textureFill.offsetY),
    },
    background: style.background && {
      ...style.background,
      paddingX: r(style.background.paddingX),
      paddingY: r(style.background.paddingY),
      radius: r(style.background.radius),
    },
  };
}

export interface Palette { id: string; label: string; colors: string[]; mood: string }

export const PALETTES: Palette[] = [
  { id: 'yt_punch', label: 'YouTube punch', colors: ['#ffd400', '#000000', '#ffffff', '#e11d2e'], mood: 'Énergique, clic' },
  { id: 'night_neon', label: 'Néon nuit', colors: ['#0b0420', '#ff3fd2', '#3ff3ff', '#fff0fb'], mood: 'Nuit, musique, gaming' },
  { id: 'horror', label: 'Horreur', colors: ['#050505', '#7a0000', '#ff2a2a', '#e8e2d0'], mood: 'Peur, tension' },
  { id: 'analog_horror', label: 'Horreur analogique', colors: ['#0d0f0c', '#2e3a2c', '#c9c2a8', '#9dff6a'], mood: 'VHS, protocole, archives' },
  { id: 'clean_blue', label: 'Bleu pro', colors: ['#0f172a', '#2563eb', '#e0e7ff', '#ffffff'], mood: 'Business, confiance' },
  { id: 'sunset', label: 'Coucher de soleil', colors: ['#2b1b3d', '#ff4f81', '#ff9a3d', '#fff7d6'], mood: 'Chaleureux, rétro' },
  { id: 'gold_black', label: 'Noir et or', colors: ['#0a0a0a', '#d4a73a', '#f5f0e8', '#8a6414'], mood: 'Luxe, premium' },
  { id: 'fresh', label: 'Frais', colors: ['#06373a', '#16c79a', '#f8f5e4', '#ff6b4a'], mood: 'Santé, nature, food' },
];

export const SPACING_SCALE = [4, 8, 16, 24, 32, 48, 64, 96, 128];
