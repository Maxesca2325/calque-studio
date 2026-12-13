// Builds one finished, ready-to-fill template per art style of every niche (templates/<niche>--<style>.stak),
// plus the four showcase templates (01 to 04). Photos are free Unsplash photos already stored in the hosted
// studio (scripts/template-photos.json): the .stak files reference them by URL, so the templates stay small.
// Every text the client must write is a fill-in zone (fillIn: true), every photo is marked to replace.
// Run: npx tsx scripts/make-style-templates.mts
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyOps, type Operation } from '../core/ops';
import { SCHEMA_VERSION, type Document } from '../core/schema';
import { STAK_FORMAT, STAK_VERSION, assetSrcs, fontRefs, type StakFile } from '../core/stak';
import { ART_STYLES } from '../core/artStyles';
import { NICHES } from '../core/niches';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'templates');
const ORIGIN = 'https://calque-studio-psi.vercel.app';
type Photo = { src: string; width: number; height: number; credit: string; cut?: boolean; originalSrc?: string; edges?: Record<string, boolean> };
const PHOTOS: Record<string, Photo> = JSON.parse(await readFile(join(HERE, 'template-photos.json'), 'utf8'));

// ------------------------------------------------------------------ building blocks
type L = Record<string, unknown>;
const add = (layer: L): Operation => ({ op: 'add', layer } as unknown as Operation);
const solid = (color: string) => ({ type: 'solid', color });
const lin = (angle: number, ...stops: [number, string][]) => ({ type: 'linear', angle, stops: stops.map(([offset, color]) => ({ offset, color })) });

interface TextOpts { font?: string; weight?: number; color?: string; align?: 'left' | 'center' | 'right'; lh?: number; ls?: number; role?: string; fill?: boolean; caps?: boolean; valign?: 'top' | 'middle' | 'bottom'; extra?: L }
const WEIGHTS: Record<string, number[]> = { Inter: [400, 600, 800], Montserrat: [400, 700, 800, 900], Poppins: [400, 600, 800], Oswald: [500, 700], 'Playfair Display': [700, 900] };
const weightOf = (font: string, w: number) => { const ws = WEIGHTS[font]; return ws ? ws.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) || (Math.abs(b - w) === Math.abs(a - w) && b > a) ? b : a)) : w; };
function T(id: string, text: string, x: number, y: number, w: number, h: number, size: number, o: TextOpts = {}): Operation {
  return add({
    type: 'text', id, text, x, y, width: w, height: h, fontSize: size, fontFamily: o.font ?? 'Inter', fontWeight: weightOf(o.font ?? 'Inter', o.weight ?? 400),
    fill: solid(o.color ?? '#111111'), align: o.align ?? 'left', verticalAlign: o.valign ?? 'top', lineHeight: o.lh ?? 1.1, letterSpacing: o.ls ?? 0,
    ...(o.caps ? { textTransform: 'uppercase' } : {}), ...(o.role ? { role: o.role } : {}), ...(o.fill !== false ? { fillIn: true } : {}), ...(o.extra ?? {}),
  });
}
const R = (id: string, x: number, y: number, w: number, h: number, fill: unknown, extra: L = {}): Operation =>
  add({ type: 'shape', id, shape: 'rect', x, y, width: w, height: h, fill: typeof fill === 'string' ? solid(fill) : fill, ...extra });
const P = (id: string, d: string, x: number, y: number, w: number, h: number, fill: unknown, extra: L = {}): Operation =>
  add({ type: 'shape', id, shape: 'path', d, x, y, width: w, height: h, fill: typeof fill === 'string' ? solid(fill) : fill, ...extra });

/** A photo from the registry. Cut-outs keep their ratio (fit fill on the true ratio); photos fill their frame (cover). */
function I(id: string, key: string, x: number, y: number, w: number, h: number | null, extra: L = {}): Operation {
  const reg = PHOTOS[key];
  if (!reg) throw new Error(`No photo for ${key}`);
  // full: the uncut photo behind a cut-out (its original), used as a plain framed photo.
  const { full, ...rest } = extra; extra = rest;
  const p: Photo = full && reg.originalSrc ? { src: reg.originalSrc, width: reg.width, height: reg.height, credit: reg.credit } : reg;
  const height = h ?? Math.round((w * p.height) / p.width);
  return add({
    type: 'image', id, src: p.src, x, y, width: w, height, fit: p.cut ? 'fill' : 'cover', fillIn: true, role: 'photo', name: `Photo à remplacer (${p.credit})`,
    ...(p.cut ? { originalSrc: p.originalSrc, subjectEdges: { top: false, bottom: false, left: false, right: false, ...(p.edges ?? {}) } } : {}),
    ...extra,
  });
}

interface Spec {
  niche: string; style: string; name: string; description: string;
  format?: string; width?: number; height?: number;
  bg: unknown; ops: Operation[]; photos: string[]; tags?: string[];
}

// Canvas 1080 × 1350 (Instagram portrait) unless said otherwise.
const W = 1080, H = 1350;

// ------------------------------------------------------------------ the 41 art styles
const SPECS: Spec[] = [
  // ---------------------------------------------------------------- wellness
  {
    niche: 'wellness', style: 'quiet_editorial', name: 'Studio de yoga, éditorial calme', photos: ['wellness/quiet_editorial'],
    description: 'Grille suisse asymétrique, titre serif, photo cadrée en lumière naturelle, beaucoup de vide.',
    bg: solid('#F7F4EF'),
    ops: [
      I('photo', 'wellness/quiet_editorial', 560, 96, 456, 1000, { radius: 228 }),
      T('kicker', 'STUDIO DE YOGA', 72, 104, 440, 34, 24, { weight: 600, color: '#7B7A5D', ls: 0.12, role: 'kicker' }),
      T('title', 'Respirer\nlentement', 72, 156, 460, 240, 104, { font: 'DM Serif Display', color: '#2B211D', lh: 1.02, role: 'title' }),
      T('body', 'Cours du matin en petit groupe, tapis fournis.', 72, 430, 420, 90, 28, { color: '#4A3F38', lh: 1.45, role: 'body' }),
      T('cta', 'Réserve ta séance', 72, 560, 420, 40, 28, { weight: 600, color: '#7B7A5D', role: 'cta', extra: { spans: [{ text: 'Réserve ta séance', underline: true }] } }),
      T('address', '[Adresse]', 72, 1010, 440, 40, 26, { color: '#4A3F38', role: 'contact' }),
      T('phone', '[Téléphone]', 72, 1056, 440, 40, 26, { weight: 600, color: '#2B211D', role: 'contact' }),
    ],
  },
  {
    niche: 'wellness', style: 'sunlit_full_bleed', name: 'Retraite bien-être, plein cadre lumineux', photos: ['wellness/sunlit_full_bleed'],
    description: 'Photo bord à bord en lumière douce, titre serif dans la zone calme, une ligne pratique en bas.',
    bg: solid('#F7F4EF'),
    ops: [
      I('photo', 'wellness/sunlit_full_bleed', 0, 0, W, H, { role: 'background' }),
      R('veil-top', 0, 0, W, 520, lin(90, [0, 'rgba(247,244,239,0.9)'], [1, 'rgba(247,244,239,0)']), { role: 'decor' }),
      R('veil-bottom', 0, 1020, W, 330, lin(90, [0, 'rgba(43,33,29,0)'], [1, 'rgba(43,33,29,0.72)']), { role: 'decor' }),
      T('title', 'Retraite\nau soleil', 72, 92, 700, 250, 112, { font: 'DM Serif Display', color: '#2B211D', lh: 1.0, role: 'title' }),
      T('date', '[Dates]', 72, 1228, 460, 44, 30, { weight: 600, color: '#F7F4EF', role: 'contact' }),
      T('place', '[Lieu]', 560, 1228, 448, 44, 30, { weight: 600, color: '#F7F4EF', align: 'right', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- combat sport
  {
    niche: 'combat_sport', style: 'fight_night', name: 'Soirée de combat, affiche de gala', photos: ['combat_sport/fight_night'],
    description: 'Titres condensés empilés, boxeur détouré qui sort par le bas, date et salle dans un bandeau rouge.',
    bg: solid('#0E1012'),
    ops: [
      R('steel', 0, 0, W, 760, lin(90, [0, '#1C2026'], [1, '#0E1012']), { role: 'decor' }),
      T('kicker', '[DATE]  [HEURE]', 64, 84, 700, 44, 34, { font: 'Barlow Condensed', weight: 700, color: '#D91E2A', ls: 0.08, role: 'kicker' }),
      T('title', 'NUIT DES\nCHAMPIONS', 64, 136, 952, 330, 156, { font: 'Anton', color: '#F2F2F0', lh: 0.92, role: 'title' }),
      I('fighter', 'combat_sport/fight_night', 250, 490, 640, null, { shadow: { color: 'rgba(0,0,0,0.55)', blur: 40, x: 0, y: 20 } }),
      R('band', 0, 1206, W, 144, '#D91E2A', { role: 'panel' }),
      T('venue', '[Salle], [Ville]', 64, 1240, 640, 50, 36, { font: 'Barlow Condensed', weight: 700, color: '#F2F2F0', role: 'contact' }),
      T('tickets', 'Billets [Prix]', 700, 1240, 316, 50, 36, { font: 'Barlow Condensed', weight: 700, color: '#F2F2F0', align: 'right', role: 'price' }),
    ],
  },
  {
    niche: 'combat_sport', style: 'chiaroscuro', name: 'Salle de boxe, clair-obscur', photos: ['combat_sport/chiaroscuro'],
    description: 'Photo plein cadre éclairée d\'un côté, titre condensé dans l\'ombre, offre en une ligne.',
    bg: solid('#0B0B0C'),
    ops: [
      I('photo', 'combat_sport/chiaroscuro', 0, 0, W, H, { role: 'background', filters: { contrast: 1.1, brightness: 0.92 } }),
      R('shade', 0, 760, W, 590, lin(90, [0, 'rgba(8,8,9,0)'], [0.45, 'rgba(8,8,9,0.78)'], [1, 'rgba(8,8,9,0.95)']), { role: 'decor' }),
      T('title', 'BOXE\nANGLAISE', 64, 890, 760, 290, 150, { font: 'Anton', color: '#F2F2F0', lh: 0.92, role: 'title' }),
      T('offer', 'Inscriptions ouvertes, [Prix] par mois', 64, 1212, 900, 44, 30, { weight: 600, color: '#F95700', role: 'cta' }),
      T('club', '[Nom du club]', 64, 96, 520, 40, 28, { weight: 800, color: '#F2F2F0', ls: 0.1, caps: true, role: 'logo' }),
    ],
  },
  // ---------------------------------------------------------------- field sport
  {
    niche: 'field_sport', style: 'matchday', name: 'Jour de match, affiche de club', photos: ['field_sport/matchday'],
    description: 'Titre condensé géant, joueur détouré en action qui passe devant le titre, infos dans une bande en bas.',
    bg: solid('#111317'),
    ops: [
      P('stripe', 'M0 62 L100 30 L100 58 L0 90 Z', 0, 260, W, 900, '#0B3D91', { role: 'decor' }),
      T('kicker', '[Compétition]', 64, 84, 700, 40, 30, { weight: 700, color: '#FFD100', ls: 0.1, caps: true, role: 'kicker' }),
      T('title', 'JOUR DE\nMATCH', 64, 132, 952, 380, 190, { font: 'Anton', color: '#F5F5F2', lh: 0.9, role: 'title' }),
      I('player', 'field_sport/matchday', 330, 470, 720, null),
      T('teams', '[Équipe A] contre [Équipe B]', 64, 560, 420, 110, 36, { weight: 800, color: '#FFD100', lh: 1.2, role: 'subtitle' }),
      R('band', 0, 1196, W, 154, '#0B3D91', { role: 'panel' }),
      T('date', '[Date]', 64, 1240, 300, 50, 34, { weight: 700, color: '#F5F5F2', role: 'contact' }),
      T('time', '[Heure]', 390, 1240, 300, 50, 34, { weight: 700, color: '#F5F5F2', role: 'contact' }),
      T('stadium', '[Stade]', 716, 1240, 300, 50, 34, { weight: 700, color: '#F5F5F2', align: 'right', role: 'contact' }),
    ],
  },
  {
    niche: 'field_sport', style: 'play_new', name: 'Foutbòl, aplat saturé', photos: ['field_sport/play_new'],
    description: 'Un mot géant, un joueur en l\'air en bichromie sur un aplat rose, un petit logo. Rien d\'autre.',
    bg: solid('#FF3EA5'),
    ops: [
      T('title', 'FOUTBÒL', 40, 70, 1000, 330, 290, { font: 'Anton', color: '#1A1446', align: 'center', lh: 0.9, role: 'title' }),
      I('player', 'field_sport/play_new', 210, 380, 660, null, { filters: { grayscale: 1, contrast: 1.2, brightness: 1.25 }, blendMode: 'multiply' }),
      T('club', '[Ton club]', 64, 1250, 952, 40, 30, { weight: 800, color: '#1A1446', align: 'center', ls: 0.14, caps: true, role: 'logo' }),
    ],
  },
  {
    niche: 'field_sport', style: 'event_system', name: 'Tournoi, système graphique', photos: [],
    description: 'Lignes parallèles qui courent jusqu\'aux bords (Mexico 68), une seule famille de caractères, infos sur la grille.',
    bg: solid('#F2F6FA'),
    ops: [
      P('line1', 'M0 100 L100 0 L100 8 L8 100 Z', 300, 420, 780, 780, '#2D7FF9', { role: 'decor' }),
      P('line2', 'M0 100 L100 0 L100 8 L8 100 Z', 380, 500, 700, 700, '#12A150', { role: 'decor' }),
      P('line3', 'M0 100 L100 0 L100 8 L8 100 Z', 460, 580, 620, 620, '#FF7A00', { role: 'decor' }),
      P('line4', 'M0 100 L100 0 L100 8 L8 100 Z', 540, 660, 540, 540, '#FFC400', { role: 'decor' }),
      T('kicker', 'ÉDITION [Année]', 64, 96, 600, 36, 26, { font: 'Montserrat', weight: 700, color: '#2D7FF9', ls: 0.12, role: 'kicker' }),
      T('title', 'Tournoi\ninter-\nquartiers', 64, 146, 700, 420, 118, { font: 'Montserrat', weight: 900, color: '#0E1B2C', lh: 0.95, role: 'title' }),
      T('date', '[Date]', 64, 1130, 420, 44, 32, { font: 'Montserrat', weight: 700, color: '#0E1B2C', role: 'contact' }),
      T('field', '[Terrain]', 64, 1180, 420, 44, 32, { font: 'Montserrat', weight: 400, color: '#0E1B2C', role: 'contact' }),
      T('signup', 'Inscriptions : [Téléphone]', 64, 1230, 520, 44, 30, { font: 'Montserrat', weight: 700, color: '#2D7FF9', role: 'cta' }),
    ],
  },
  // ---------------------------------------------------------------- fast food
  {
    niche: 'fast_food', style: 'appetite_hero', name: 'Burger, produit héros', photos: ['fast_food/appetite_hero'],
    description: 'Le produit détouré sous son meilleur jour sur un aplat rouge et une courbe crème, nom, prix, logo.',
    bg: solid('#C81E1E'),
    ops: [
      add({ type: 'shape', id: 'base', shape: 'ellipse', x: -260, y: 980, width: 1600, height: 900, fill: solid('#F6EFE2'), role: 'panel' }),
      T('title', 'CLASSIC\nBURGER', 64, 92, 952, 280, 130, { font: 'Archivo Black', color: '#F6EFE2', lh: 0.95, role: 'title' }),
      I('burger', 'fast_food/appetite_hero', 130, 470, 820, null, { shadow: { color: 'rgba(60,10,5,0.45)', blur: 50, x: 0, y: 30 } }),
      add({ type: 'shape', id: 'price-disc', shape: 'ellipse', x: 816, y: 290, width: 200, height: 200, fill: solid('#F4B400'), role: 'accent' }),
      T('price', '[Prix]', 816, 290, 200, 200, 46, { font: 'Archivo Black', color: '#141413', align: 'center', valign: 'middle', role: 'price' }),
      T('resto', '[Ton resto]', 64, 1200, 952, 50, 40, { font: 'Archivo Black', color: '#C81E1E', align: 'center', role: 'logo' }),
      T('phone', 'Commande : [Téléphone]', 64, 1250, 952, 36, 28, { weight: 600, color: '#141413', align: 'center', role: 'contact' }),
    ],
  },
  {
    niche: 'fast_food', style: 'street_painted', name: 'Poulet frit, enseigne peinte', photos: ['fast_food/street_painted'],
    description: 'Aplats francs jaune et rouge, lettrage peint, plat généreux au centre, prix en ligne, téléphone dans une pilule.',
    bg: solid('#FFC400'),
    ops: [
      R('top', 0, 0, W, 420, '#E1251B', { role: 'panel' }),
      T('title', 'POULET\nFRIT', 64, 70, 952, 330, 170, { font: 'Bangers', color: '#FFF3D6', lh: 0.9, align: 'center', role: 'title', extra: { letterSpacing: 0.02 } }),
      I('food', 'fast_food/street_painted', 180, 440, 720, null, { shadow: { color: 'rgba(80,30,0,0.4)', blur: 36, x: 0, y: 22 } }),
      T('menu', '[Plat 1]  [Prix]\n[Plat 2]  [Prix]', 64, 1076, 952, 110, 40, { font: 'Archivo Black', color: '#1B1B1B', align: 'center', lh: 1.25, role: 'price' }),
      R('pill', 240, 1218, 600, 88, '#1B1B1B', { radius: 44, role: 'cta' }),
      T('phone', '[Téléphone]', 240, 1218, 600, 88, 40, { font: 'Archivo Black', color: '#FFC400', align: 'center', valign: 'middle', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- cafe & bakery
  {
    niche: 'cafe_bakery', style: 'warm_editorial', name: 'Boulangerie, éditorial chaleureux', photos: ['cafe_bakery/warm_editorial'],
    description: 'Photo cadrée à gauche en lumière du matin, titre serif et ligne de menu à droite, vert forêt et crème.',
    bg: solid('#F4EDE3'),
    ops: [
      I('photo', 'cafe_bakery/warm_editorial', 64, 64, 500, 1222),
      T('kicker', 'BOULANGERIE', 620, 118, 396, 34, 24, { weight: 600, color: '#B86B43', ls: 0.16, role: 'kicker' }),
      T('title', 'Le pain\ndu matin', 620, 168, 396, 240, 96, { font: 'Playfair Display', weight: 700, color: '#1E3A2F', lh: 1.02, role: 'title' }),
      T('menu', 'Croissants, pain au beurre, café chaud.', 620, 440, 380, 130, 28, { color: '#3B4A42', lh: 1.45, role: 'body' }),
      T('hours', 'Ouvert dès [Heure]', 620, 1196, 396, 40, 28, { weight: 600, color: '#1E3A2F', role: 'contact' }),
      T('address', '[Adresse]', 620, 1242, 396, 40, 26, { color: '#3B4A42', role: 'contact' }),
    ],
  },
  {
    niche: 'cafe_bakery', style: 'hand_drawn_bistro', name: 'Bistrot, affiche de cinéma', photos: ['cafe_bakery/hand_drawn_bistro'],
    description: 'Mise en page d\'affiche de film : une grande image au centre, des rangées de texte au-dessus et au-dessous, une touche manuscrite.',
    bg: solid('#1F3E8A'),
    ops: [
      T('title', 'Le bon pain', 64, 104, 952, 130, 112, { font: 'Playfair Display', weight: 700, color: '#FFFFFF', align: 'center', role: 'title' }),
      T('hand', 'fait main', 64, 236, 952, 80, 64, { font: 'Caveat', weight: 700, color: '#F2C14E', align: 'center', role: 'subtitle' }),
      I('photo', 'cafe_bakery/hand_drawn_bistro', 64, 360, 952, 640),
      T('daily', 'Tous les jours dès [Heure]', 64, 1060, 952, 44, 34, { font: 'Playfair Display', weight: 700, color: '#FFFFFF', align: 'center', role: 'body' }),
      T('address', '[Adresse]', 64, 1150, 952, 40, 28, { font: 'Playfair Display', weight: 700, color: '#D6DEF2', align: 'center', role: 'contact' }),
      T('phone', '[Téléphone]', 64, 1200, 952, 40, 28, { font: 'Playfair Display', weight: 700, color: '#FFFFFF', align: 'center', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- fine dining
  {
    niche: 'fine_dining', style: 'dark_still_life', name: 'Table du chef, nature morte sombre', photos: ['fine_dining/dark_still_life'],
    description: 'Une assiette en lumière basse, beaucoup de noir autour, texte petit et espacé, or brossé.',
    bg: solid('#0D0B0A'),
    ops: [
      I('photo', 'fine_dining/dark_still_life', 260, 150, 560, 760),
      T('kicker', 'MENU DÉGUSTATION', 64, 990, 952, 40, 28, { font: 'Cinzel', weight: 700, color: '#C5A059', align: 'center', ls: 0.2, role: 'kicker' }),
      T('title', 'Une soirée à la table du chef', 140, 1044, 800, 180, 72, { font: 'Playfair Display', weight: 700, color: '#F3EDE4', align: 'center', lh: 1.08, role: 'title' }),
      T('date', '[Date], sur réservation', 64, 1246, 952, 40, 26, { font: 'Cinzel', weight: 700, color: '#BDB3A5', align: 'center', role: 'contact' }),
    ],
  },
  {
    niche: 'fine_dining', style: 'ivory_card', name: 'Menu de fête, carte ivoire', photos: [],
    description: 'Carte symétrique à larges marges, titre serif, filet doré, trois lignes de menu.',
    bg: solid('#F8F5F0'),
    ops: [
      R('frame', 64, 64, 952, 1222, null, { stroke: { color: '#B89758', width: 3 }, role: 'decor' }),
      T('kicker', 'MENU DU SOIR', 64, 210, 952, 36, 26, { weight: 600, color: '#6E1423', align: 'center', ls: 0.22, role: 'kicker' }),
      T('title', 'Dîner\nde fête', 64, 270, 952, 300, 136, { font: 'Playfair Display', weight: 900, color: '#1C1A17', align: 'center', lh: 1.0, role: 'title' }),
      R('rule', 480, 640, 120, 3, '#6E1423', { role: 'decor' }),
      T('menu', '[Entrée]\n[Plat]\n[Dessert]', 140, 700, 800, 200, 32, { color: '#3A332C', align: 'center', lh: 1.6, role: 'body' }),
      T('date', '[Date]', 64, 1040, 952, 44, 32, { font: 'Playfair Display', weight: 700, color: '#1C1A17', align: 'center', role: 'contact' }),
      T('booking', 'Réservations au [Téléphone]', 64, 1100, 952, 40, 26, { color: '#3A332C', align: 'center', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- luxury fashion
  {
    niche: 'luxury_fashion', style: 'monochrome_silence', name: 'Maison de mode, silence monochrome', photos: ['luxury_fashion/monochrome_silence'],
    description: 'Une photo éditoriale plein cadre, un nom en capitales espacées, une ligne. Rien d\'autre.',
    bg: solid('#F9F8F6'),
    ops: [
      I('photo', 'luxury_fashion/monochrome_silence', 0, 196, W, 1004, { filters: { grayscale: 1, contrast: 1.05 } }),
      T('brand', '[MAISON]', 64, 92, 952, 64, 52, { font: 'Cinzel', weight: 700, color: '#0E0D0C', align: 'center', ls: 0.32, role: 'logo' }),
      T('line', 'Collection [Saison]', 64, 1250, 952, 40, 28, { color: '#0E0D0C', align: 'center', ls: 0.08, role: 'subtitle' }),
    ],
  },
  {
    niche: 'luxury_fashion', style: 'studio_portrait', name: 'Créatrice, portrait de studio', photos: ['luxury_fashion/studio_portrait'],
    description: 'Portrait frontal dominant, titre serif dans une bande calme, marque discrète.',
    bg: solid('#F9F8F6'),
    ops: [
      I('photo', 'luxury_fashion/studio_portrait', 0, 0, W, 1090),
      T('title', 'Wax et soie', 64, 1124, 640, 100, 80, { font: 'Playfair Display', weight: 700, color: '#1B1714', role: 'title' }),
      T('brand', '[MARQUE]', 64, 1246, 460, 36, 26, { weight: 600, color: '#6B5E52', ls: 0.2, role: 'logo' }),
      T('insta', '[@instagram]', 560, 1246, 456, 36, 26, { color: '#6B5E52', align: 'right', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- streetwear
  {
    niche: 'streetwear', style: 'drop_flash', name: 'Drop streetwear, flash brut', photos: ['streetwear/drop_flash'],
    description: 'Photo au flash qui sort par le bord, un bloc de texte dans une boîte rouge, la date.',
    bg: solid('#F2F2EE'),
    ops: [
      I('photo', 'streetwear/drop_flash', 360, 0, 720, H),
      T('brand', '[MARQUE]', 64, 92, 300, 40, 30, { font: 'Archivo Black', color: '#111111', role: 'logo' }),
      R('box', 64, 780, 620, 250, '#E10600', { role: 'panel' }),
      T('title', 'DROP 03', 64, 780, 620, 250, 150, { font: 'Archivo Black', color: '#FFFFFF', align: 'center', valign: 'middle', role: 'title' }),
      T('date', '[Date]\n[Heure]', 64, 1068, 280, 100, 38, { font: 'Archivo Black', lh: 1.2, color: '#111111', role: 'contact' }),
      T('where', 'En ligne et\nen boutique', 64, 1184, 280, 80, 28, { weight: 600, lh: 1.3, color: '#111111', role: 'body' }),
    ],
  },
  {
    niche: 'streetwear', style: 'zine_print', name: 'Skate jam, fanzine imprimé', photos: ['streetwear/zine_print'],
    description: 'Deux encres sur papier : photo en niveaux de gris multipliée sur du rose, décalage bleu, machine à écrire.',
    bg: solid('#F5F2EA'),
    ops: [
      R('misreg', 84, 324, 680, 900, '#1F3BFF', { role: 'decor' }),
      R('pink', 64, 300, 680, 900, '#FF2E88', { role: 'panel' }),
      I('photo', 'streetwear/zine_print', 64, 300, 680, 900, { filters: { grayscale: 1, contrast: 1.3 }, blendMode: 'multiply' }),
      T('title', 'SKATE\nJAM', 560, 70, 456, 430, 200, { font: 'Anton', color: '#1F3BFF', align: 'right', lh: 0.88, role: 'title' }),
      T('details', '[Date]  [Lieu]', 64, 1250, 700, 40, 30, { font: 'Special Elite', color: '#111111', role: 'contact' }),
      T('note', 'Entrée libre, apporte ta planche', 800, 1060, 216, 140, 26, { font: 'Special Elite', color: '#111111', lh: 1.3, role: 'body' }),
    ],
  },
  // ---------------------------------------------------------------- tech showroom
  {
    niche: 'tech_showroom', style: 'studio_white', name: 'Boutique tech, studio blanc', photos: ['tech_showroom/studio_white'],
    description: 'Fond blanc froid, produit détouré avec une vraie ombre, titre en haut à gauche, offre et contact en base.',
    bg: solid('#F4F7FB'),
    ops: [
      T('title', 'Le son,\nsans fil', 64, 96, 640, 230, 100, { font: 'Montserrat', weight: 800, color: '#12151C', lh: 1.0, role: 'title' }),
      I('product', 'tech_showroom/studio_white', 370, 360, 640, null, { shadow: { color: 'rgba(18,21,28,0.22)', blur: 48, x: 0, y: 28 } }),
      T('price', '[Prix]', 64, 1130, 460, 80, 64, { font: 'Montserrat', weight: 800, color: '#2563EB', role: 'price' }),
      T('delivery', 'Livraison à [Ville]', 64, 1226, 460, 40, 28, { color: '#3B4250', role: 'body' }),
      T('whatsapp', 'WhatsApp [Numéro]', 560, 1226, 456, 40, 28, { weight: 600, color: '#12151C', align: 'right', role: 'contact' }),
    ],
  },
  {
    niche: 'tech_showroom', style: 'graphite_macro', name: 'Smartphone, macro graphite', photos: ['tech_showroom/graphite_macro'],
    description: 'Gros plan du produit qui sort par le bord, titre sur le côté libre, un filet d\'accent fin.',
    bg: solid('#12151C'),
    ops: [
      I('photo', 'tech_showroom/graphite_macro', 420, 0, 660, H, { crop: { x: 0.18, y: 0, width: 0.52, height: 1 } }),
      T('title', 'Trois\ncapteurs', 64, 150, 340, 200, 72, { font: 'Montserrat', weight: 800, color: '#F5F7FA', lh: 1.0, role: 'title' }),
      R('accent', 64, 380, 80, 4, '#3B82F6', { role: 'accent' }),
      T('specs', '[Caractéristique 1]\n[Caractéristique 2]', 64, 416, 330, 110, 28, { color: '#AAB2C0', lh: 1.45, role: 'body' }),
      T('price', '[Prix]', 64, 1170, 340, 70, 56, { font: 'Montserrat', weight: 800, color: '#F5F7FA', role: 'price' }),
      T('shop', '[Boutique]', 64, 1250, 340, 40, 28, { color: '#AAB2C0', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- saas & fintech
  {
    niche: 'saas_fintech', style: 'swiss_product', name: 'Logiciel, grille suisse', photos: ['saas_fintech/swiss_product'],
    description: 'Titre à gauche, écran réel à droite qui sort par le bord, un chiffre de preuve, un bouton.',
    bg: solid('#F6F8FC'),
    ops: [
      T('title', 'Vos ventes,\nen un coup d\'œil', 64, 120, 500, 260, 76, { font: 'Montserrat', weight: 800, color: '#1E293B', lh: 1.05, role: 'title' }),
      I('screen', 'saas_fintech/swiss_product', 600, 140, 480, 720),
      T('figure', '[+00 %]', 64, 700, 460, 140, 120, { font: 'Montserrat', weight: 800, color: '#1D4ED8', role: 'price' }),
      T('caption', 'de commandes traitées le jour même', 64, 850, 460, 80, 28, { color: '#475569', lh: 1.35, role: 'body' }),
      R('btn', 64, 1150, 380, 88, '#1D4ED8', { radius: 44, role: 'cta' }),
      T('cta', 'Demander une démo', 64, 1150, 380, 88, 30, { weight: 600, color: '#FFFFFF', align: 'center', valign: 'middle', role: 'cta' }),
      T('site', '[site.com]', 560, 1172, 456, 44, 28, { color: '#475569', align: 'right', role: 'contact' }),
    ],
  },
  {
    niche: 'saas_fintech', style: 'human_proof', name: 'Fintech, preuve humaine', photos: ['saas_fintech/human_proof'],
    description: 'Une vraie personne sur un tiers qui regarde vers le titre, un grand chiffre de l\'autre côté.',
    bg: solid('#FFFFFF'),
    ops: [
      I('photo', 'saas_fintech/human_proof', 480, 0, 600, H),
      T('logo', '[Logo]', 64, 92, 380, 40, 30, { font: 'Montserrat', weight: 800, color: '#0F172A', role: 'logo' }),
      T('title', 'Payé à\nl\'heure,\nchaque mois', 64, 200, 400, 300, 64, { font: 'Montserrat', weight: 800, color: '#0F172A', lh: 1.05, role: 'title' }),
      T('figure', '[00 000]', 64, 820, 400, 130, 104, { font: 'Montserrat', weight: 800, color: '#047857', role: 'price' }),
      T('caption', '[ce que mesure le chiffre]', 64, 960, 380, 80, 28, { color: '#475569', lh: 1.35, role: 'body' }),
      T('cta', 'Ouvrir un compte', 64, 1230, 380, 44, 30, { weight: 600, color: '#0F172A', role: 'cta', extra: { spans: [{ text: 'Ouvrir un compte', underline: true }] } }),
    ],
  },
  // ---------------------------------------------------------------- concerts & festivals
  {
    niche: 'concert_festival', style: 'gig_poster', name: 'Soirée konpa, affiche typographique', photos: [],
    description: 'Une famille condensée en plusieurs tailles qui remplit l\'affiche, trois encres, date et lieu dans un bandeau.',
    bg: solid('#F4E04D'),
    ops: [
      T('title', 'KONPA\nLIVE', 40, 80, 1000, 640, 300, { font: 'Anton', color: '#111111', align: 'center', lh: 0.86, role: 'title', extra: { spans: [{ text: 'KONPA\n' }, { text: 'LIVE', color: '#E4572E' }] } }),
      T('artist', 'AVEC [ARTISTE]', 40, 790, 1000, 120, 96, { font: 'Anton', color: '#111111', align: 'center', role: 'subtitle' }),
      T('guests', '[Invités]', 40, 920, 1000, 60, 44, { font: 'Anton', color: '#111111', align: 'center', role: 'body' }),
      R('band', 0, 1150, W, 200, '#111111', { role: 'panel' }),
      T('date', '[DATE]', 64, 1190, 520, 110, 80, { font: 'Anton', color: '#F4E04D', role: 'contact' }),
      T('venue', '[Lieu]\n[Ville]', 560, 1196, 456, 100, 34, { weight: 700, color: '#FFFFFF', align: 'right', lh: 1.3, role: 'contact' }),
    ],
  },
  {
    niche: 'concert_festival', style: 'psychedelic_pop', name: 'Soirée soul, pop psychédélique', photos: ['concert_festival/psychedelic_pop'],
    description: 'Rayons de soleil derrière une figure centrale détourée, couleurs saturées, dense à dessein.',
    bg: solid('#FF6B35'),
    ops: [
      P('rays', raysPath(18), -560, -220, 2200, 2200, '#FF3E9A', { role: 'decor' }),
      add({ type: 'shape', id: 'sun', shape: 'ellipse', x: 290, y: 560, width: 500, height: 500, fill: solid('#FFE14D'), role: 'decor' }),
      I('mic', 'concert_festival/psychedelic_pop', 388, 470, 0, 0),
      T('title', 'SOIRÉE\nSOUL', 64, 64, 952, 300, 140, { font: 'Bungee', color: '#2B0A3D', align: 'center', lh: 1.0, role: 'title' }),
      R('pill', 290, 376, 500, 76, '#2B0A3D', { radius: 38, role: 'cta' }),
      T('date', '[DATE]', 290, 376, 500, 76, 40, { font: 'Bungee', color: '#FFE14D', align: 'center', valign: 'middle', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- haitian culture
  {
    niche: 'haitian_culture', style: 'drapo', name: 'Fèt kilti, drapo vodou', photos: ['haitian_culture/drapo'],
    description: 'Image centrale dans un losange, champ couvert de motifs comme les paillettes d\'un drapo, composition symétrique.',
    bg: solid('#0B2A6F'),
    ops: [
      P('pattern', diamondGrid(9, 11), 0, 0, W, H, 'rgba(232,185,35,0.16)', { role: 'decor' }),
      P('border', 'M50 0 L100 50 L50 100 L0 50 Z', 210, 230, 660, 660, '#C8102E', { stroke: { color: '#E8B923', width: 10, lineJoin: 'miter' }, role: 'decor' }),
      I('photo', 'haitian_culture/drapo', 250, 270, 580, 580, { mask: 'diamond' }),
      T('title', 'Fèt kilti\nayisyen', 64, 930, 952, 200, 90, { font: 'DM Serif Display', color: '#E8B923', align: 'center', lh: 1.02, role: 'title' }),
      T('when', '[Dat]  [Kote]', 64, 1176, 952, 44, 32, { weight: 700, color: '#FFFFFF', align: 'center', role: 'contact' }),
    ],
  },
  {
    niche: 'haitian_culture', style: 'tap_tap', name: 'Rara, peinture de tap-tap', photos: ['haitian_culture/tap_tap'],
    description: 'Figure géante qui sort par le bord, grand nom peint, cadre de couleurs vives comme un tap-tap.',
    bg: solid('#FFD23F'),
    ops: [
      I('drummers', 'haitian_culture/tap_tap', 0, 330, 0, 0),
      T('title', 'RARA\nLAKAY', 540, 110, 476, 420, 170, { font: 'Bangers', color: '#1D3557', align: 'right', lh: 0.92, role: 'title' }),
      T('when', '[Dat]', 640, 700, 376, 80, 72, { font: 'Bangers', color: '#B5121B', align: 'right', role: 'contact' }),
      T('where', '[Kote]', 640, 786, 376, 56, 44, { weight: 800, color: '#1D3557', align: 'right', role: 'contact' }),
      R('frame', 18, 18, 1044, 1314, null, { stroke: { color: '#E63946', width: 28 }, role: 'decor' }),
      R('frame2', 42, 42, 996, 1266, null, { stroke: { color: '#2A9D8F', width: 10 }, role: 'decor' }),
    ],
  },
  {
    niche: 'haitian_culture', style: 'solemn_church', name: 'Église, veillée solennelle', photos: ['haitian_culture/solemn_church'],
    description: 'Composition symétrique, titre en Cinzel, photo cadrée d\'un filet doré, crème et bordeaux.',
    bg: solid('#F7F1E3'),
    ops: [
      T('church', '[Nom de l\'église]', 64, 96, 952, 36, 26, { weight: 600, color: '#6E1423', align: 'center', ls: 0.2, caps: true, role: 'kicker' }),
      T('title', 'VEILLÉE\nDE PRIÈRE', 64, 150, 952, 230, 92, { font: 'Cinzel', weight: 700, color: '#6E1423', align: 'center', lh: 1.08, role: 'title' }),
      I('photo', 'haitian_culture/solemn_church', 300, 430, 480, 620, { stroke: { color: '#B08D57', width: 4 } }),
      T('when', '[Date], [Heure]', 64, 1100, 952, 44, 32, { weight: 600, color: '#2B1D16', align: 'center', role: 'contact' }),
      T('address', '[Adresse]', 64, 1152, 952, 40, 28, { color: '#4A3B33', align: 'center', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- conference
  {
    niche: 'conference', style: 'swiss_speakers', name: 'Forum, intervenants sur la grille', photos: ['conference/swiss_speakers#1', 'conference/swiss_speakers#2', 'conference/swiss_speakers#3'],
    description: 'Titre en haut à gauche, date en grand, trois intervenants en cadres identiques sur la même ligne d\'yeux.',
    bg: solid('#FFFFFF'),
    ops: [
      T('title', 'Forum\nnumérique', 64, 96, 760, 250, 112, { font: 'Montserrat', weight: 800, color: '#111111', lh: 1.0, role: 'title' }),
      T('date', '[Date]', 64, 380, 600, 80, 64, { font: 'Montserrat', weight: 800, color: '#FF4F00', role: 'subtitle' }),
      I('sp1', 'conference/swiss_speakers#1', 64, 560, 296, 296, { filters: { grayscale: 1 } }),
      I('sp2', 'conference/swiss_speakers#2', 392, 560, 296, 296, { filters: { grayscale: 1 } }),
      I('sp3', 'conference/swiss_speakers#3', 720, 560, 296, 296, { filters: { grayscale: 1 } }),
      T('n1', '[Nom]', 64, 880, 296, 36, 28, { weight: 600, color: '#111111', role: 'body' }),
      T('n2', '[Nom]', 392, 880, 296, 36, 28, { weight: 600, color: '#111111', role: 'body' }),
      T('n3', '[Nom]', 720, 880, 296, 36, 28, { weight: 600, color: '#111111', role: 'body' }),
      T('r1', '[Fonction]', 64, 920, 296, 34, 24, { color: '#5A5A5A', role: 'body' }),
      T('r2', '[Fonction]', 392, 920, 296, 34, 24, { color: '#5A5A5A', role: 'body' }),
      T('r3', '[Fonction]', 720, 920, 296, 34, 24, { color: '#5A5A5A', role: 'body' }),
      T('place', '[Lieu]', 64, 1240, 460, 40, 28, { weight: 600, color: '#111111', role: 'contact' }),
      T('signup', 'Inscription : [lien]', 560, 1240, 456, 40, 28, { color: '#FF4F00', align: 'right', role: 'cta' }),
    ],
  },
  {
    niche: 'conference', style: 'typographic_summit', name: 'Sommet, titre géant', photos: [],
    description: 'Deux couleurs, un titre qui occupe la moitié de l\'affiche, les infos posées sur la grille.',
    bg: solid('#0047FF'),
    ops: [
      T('title', 'SOMMET\nDES\nCRÉATEURS', 64, 70, 952, 640, 168, { font: 'Archivo Black', color: '#FFFFFF', lh: 0.95, role: 'title' }),
      T('edition', 'Édition [Année]', 64, 760, 600, 50, 40, { weight: 600, color: '#FFFFFF', role: 'subtitle' }),
      T('l1', 'DATE', 64, 1130, 290, 34, 24, { weight: 600, color: '#BFD0FF', ls: 0.12, fill: false, role: 'kicker' }),
      T('l2', 'LIEU', 395, 1130, 290, 34, 24, { weight: 600, color: '#BFD0FF', ls: 0.12, fill: false, role: 'kicker' }),
      T('l3', 'INSCRIPTION', 726, 1130, 290, 34, 24, { weight: 600, color: '#BFD0FF', ls: 0.12, fill: false, role: 'kicker' }),
      T('v1', '[Date]', 64, 1172, 290, 80, 32, { weight: 800, color: '#FFFFFF', lh: 1.2, role: 'contact' }),
      T('v2', '[Lieu]', 395, 1172, 290, 80, 32, { weight: 800, color: '#FFFFFF', lh: 1.2, role: 'contact' }),
      T('v3', '[lien]', 726, 1172, 290, 80, 32, { weight: 800, color: '#FFFFFF', lh: 1.2, role: 'cta' }),
    ],
  },
  // ---------------------------------------------------------------- real estate
  {
    niche: 'real_estate', style: 'architectural_full_bleed', name: 'Villa, plein cadre architectural', photos: ['real_estate/architectural_full_bleed'],
    description: 'Photo du bien bord à bord, verticales droites, cartouche lin dans un coin.',
    bg: solid('#F4F0E8'),
    ops: [
      I('photo', 'real_estate/architectural_full_bleed', 0, 0, W, H, { role: 'background' }),
      R('cartouche', 64, 1000, 580, 286, '#F4F0E8', { role: 'panel' }),
      T('kicker', 'À VENDRE', 104, 1036, 500, 34, 24, { weight: 600, color: '#8A6D3B', ls: 0.16, role: 'kicker' }),
      T('title', 'Villa lumineuse', 104, 1076, 520, 90, 72, { font: 'Playfair Display', weight: 700, color: '#141312', role: 'title' }),
      T('price', '[Prix]', 104, 1176, 260, 44, 32, { weight: 800, color: '#141312', role: 'price' }),
      T('city', '[Ville]', 104, 1222, 500, 40, 26, { color: '#4A4540', role: 'contact' }),
    ],
  },
  {
    niche: 'real_estate', style: 'residential_clean', name: 'Appartement, fiche nette', photos: ['real_estate/residential_clean'],
    description: 'Photo cadrée en haut, titre sans serif, grille de faits dessous, contact en bas.',
    bg: solid('#F7F8FA'),
    ops: [
      I('photo', 'real_estate/residential_clean', 64, 64, 952, 640),
      T('title', 'Appartement lumineux\nà louer', 64, 752, 952, 180, 72, { font: 'Montserrat', weight: 800, color: '#13294B', lh: 1.08, role: 'title' }),
      T('l1', 'PIÈCES', 64, 980, 290, 32, 24, { weight: 600, color: '#C17A4B', ls: 0.12, fill: false, role: 'kicker' }),
      T('l2', 'SURFACE', 395, 980, 290, 32, 24, { weight: 600, color: '#C17A4B', ls: 0.12, fill: false, role: 'kicker' }),
      T('l3', 'LOYER', 726, 980, 290, 32, 24, { weight: 600, color: '#C17A4B', ls: 0.12, fill: false, role: 'kicker' }),
      T('v1', '[Pièces]', 64, 1018, 290, 50, 38, { font: 'Montserrat', weight: 800, color: '#13294B', role: 'body' }),
      T('v2', '[Surface]', 395, 1018, 290, 50, 38, { font: 'Montserrat', weight: 800, color: '#13294B', role: 'body' }),
      T('v3', '[Loyer]', 726, 1018, 290, 50, 38, { font: 'Montserrat', weight: 800, color: '#13294B', role: 'price' }),
      T('phone', '[Téléphone]', 64, 1238, 460, 44, 32, { weight: 600, color: '#13294B', role: 'contact' }),
      T('city', '[Quartier], [Ville]', 560, 1238, 456, 44, 28, { color: '#4B5563', align: 'right', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- finance b2b
  {
    niche: 'finance_b2b', style: 'swiss_corporate', name: 'Cabinet conseil, grille corporate', photos: ['finance_b2b/swiss_corporate'],
    description: 'Nom en haut à gauche, titre serif en colonne gauche, portrait cadré à droite sur les mêmes lignes, contact sur une ligne de base.',
    bg: solid('#F4F6F8'),
    ops: [
      T('brand', '[CABINET]', 64, 80, 520, 36, 26, { weight: 800, color: '#0F3D4C', ls: 0.14, role: 'logo' }),
      T('title', 'Conseil financier\npour les PME', 64, 170, 470, 250, 80, { font: 'DM Serif Display', color: '#0F3D4C', lh: 1.05, role: 'title' }),
      T('services', 'Comptabilité\nFiscalité\nLevée de fonds', 64, 500, 460, 150, 30, { color: '#334E58', lh: 1.5, role: 'body' }),
      I('photo', 'finance_b2b/swiss_corporate', 580, 170, 436, 760),
      T('cta', 'Prendre rendez-vous', 64, 880, 460, 44, 30, { weight: 600, color: '#0D9488', role: 'cta', extra: { spans: [{ text: 'Prendre rendez-vous', underline: true }] } }),
      R('rule', 64, 1200, 952, 2, 'rgba(15,61,76,0.2)', { role: 'decor' }),
      T('phone', '[Téléphone]', 64, 1236, 460, 40, 28, { weight: 600, color: '#0F3D4C', role: 'contact' }),
      T('address', '[Adresse]', 560, 1236, 456, 40, 28, { color: '#334E58', align: 'right', role: 'contact' }),
    ],
  },
  {
    niche: 'finance_b2b', style: 'editorial_portrait', name: 'Gestion de patrimoine, portrait éditorial', photos: ['finance_b2b/editorial_portrait'],
    description: 'Portrait plein cadre désaturé, titre serif du côté calme, un chiffre.',
    bg: solid('#F3F2EF'),
    ops: [
      I('photo', 'finance_b2b/editorial_portrait', 0, 0, W, H, { role: 'background', filters: { saturation: 0.7 } }),
      R('veil', 0, 820, W, 530, lin(90, [0, 'rgba(18,32,43,0)'], [0.4, 'rgba(18,32,43,0.75)'], [1, 'rgba(18,32,43,0.92)']), { role: 'decor' }),
      T('title', 'Votre patrimoine,\nbien conseillé', 64, 960, 760, 190, 76, { font: 'DM Serif Display', color: '#FFFFFF', lh: 1.05, role: 'title' }),
      T('figure', '[00] ans d\'expérience', 64, 1180, 600, 44, 32, { weight: 600, color: '#E7C98A', role: 'price' }),
      T('brand', '[CABINET]', 64, 1240, 520, 40, 26, { weight: 800, color: '#FFFFFF', ls: 0.14, role: 'logo' }),
    ],
  },
  // ---------------------------------------------------------------- auto & trades
  {
    niche: 'auto_trades', style: 'garage_industrial', name: 'Garage, industriel', photos: ['auto_trades/garage_industrial'],
    description: 'Photo plein cadre, titre condensé, diagonale jaune, services dans une bande.',
    bg: solid('#16181D'),
    ops: [
      I('photo', 'auto_trades/garage_industrial', 0, 0, W, H, { role: 'background', filters: { contrast: 1.08 } }),
      R('shade', 0, 0, W, 560, lin(90, [0, 'rgba(22,24,29,0.92)'], [1, 'rgba(22,24,29,0)']), { role: 'decor' }),
      T('title', 'MÉCANIQUE\nGÉNÉRALE', 64, 92, 952, 290, 132, { font: 'Oswald', weight: 700, color: '#E5E7EB', lh: 0.98, role: 'title' }),
      P('diag', 'M0 70 L100 0 L100 30 L0 100 Z', 0, 1010, W, 220, '#FFC300', { role: 'decor' }),
      R('strip', 0, 1214, W, 136, '#16181D', { role: 'panel' }),
      T('s1', 'Vidange', 64, 1236, 230, 50, 36, { font: 'Oswald', weight: 500, color: '#FFC300', role: 'body', fill: false }),
      T('s2', 'Freins', 300, 1236, 200, 50, 36, { font: 'Oswald', weight: 500, color: '#FFC300', role: 'body', fill: false }),
      T('s3', 'Diagnostic', 500, 1236, 230, 50, 36, { font: 'Oswald', weight: 500, color: '#FFC300', role: 'body', fill: false }),
      T('phone', '[Téléphone]', 736, 1236, 280, 50, 36, { font: 'Oswald', weight: 700, color: '#E5E7EB', align: 'right', role: 'contact' }),
    ],
  },
  {
    niche: 'auto_trades', style: 'clean_service', name: 'Atelier auto, service net', photos: ['auto_trades/clean_service'],
    description: 'Photo d\'atelier cadrée en haut, titre net, grille de prix, bouton rouge pour appeler.',
    bg: solid('#FFFFFF'),
    ops: [
      I('photo', 'auto_trades/clean_service', 0, 0, W, 600),
      T('title', 'Entretien auto\nrapide', 64, 650, 952, 190, 80, { font: 'Montserrat', weight: 800, color: '#1F2328', lh: 1.02, role: 'title' }),
      T('rows', 'Vidange\nPneus\nFreins', 64, 880, 500, 190, 32, { weight: 600, color: '#1F2328', lh: 1.7, role: 'body', fill: false }),
      T('prices', '[Prix]\n[Prix]\n[Prix]', 560, 880, 456, 190, 32, { font: 'Montserrat', weight: 800, color: '#E11D2E', align: 'right', lh: 1.7, role: 'price' }),
      R('btn', 64, 1160, 952, 104, '#E11D2E', { radius: 14, role: 'cta' }),
      T('cta', 'Appelle le [Téléphone]', 64, 1160, 952, 104, 38, { font: 'Montserrat', weight: 800, color: '#FFFFFF', align: 'center', valign: 'middle', role: 'cta' }),
    ],
  },
  // ---------------------------------------------------------------- coaching & freelance
  {
    niche: 'coaching_freelance', style: 'personal_brand', name: 'Coach, marque personnelle', photos: ['coaching_freelance/personal_brand'],
    description: 'Portrait sur un tiers qui regarde vers la promesse, nom en capitales, un chiffre de preuve.',
    bg: solid('#0F766E'),
    ops: [
      I('photo', 'coaching_freelance/personal_brand', 480, 0, 600, H, { full: true }),
      T('name', '[TON NOM]', 64, 96, 380, 44, 34, { font: 'Montserrat', weight: 900, color: '#FFFFFF', role: 'logo' }),
      T('title', 'Lance ton\nbusiness\nen ligne', 64, 200, 400, 330, 76, { font: 'Montserrat', weight: 800, color: '#FFFFFF', lh: 1.02, role: 'title' }),
      T('figure', '[000]', 64, 860, 380, 130, 110, { font: 'Montserrat', weight: 900, color: '#FDE68A', role: 'price' }),
      T('caption', 'clients accompagnés', 64, 1000, 380, 44, 30, { weight: 600, color: '#D1FAE5', role: 'body' }),
      T('cta', 'Écris-moi sur WhatsApp', 64, 1232, 400, 44, 28, { weight: 600, color: '#FFFFFF', role: 'cta', extra: { spans: [{ text: 'Écris-moi sur WhatsApp', underline: true }] } }),
    ],
  },
  {
    niche: 'coaching_freelance', style: 'quote_card', name: 'Citation, carte deux couleurs', photos: [],
    description: 'Deux couleurs, une citation en serif, le nom en petit.',
    bg: solid('#14532D'),
    ops: [
      T('mark', '“', 64, 40, 300, 300, 320, { font: 'DM Serif Display', color: 'rgba(253,246,227,0.25)', role: 'decor', fill: false }),
      T('title', 'Le meilleur moment pour commencer, c\'est maintenant', 96, 380, 888, 460, 80, { font: 'DM Serif Display', color: '#FDF6E3', lh: 1.12, role: 'title' }),
      R('rule', 96, 920, 100, 3, '#FDF6E3', { role: 'decor' }),
      T('name', '[Ton nom], coach', 96, 952, 800, 44, 32, { weight: 600, color: '#FDF6E3', role: 'body' }),
      T('handle', '[@instagram]', 96, 1004, 800, 40, 26, { color: '#BBD7C3', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- health clinic
  {
    niche: 'health_clinic', style: 'clinical_calm', name: 'Clinique, calme et clair', photos: ['health_clinic/clinical_calm'],
    description: 'Une couleur unie sur blanc glacé, praticien souriant en grand, services en lignes courtes, contact clair.',
    bg: solid('#F8FBFC'),
    ops: [
      I('photo', 'health_clinic/clinical_calm', 64, 64, 952, 700, { radius: 24 }),
      T('title', 'Soins de famille\nprès de chez vous', 64, 812, 952, 180, 72, { font: 'Poppins', weight: 600, color: '#0E4F5C', lh: 1.1, role: 'title' }),
      T('services', 'Médecine générale\nPédiatrie\nAnalyses', 64, 1030, 500, 150, 30, { color: '#245A66', lh: 1.5, role: 'body' }),
      T('phone', '[Téléphone]', 600, 1030, 416, 50, 36, { font: 'Poppins', weight: 600, color: '#0E7490', align: 'right', role: 'contact' }),
      T('address', '[Adresse]', 600, 1088, 416, 80, 26, { color: '#245A66', align: 'right', lh: 1.35, role: 'contact' }),
    ],
  },
  {
    niche: 'health_clinic', style: 'human_warm', name: 'Cabinet, chaleur humaine', photos: [],
    description: 'Teintes chaudes et douces, un motif dessiné (une maison), une phrase humaine, une touche manuscrite.',
    bg: solid('#FFF4E8'),
    ops: [
      P('house', 'M50 4 L96 44 L86 44 L86 96 L14 96 L14 44 L4 44 Z M40 96 L40 66 L60 66 L60 96 Z', 640, 150, 360, 360, '#F28C6B', { fillRule: 'evenodd', role: 'decor' }),
      add({ type: 'shape', id: 'sun', shape: 'ellipse', x: 880, y: 110, width: 120, height: 120, fill: solid('#F2B134'), role: 'decor' }),
      T('hand', 'bienvenue', 64, 150, 520, 90, 72, { font: 'Caveat', weight: 700, color: '#D9573B', role: 'kicker' }),
      T('title', 'Ici, on prend le temps de vous écouter', 64, 580, 840, 260, 76, { font: 'DM Serif Display', color: '#3A2A20', lh: 1.1, role: 'title' }),
      T('body', 'Consultations sur rendez-vous, du lundi au samedi.', 64, 880, 760, 90, 32, { font: 'DM Serif Display', color: '#5A4436', lh: 1.4, role: 'body' }),
      T('phone', '[Téléphone]', 64, 1180, 520, 50, 36, { font: 'DM Serif Display', color: '#D9573B', role: 'contact' }),
      T('address', '[Adresse]', 64, 1238, 700, 40, 28, { font: 'DM Serif Display', color: '#5A4436', role: 'contact' }),
    ],
  },
  // ---------------------------------------------------------------- retail promo
  {
    niche: 'retail_promo', style: 'clean_shelf', name: 'Soldes baskets, rayon net', photos: ['retail_promo/clean_shelf'],
    description: 'Fond blanc, titre d\'offre en haut, produit détouré avec une vraie ombre, prix à côté, infos du magasin en bas.',
    bg: solid('#FFFFFF'),
    ops: [
      T('title', 'SOLDES\nBASKETS', 64, 80, 952, 290, 140, { font: 'Archivo Black', color: '#111111', lh: 0.95, role: 'title' }),
      I('product', 'retail_promo/clean_shelf', 300, 380, 640, null, { shadow: { color: 'rgba(17,17,17,0.2)', blur: 44, x: 0, y: 30 } }),
      T('price', '[Prix]', 64, 700, 300, 90, 76, { font: 'Archivo Black', color: '#E10600', role: 'price' }),
      T('was', 'au lieu de [Prix]', 64, 796, 300, 40, 28, { weight: 600, color: '#555555', role: 'body' }),
      R('rule', 64, 1180, 952, 2, '#E5E5E5', { role: 'decor' }),
      T('shop', '[Magasin]', 64, 1214, 460, 44, 32, { weight: 800, color: '#111111', role: 'logo' }),
      T('address', '[Adresse]', 560, 1218, 456, 40, 28, { color: '#555555', align: 'right', role: 'contact' }),
    ],
  },
  {
    niche: 'retail_promo', style: 'sale_typographic', name: 'Grande promo, typographique', photos: [],
    description: 'Deux couleurs, un chiffre géant qui occupe la moitié de l\'affiche, dates et magasin dessous.',
    bg: solid('#E10600'),
    ops: [
      T('title', '-50 %', 30, 130, 1020, 470, 380, { font: 'Archivo Black', color: '#111111', align: 'center', role: 'title' }),
      T('sub', 'SUR TOUT LE MAGASIN', 64, 640, 952, 80, 64, { font: 'Archivo Black', color: '#FFFFFF', align: 'center', role: 'subtitle' }),
      T('dates', '[Dates]', 64, 1060, 952, 60, 44, { font: 'Archivo Black', color: '#111111', align: 'center', role: 'contact' }),
      T('shop', '[Magasin], [Adresse]', 64, 1140, 952, 44, 30, { weight: 600, color: '#FFFFFF', align: 'center', role: 'contact' }),
    ],
  },
  {
    niche: 'retail_promo', style: 'market_colour', name: 'Gwo promo, couleurs du marché', photos: ['retail_promo/market_colour'],
    description: 'Aplats vifs derrière la cliente détourée qui sort par le bas, offre en grand, le créole du client gardé tel quel.',
    bg: solid('#FFE45C'),
    ops: [
      add({ type: 'shape', id: 'disc', shape: 'ellipse', x: 540, y: 330, width: 640, height: 640, fill: solid('#3D5AFE'), role: 'decor' }),
      R('block', 700, 900, 380, 450, '#FF4FA3', { role: 'decor' }),
      I('client', 'retail_promo/market_colour', 600, 60, 0, 0),
      T('title', 'GWO\nPROMO', 64, 96, 560, 300, 150, { font: 'Archivo Black', color: '#111111', lh: 0.95, role: 'title' }),
      T('offer', '[Òf la]', 64, 440, 440, 140, 56, { font: 'Archivo Black', color: '#111111', lh: 1.1, role: 'subtitle' }),
      R('pill', 64, 1150, 420, 84, '#111111', { radius: 42, role: 'cta' }),
      T('when', '[Dat]  [Kote]', 64, 1150, 420, 84, 32, { weight: 800, color: '#FFE45C', align: 'center', valign: 'middle', role: 'contact' }),
    ],
  },
];

// ------------------------------------------------------------------ decorative paths
function raysPath(n: number) {
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = a0 + Math.PI / n;
    const p = (a: number) => `${(50 + Math.cos(a) * 50).toFixed(2)} ${(50 + Math.sin(a) * 50).toFixed(2)}`;
    parts.push(`M50 50 L${p(a0)} L${p(a1)} Z`);
  }
  return parts.join(' ');
}
function diamondGrid(cols: number, rows: number) {
  const parts: string[] = [];
  const cw = 100 / cols, rh = 100 / rows, s = 0.18;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cx = (c + 0.5 + (r % 2 ? 0.5 : 0)) * cw, cy = (r + 0.5) * rh;
    if (cx > 100) continue;
    parts.push(`M${cx.toFixed(2)} ${(cy - rh * s).toFixed(2)} L${(cx + cw * s).toFixed(2)} ${cy.toFixed(2)} L${cx.toFixed(2)} ${(cy + rh * s).toFixed(2)} L${(cx - cw * s).toFixed(2)} ${cy.toFixed(2)} Z`);
  }
  // Frame the grid so the path's bounds are the whole 0-100 square (the path is stretched to its real bounds).
  parts.push('M0 0 L0.01 0 L0.01 0.01 Z M100 100 L99.99 100 L99.99 99.99 Z');
  return parts.join(' ');
}

// ------------------------------------------------------------------ cut-out sizing
/** Cut-outs given with width 0: sized to their slot (height to the bottom edge when the subject was cut by the photo's bottom). */
function sizeCutouts(spec: Spec) {
  for (const op of spec.ops) {
    if (op.op !== 'add') continue;
    const l = op.layer as L;
    if (l.type !== 'image' || l.width !== 0) continue;
    const key = spec.photos.find((k) => PHOTOS[k].src === l.src)!;
    const p = PHOTOS[key];
    const Hc = spec.height ?? H;
    const top = l.y as number;
    const h = Hc - top;
    l.height = h;
    l.width = Math.round((h * p.width) / p.height);
  }
}

// ------------------------------------------------------------------ showcase templates (01 to 04)
const SHOWCASE: (Spec & { id: string; category: string })[] = [
  {
    id: '01-youtube-miniature', category: 'YouTube', niche: 'coaching_freelance', style: 'personal_brand', format: 'youtube_thumbnail', width: 1280, height: 720,
    name: 'Miniature YouTube, réaction', photos: ['showcase/thumbnail'], tags: ['miniature', 'détourage', 'visage'],
    description: 'Un vrai visage détouré à droite qui sort par le bas, deux mots énormes à gauche, le coin de la durée laissé libre.',
    bg: { type: 'radial', stops: [{ offset: 0, color: '#3A1218' }, { offset: 1, color: '#0D0507' }] },
    ops: [
      I('face', 'showcase/thumbnail', 875, 0, 0, 0, { gradientFade: { direction: 'left', start: 85, intensity: 100 } }),
      T('title', 'J\'AI\nGAGNÉ !', 56, 60, 720, 440, 200, { font: 'Anton', color: '#FFFFFF', lh: 0.95, role: 'title', extra: { strokes: [{ color: '#0D0507', width: 10 }] } }),
      T('figure', '[Montant]', 56, 520, 640, 130, 116, { font: 'Anton', color: '#FFD23F', role: 'price', extra: { strokes: [{ color: '#0D0507', width: 8 }] } }),
    ],
  },
  {
    id: '02-affiche-sport', category: 'Événement', niche: 'field_sport', style: 'matchday', format: 'poster', width: 1080, height: 1528,
    name: 'Affiche sport, finale', photos: ['field_sport/matchday'], tags: ['affiche', 'détourage', 'sport'],
    description: 'Titre condensé géant, joueur détouré en action devant le titre, infos de match dans une bande.',
    bg: solid('#0B1220'),
    ops: [
      P('stripe', 'M0 62 L100 30 L100 58 L0 90 Z', 0, 300, 1080, 1000, '#C8102E', { role: 'decor' }),
      T('kicker', '[Compétition]', 72, 80, 700, 40, 30, { weight: 700, color: '#FFD100', ls: 0.12, caps: true, role: 'kicker' }),
      T('title', 'FINALE', 60, 136, 960, 330, 300, { font: 'Anton', color: '#F5F5F2', lh: 1.0, role: 'title' }),
      I('player', 'field_sport/matchday', 260, 480, 800, null),
      T('teams', '[Équipe A]\ncontre\n[Équipe B]', 72, 560, 380, 220, 44, { font: 'Anton', color: '#F5F5F2', lh: 1.15, role: 'subtitle' }),
      R('band', 0, 1340, 1080, 188, '#F5F5F2', { role: 'panel' }),
      T('date', '[Date], [Heure]', 72, 1380, 560, 50, 38, { weight: 800, color: '#0B1220', role: 'contact' }),
      T('stadium', '[Stade]', 72, 1436, 560, 44, 30, { color: '#0B1220', role: 'contact' }),
      T('price', 'Entrée [Prix]', 640, 1396, 368, 60, 44, { font: 'Anton', color: '#C8102E', align: 'right', role: 'price' }),
    ],
  },
  {
    id: '03-flyer-produit', category: 'Produit', niche: 'retail_promo', style: 'clean_shelf', format: 'instagram_post', width: 1080, height: 1080,
    name: 'Flyer produit, promo', photos: ['retail_promo/clean_shelf'], tags: ['flyer', 'détourage', 'promo'],
    description: 'Fond clair, produit détouré avec une vraie ombre, nom, prix barré, bouton.',
    bg: solid('#F3F1EC'),
    ops: [
      T('brand', '[MARQUE]', 64, 72, 460, 36, 28, { weight: 800, color: '#1A1A1A', ls: 0.16, role: 'logo' }),
      T('title', 'Blanche\nclassique', 64, 130, 520, 230, 100, { font: 'Montserrat', weight: 800, color: '#1A1A1A', lh: 1.0, role: 'title' }),
      I('product', 'retail_promo/clean_shelf', 470, 230, 560, null, { shadow: { color: 'rgba(26,26,26,0.22)', blur: 40, x: 0, y: 26 } }),
      T('price', '[Prix]', 64, 640, 360, 80, 72, { font: 'Montserrat', weight: 800, color: '#C2410C', role: 'price' }),
      T('was', 'au lieu de [Prix]', 64, 728, 360, 40, 28, { weight: 600, color: '#57534E', role: 'body' }),
      R('btn', 64, 900, 340, 92, '#1A1A1A', { radius: 46, role: 'cta' }),
      T('cta', 'Commander', 64, 900, 340, 92, 34, { weight: 600, color: '#FFFFFF', align: 'center', valign: 'middle', role: 'cta', fill: false }),
    ],
  },
  {
    id: '04-cover-tiktok', category: 'TikTok', niche: 'luxury_fashion', style: 'studio_portrait', format: 'tiktok_cover', width: 1080, height: 1920,
    name: 'Cover TikTok, épisode', photos: ['showcase/tiktok'], tags: ['story', 'plein cadre', 'zones de sécurité'],
    description: 'Photo plein cadre de nuit, titre serif dans la colonne visible, numéro d\'épisode, tout hors des boutons et de la légende.',
    bg: solid('#0E0D12'),
    ops: [
      I('photo', 'showcase/tiktok', 0, 0, 1080, 1920, { role: 'background' }),
      R('veil', 0, 0, 1080, 1000, lin(90, [0, 'rgba(14,13,18,0.92)'], [0.55, 'rgba(14,13,18,0.7)'], [1, 'rgba(14,13,18,0)']), { role: 'decor' }),
      T('episode', 'ÉPISODE [03]', 64, 250, 800, 60, 48, { weight: 600, color: '#F5D0A9', ls: 0.2, role: 'kicker' }),
      T('title', 'Nuit\nblanche', 64, 320, 800, 310, 150, { font: 'Playfair Display', weight: 700, color: '#FFFFFF', lh: 0.98, role: 'title' }),
      T('hook', 'Tu choisis la suite en commentaire', 64, 650, 800, 130, 48, { weight: 600, color: '#FFFFFF', role: 'subtitle' }),
    ],
  },
];

// ------------------------------------------------------------------ build
const blank = (preset: string, width: number, height: number): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 't', name: 't', preset, version: 0, createdAt: '', updatedAt: '',
  canvas: { width, height, background: { type: 'solid', color: '#ffffff' } }, layers: [],
});

export function buildSpec(spec: Spec): Document {
  sizeCutouts(spec);
  const preset = spec.format ?? 'instagram_portrait';
  const doc = applyOps(blank(preset, spec.width ?? W, spec.height ?? H), [{ op: 'set_canvas', background: spec.bg as never, art: { niche: spec.niche, style: spec.style } }, ...spec.ops]).doc;
  return doc;
}

function toStakFile(spec: Spec, doc: Document, extra: { category?: string }): StakFile {
  const credits = [...new Set(spec.photos.map((k) => PHOTOS[k].credit))];
  const niche = NICHES.find((n) => n.id === spec.niche);
  const sizes = new Map<string, { width: number; height: number }>();
  for (const k of spec.photos) {
    const p = PHOTOS[k];
    sizes.set(p.src, { width: p.width, height: p.height });
  }
  return {
    format: STAK_FORMAT, stakVersion: STAK_VERSION, schemaVersion: SCHEMA_VERSION,
    meta: {
      name: spec.name, description: `${spec.description}${credits.length ? ` Photos : ${credits.join(', ')} (à remplacer par celles du client).` : ''}`.slice(0, 500),
      category: extra.category ?? niche?.label.slice(0, 40), tags: [...new Set([...(spec.tags ?? []), spec.niche, spec.style])].slice(0, 12),
      niche: spec.niche, style: spec.style,
      exportedAt: new Date().toISOString(), generator: 'Calque Studio',
    } as StakFile['meta'],
    document: { preset: doc.preset, canvas: doc.canvas, layers: doc.layers },
    assets: assetSrcs(doc.layers, doc.canvas.background).map((src) => ({ src, url: ORIGIN + src, ...(sizes.get(src) ?? {}) })),
    fonts: fontRefs(doc.layers),
  };
}

export const ALL = [
  ...SPECS.map((s) => ({ id: `${s.niche}--${s.style}`, spec: s, category: undefined as string | undefined })),
  ...SHOWCASE.map((s) => ({ id: s.id, spec: s as Spec, category: s.category })),
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // Every art style has its template.
  const missing = Object.entries(ART_STYLES).flatMap(([n, ss]) => ss.map((s) => `${n}--${s.id}`)).filter((id) => !SPECS.some((s) => `${s.niche}--${s.style}` === id));
  if (missing.length) throw new Error(`No template for: ${missing.join(', ')}`);
  await mkdir(OUT, { recursive: true });
  for (const t of ALL) {
    const doc = buildSpec(t.spec);
    const s = toStakFile(t.spec, doc, { category: t.category });
    await writeFile(join(OUT, `${t.id}.stak`), JSON.stringify(s));
  }
  console.log(`${ALL.length} templates written`);
}
