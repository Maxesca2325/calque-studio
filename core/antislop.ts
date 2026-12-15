/**
 * Anti "AI slop" checks for render_preview: the visual and textual habits that make a design look
 * machine-made. Each check only adds issues (codes start with slop_) and never changes other checks.
 *
 * Sources and thresholds:
 * - Max's Stak skills (Art Director socle): pure #000/#FFF flat backgrounds outside the tech showroom,
 *   the "night blue + grid + fluo neon" trio, repeated 1 px rules, boxes in boxes, decorative bars,
 *   crushed photo ratios ("ratios photo exacts, zéro écrasement"), clichés (magic wand, robot, light bulb).
 * - Pixelslop "AI Slop Pattern Catalog" (thresholds: glassmorphism 3+, rounded cards with shadows > 4,
 *   everything centred > 70 % of more than 4 texts, icon above heading 3+, redundant heading > 40 %,
 *   score bands 0-1 clean, 2-3 mild, 4-6 sloppy, 7+ terminal).
 *   https://cdn.jsdelivr.net/npm/pixelslop@0.3.8/dist/skill/resources/ai-slop-patterns.md
 * - Impeccable anti-patterns (Paul Bakaus): purple-to-blue gradients, neon on dark, glass everywhere,
 *   identical card grids, generic shadows, default fonts, centre everything.
 *   https://www.mintlify.com/pbakaus/impeccable/concepts/anti-patterns
 * - 925 Studios, "AI slop design tells": indigo-to-purple gradient as the loudest tell, Inter, three
 *   identical rounded cards with soft shadows, generic thin-line icons, weightless headlines.
 *   https://www.925studios.co/blog/ai-slop-design-tells
 * - Wikipedia "Signs of AI writing" (via TechCrunch 2025-11-20, The Decoder, Lit Hub): inflated
 *   importance ("stands as a testament", "plays a vital role", "pivotal"), promotional tone, em dashes,
 *   emoji, lists. https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing
 * - Creative Bloq, "How to spot AI images": hands, garbled text and logos, plastic skin, impossible
 *   light (guidelines only, not measurable here).
 */
import type { Document, TextLayer } from './schema';
import type { CanvasPreset, Rect } from './presets';
import { parseColor } from './color';
import { layerBounds } from './geometry';
import type { Issue } from './lint';
import { hsl, type RuleDeps } from './rules';

type Flat = Exclude<Document['layers'][number], { type: 'group' }>;
type Stop = { offset: number; color: string };

const GENERIC_FONTS = ['inter', 'roboto', 'arial', 'open sans', 'poppins', 'helvetica', 'system-ui'];

/** Hollow or inflated copy, French and English. Each entry: pattern, label shown to the agent. */
export const HOLLOW_COPY: [RegExp, string][] = [
  [/\bbuild faster\b|\bship smarter\b/i, 'slogan creux type « Build faster »'],
  [/r[ée]volution(n|aire)/i, 'révolutionnaire'],
  [/game[- ]?changer/i, 'game changer'],
  [/next[- ]level|niveau sup[ée]rieur/i, 'niveau supérieur'],
  [/\bboost(ez|er)?\b/i, 'boostez'],
  [/\bunlock\b|\blib[ée]r(ez|er) (votre|le) potentiel/i, 'libérez votre potentiel'],
  [/\b[ée]lev(ez|er) (votre|vos)\b|\belevate\b/i, 'élevez votre…'],
  [/\bseamless\b|sans (effort|couture)|\beffortless/i, 'sans effort'],
  [/\btransform(ez|er)? (votre|vos)\b|\btransform your\b/i, 'transformez votre…'],
  [/\bunleash\b|\bpropuls(ez|er)\b/i, 'propulsez'],
  [/dans un monde o[uù]|in today'?s (world|fast)/i, '« dans un monde où »'],
  [/\bplong(ez|eons) (dans|au c)|\bdelve\b/i, 'plongez dans'],
  [/testament|t[ée]moigne de/i, '« témoigne de / testament »'],
  [/joue un r[ôo]le (cl[ée]|crucial|essentiel|vital)|plays? a (vital|key|crucial|pivotal) role/i, '« joue un rôle clé »'],
  [/\bpivotal\b|\bcrucial\b|\bindispensable\b/i, 'importance gonflée (crucial, pivotal)'],
  [/cutting[- ]edge|de pointe|state[- ]of[- ]the[- ]art|\binnovant(e|s)?\b|\binnovative\b/i, 'innovant / de pointe'],
  [/tout[- ]en[- ]un|all[- ]in[- ]one|best[- ]in[- ]class|world[- ]class|de classe mondiale/i, 'tout-en-un / classe mondiale'],
  [/partenaire de confiance|trusted partner/i, 'partenaire de confiance'],
  [/au c(œ|oe)ur de (votre|vos)/i, 'au cœur de votre…'],
  [/\bget started\b|\blearn more\b|\bread more\b/i, 'bouton générique (Get started, Learn more)'],
  [/\bnon seulement\b.*\bmais\b|\bnot only\b.*\bbut\b/i, '« non seulement… mais »'],
  [/ce n'est pas (que |juste |seulement )?[^.]{1,40}, c'est\b|\bit'?s not (just )?[^.]{1,40}, it'?s\b/i, '« ce n\'est pas X, c\'est Y »'],
];

/** Separator glyph between two words, or " / " between two words (not 24/7, 1/2). Line-start list bullets are not separators. */
const SEPARATOR = /\S[ \t\u00a0]+[•·∙●⋅◦|][ \t\u00a0]+\S|[\p{L}\d][•|][\p{L}\d]|\p{L}[ \t\u00a0]+\/[ \t\u00a0]+\p{L}/u;
/** Abbreviations whose final dot is not a full stop (U.S., etc., Inc.). */
const ABBREV = /(?:^|[\s(])(?:\p{L}\.){2,}$|\b(?:etc|inc|ltd|co|corp|av|ave|st|dr|mr|mrs|ms|jr|sr|no|vs|cie|bd|réf|ref|min|max|env|approx)\.$/iu;
export function endsWithPeriod(line: string): boolean {
  const l = line.trim();
  if (!/[^.…]\.$/u.test(l) && !/^[^.]\.$/u.test(l)) return false;
  return !ABBREV.test(l);
}

const PLACEHOLDER = /lorem ipsum|votre (texte|titre|slogan) ici|your (text|title) here|coming soon|\[[^\]]{2,30}\]|xxx+\b/i;

function paintStops(p: unknown): Stop[] {
  const o = p as { type?: string; stops?: Stop[] } | null | undefined;
  return o && (o.type === 'linear' || o.type === 'radial') && Array.isArray(o.stops) ? o.stops : [];
}

/** Purple/violet/magenta stop next to a blue/indigo/cyan stop, both saturated. */
function isAiGradient(stops: Stop[]): boolean {
  const hs = stops.map((s) => { const c = parseColor(s.color); return { ...hsl(c), a: c.a }; })
    .filter((c) => c.a > 0.3 && c.s >= 0.35 && c.l > 0.15 && c.l < 0.85);
  const purple = hs.some((c) => c.h >= 255 && c.h <= 320);
  const blue = hs.some((c) => c.h >= 185 && c.h < 255);
  return purple && blue;
}

export function antiSlop(
  doc: Document,
  preset: CanvasPreset,
  flat: Flat[],
  texts: TextLayer[],
  rects: Map<string, Rect>,
  deps: RuleDeps,
): Issue[] {
  const issues: Issue[] = [];
  const W = doc.canvas.width, H = doc.canvas.height;
  const visible = flat.filter((l) => l.visible && l.opacity > 0.01);
  const niche = deps.niche;
  const size = (t: TextLayer) => deps.layouts.get(t.id)?.fontSize ?? t.fontSize;
  const textOf = (t: TextLayer) => (t.spans?.length ? t.spans.map((s) => s.text).join('') : t.text);
  const all = texts.map(textOf).join('\n');

  // ---------------------------------------------------------------- colour

  // Purple-to-blue gradient: the loudest AI tell (925 Studios, Impeccable, Pixelslop #5).
  const gradientLayers: string[] = [];
  if (isAiGradient(paintStops(doc.canvas.background))) gradientLayers.push('fond du canevas');
  for (const l of visible) {
    const stops = [
      ...paintStops((l as { fill?: unknown }).fill),
      ...(l.type === 'text' && l.gradientFill ? l.gradientFill.stops : []),
    ];
    if (isAiGradient(stops)) gradientLayers.push(`« ${l.id} »`);
  }
  if (gradientLayers.length) issues.push({ severity: 'warning', code: 'slop_ai_gradient',
    message: `Dégradé violet-bleu (le tic IA le plus visible) : ${gradientLayers.join(', ')}. Remplace-le par un aplat de la palette de la sous-niche, ou un dégradé ton sur ton d'une seule teinte, sauf si ce sont les couleurs exactes de la marque.` });

  // Background colour (solid canvas background only).
  const bg = doc.canvas.background as { type: string; color?: string };
  const bgColor = bg.type === 'solid' && bg.color ? parseColor(bg.color) : null;
  const bgHex = bg.type === 'solid' && bg.color ? bg.color.toLowerCase().replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : '';
  const fullCover = visible.some((l) => l.type !== 'text' && layerBounds(l).width * layerBounds(l).height >= 0.9 * W * H);

  // Pure black / white flat background outside the bright tech showroom (Stak socle).
  if (!fullCover && (bgHex === '#000000' || (bgHex === '#ffffff' && niche?.id !== 'tech_showroom'))) {
    issues.push({ severity: 'hint', code: 'slop_pure_bw',
      message: `Fond ${bgHex.toUpperCase()} pur : hors showroom high-tech lumineux, teinte-le (ex. #F6F8FC, #F7F4EF, #12151C, #0E1012 selon la sous-niche). Le noir et le blanc purs font gabarit par défaut.` });
  }

  // Dark background + neon accents (glow or fluo colours): "bleu nuit + grille + néon fluo".
  if (bgColor && hsl(bgColor).l < 0.2) {
    let neon = 0;
    for (const l of visible) {
      const glow = l.type === 'text' && !!l.glow;
      const col = l.type === 'text' ? (l.fill?.type === 'solid' ? l.fill.color : null)
        : l.type === 'icon' ? l.color
        : l.type === 'shape' ? (l.fill?.type === 'solid' ? l.fill.color : l.stroke?.color ?? null) : null;
      const c = col ? hsl(parseColor(col)) : null;
      const fluo = !!c && c.s > 0.8 && c.l > 0.45 && c.l < 0.72 && ((c.h >= 160 && c.h <= 200) || (c.h >= 280 && c.h <= 330) || (c.h >= 70 && c.h <= 110));
      if (glow || fluo) neon++;
    }
    if (neon >= 2) issues.push({ severity: 'warning', code: 'slop_dark_neon',
      message: `Fond sombre avec ${neon} éléments néon (lueur ou couleur fluo cyan, magenta, vert acide) : c'est le cliché IA « bleu nuit + grille + néon ». Garde au plus 1 accent franc, sans lueur, ou passe sur un fond graphite mat (#12151C) avec texte #F5F7FA.` });
  }

  // ---------------------------------------------------------------- effects

  const glows = texts.filter((t) => t.visible && !!t.glow);
  if (glows.length > 1) issues.push({ severity: 'warning', code: 'slop_glow_overuse',
    message: `${glows.length} textes avec une lueur (${glows.map((t) => t.id).join(', ')}) : une lueur partout fait néon IA. Garde-la sur 1 mot au plus, ou aucune.` });

  const glass = visible.filter((l) => (l.backdropBlur ?? 0) > 0);
  if (glass.length >= 3) issues.push({ severity: 'warning', code: 'slop_glass_overuse',
    message: `${glass.length} calques en verre dépoli (backdropBlur) : 1 ou 2 au plus, là où il rend un texte lisible sur une photo chargée.` });

  const rounded = visible.filter((l) => l.type === 'shape' && l.shape === 'rect' && (l.radius ?? 0) >= 8);
  const roundedShadowed = rounded.filter((l) => l.type === 'shape' && !!l.shadow);
  if (roundedShadowed.length > 4) issues.push({ severity: 'warning', code: 'slop_rounded_cards',
    message: `${roundedShadowed.length} rectangles arrondis avec ombre : la carte arrondie partout est un tic IA. Regroupe les infos dans un seul ancrage, sépare par l'espace et la typographie.` });

  // Identical card grid: 3+ rounded rects of the same size.
  {
    const key = (r: Rect) => `${Math.round(r.width / 4)}x${Math.round(r.height / 4)}`;
    const groups = new Map<string, string[]>();
    for (const l of rounded) { const k = key(layerBounds(l)); groups.set(k, [...(groups.get(k) ?? []), l.id]); }
    for (const ids of groups.values()) if (ids.length >= 3) {
      issues.push({ severity: 'hint', code: 'slop_identical_cards',
        message: `${ids.length} cartes arrondies identiques (${ids.join(', ')}) : la grille de cartes jumelles est un gabarit IA. Donne un vrai héros (une carte plus grande) ou remplace par une liste alignée.` });
      break;
    }
  }

  // Boxes in boxes: a filled rect fully inside another filled rect (not a full background).
  {
    const boxes = visible.filter((l) => l.type === 'shape' && l.shape === 'rect' && !!l.fill)
      .map((l) => ({ id: l.id, r: layerBounds(l) }))
      .filter((b) => b.r.width * b.r.height < 0.7 * W * H);
    const nested: string[] = [];
    for (const a of boxes) for (const b of boxes) {
      if (a === b) continue;
      const inside = a.r.x >= b.r.x && a.r.y >= b.r.y && a.r.x + a.r.width <= b.r.x + b.r.width && a.r.y + a.r.height <= b.r.y + b.r.height;
      if (inside && a.r.width * a.r.height < 0.85 * b.r.width * b.r.height) nested.push(`« ${a.id} » dans « ${b.id} »`);
    }
    if (nested.length) issues.push({ severity: 'warning', code: 'slop_nested_boxes',
      message: `Boîte dans une boîte : ${nested.slice(0, 3).join(', ')}. Un seul cadre suffit ; sépare le reste par l'espace et la typographie.` });
  }

  // Uniform soft shadows: 4+ layers with the same blur and offset.
  {
    const sig = new Map<string, number>();
    for (const l of visible) {
      const s = (l as { shadow?: { blur: number; x: number; y: number } | null }).shadow;
      if (s && s.blur > 0) { const k = `${Math.round(s.blur)}/${Math.round(s.x)}/${Math.round(s.y)}`; sig.set(k, (sig.get(k) ?? 0) + 1); }
    }
    const max = Math.max(0, ...sig.values());
    if (max >= 4) issues.push({ severity: 'hint', code: 'slop_uniform_shadows',
      message: `${max} calques avec exactement la même ombre douce : ombre générique de gabarit. Une seule source de lumière, des ombres seulement là où un objet se détache.` });
  }

  // Repeated 1 px rules (Stak socle: "zéro filet 1 px répétitif").
  {
    const rules = visible.filter((l) => l.type === 'shape' && (l.shape === 'line' || l.shape === 'rect') && Math.min(layerBounds(l).width, layerBounds(l).height) <= 1.5 && Math.max(layerBounds(l).width, layerBounds(l).height) >= 40);
    if (rules.length >= 3) issues.push({ severity: 'warning', code: 'slop_hairlines',
      message: `${rules.length} filets de 1 px répétés : tic de gabarit. Sépare par l'espace, ou garde un seul filet porteur de sens.` });
  }

  // ---------------------------------------------------------------- layout

  // Everything centred (Pixelslop #17: more than 4 texts, over 70 % centred).
  {
    const tx = texts.filter((t) => t.visible && t.text.trim());
    const centred = tx.filter((t) => {
      const r = rects.get(t.id);
      return t.align === 'center' && !!r && Math.abs(r.x + r.width / 2 - W / 2) <= 0.03 * W;
    });
    if (tx.length > 4 && centred.length / tx.length > 0.7 && !niche?.expect.central) {
      issues.push({ severity: 'hint', code: 'slop_all_centered',
        message: `${centred.length} textes sur ${tx.length} centrés sur l'axe : tout centrer est le réflexe du gabarit IA. Ferre le bloc d'infos à gauche sur la grille, garde le centrage pour le titre si besoin.` });
    }
    const nonBg = visible.filter((l) => layerBounds(l).width * layerBounds(l).height < 0.7 * W * H);
    const sym = nonBg.filter((l) => { const b = layerBounds(l); return Math.abs(b.x + b.width / 2 - W / 2) <= 0.01 * W; });
    if (nonBg.length >= 5 && sym.length === nonBg.length && !niche?.expect.central) {
      issues.push({ severity: 'hint', code: 'slop_perfect_symmetry',
        message: `Symétrie parfaite : les ${nonBg.length} éléments sont tous sur l'axe central. Décale le sujet sur un tiers ou ferre le texte, une tension asymétrique fait plus studio.` });
    }
  }

  // Icon above every heading (Pixelslop #18: 3+).
  {
    const icons = visible.filter((l) => l.type === 'icon');
    let n = 0;
    for (const ic of icons) {
      const b = layerBounds(ic);
      const hit = texts.some((t) => {
        const r = rects.get(t.id);
        return !!r && r.y >= b.y + b.height - 4 && r.y - (b.y + b.height) <= 40 && b.x < r.x + r.width && b.x + b.width > r.x;
      });
      if (hit) n++;
    }
    if (n >= 3) issues.push({ severity: 'warning', code: 'slop_icon_headers',
      message: `${n} icônes posées au-dessus d'un titre : le motif « icône + titre + texte » répété est un gabarit IA. Garde les icônes à côté du texte (pilule contact) ou retire-les.` });
    const cliche = icons.filter((l) => l.type === 'icon' && /sparkle|stars?-|magic|wand|robot|lightbulb|bulb|rocket|brain/i.test(l.iconName));
    if (cliche.length) issues.push({ severity: 'warning', code: 'slop_cliche_icon', layerId: cliche[0].id,
      message: `Icône cliché IA (${cliche.map((l) => (l as { iconName: string }).iconName).join(', ')}) : étincelles, baguette magique, robot, ampoule, fusée, cerveau. Montre une vraie preuve (photo, produit, chiffre) ou une icône métier précise.` });
    if (icons.length > 6) issues.push({ severity: 'hint', code: 'slop_icon_overload',
      message: `${icons.length} icônes : au-delà de 6 elles deviennent décoration générique. Garde celles qui portent une info (téléphone, WhatsApp, lieu, horaire).` });
  }

  // ---------------------------------------------------------------- type and copy

  // Default font everywhere when no niche reason.
  if (!niche && texts.length) {
    const fams = [...new Set(texts.map((t) => t.fontFamily.toLowerCase()))];
    if (fams.every((f) => GENERIC_FONTS.includes(f))) issues.push({ severity: 'hint', code: 'slop_default_font',
      message: `Seulement des polices par défaut (${fams.join(', ')}) : c'est la typo de tous les gabarits IA. Choisis le pairing de la sous-niche (get_design_guidelines niche) ; Inter reste bien pour les infos pratiques.` });
  }

  const excl = (all.match(/!/g) ?? []).length;
  if (excl > 1 || /!!/.test(all)) issues.push({ severity: 'warning', code: 'slop_exclamation',
    message: `${excl} points d'exclamation : 1 au plus sur tout le visuel. L'enthousiasme vient de l'offre, pas de la ponctuation.` });

  if (/—/.test(all) || /\s–\s/.test(all)) issues.push({ severity: 'warning', code: 'slop_long_dash',
    message: `Tiret long dans le texte : signe typique d'écriture IA (et règle de Max). Remplace par une virgule, deux-points, un point ou un retour à la ligne.` });

  // Full stop at the end of a headline, a kicker, a button or a short label ("Capital For Scale.").
  // The headline full stop was Helmut Krone's 1958 trademark (DDB, VW "Think Small") and is now mostly an inherited
  // habit (Apple) or an AI tic; spacing, line breaks and size already separate the ideas (Gregory Schmidt,
  // "Full stops on Apple ads"). Max's rule: never on a display text.
  {
    const visibleTexts = texts.filter((t) => t.visible && textOf(t).trim());
    const sizes = visibleTexts.map(size).sort((a, b) => a - b);
    const median = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0;
    const biggest = sizes.length ? sizes[sizes.length - 1] : 0;
    const offenders: string[] = [];
    for (const t of visibleTexts) {
      const s = size(t);
      const lines = (deps.layouts.get(t.id)?.lines?.map((l) => l.text) ?? textOf(t).split('\n'))
        .map((l) => l.trim()).filter(Boolean);
      const words = textOf(t).split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
      const display = s >= Math.max(48, 1.6 * median) || (s === biggest && sizes.length > 1 && s >= 1.3 * median);
      const shortLabel = words <= 5 && lines.length <= 1;
      if (!display && !shortLabel) continue;
      const hit = (display ? lines : [textOf(t).trim()]).some((l) => endsWithPeriod(l));
      if (hit) offenders.push(`« ${t.id} »`);
    }
    if (offenders.length) issues.push({ severity: 'warning', code: 'slop_headline_period',
      message: `Point final sur un titre ou un libellé court : ${offenders.join(', ')}. Un titre d'affiche ne prend pas de point, c'est un tic IA (et une mode publicitaire des années 60). Retire-le ; l'espace, le retour à la ligne et la taille séparent déjà les idées. Le point reste normal dans une phrase de texte courant.` });
  }

  // Separator dots or bars between short labels ("NEW YORK • CHICAGO", "Brand | Tagline", "Lun · Mar").
  {
    const offenders: string[] = [];
    for (const t of texts) {
      if (!t.visible) continue;
      const lines = textOf(t).split('\n');
      if (lines.some((l) => SEPARATOR.test(l))) offenders.push(`« ${t.id} » (${textOf(t).replace(/\s+/g, ' ').trim().slice(0, 40)})`);
    }
    if (offenders.length) issues.push({ severity: 'warning', code: 'slop_separator',
      message: `Séparateur décoratif entre deux libellés : ${offenders.join(', ')}. Le point « • », le point médian « · » ou la barre « | » entre deux mots est un tic IA. Sépare par l'espace (deux calques texte alignés sur la grille, ou un grand écart dans la même ligne), par un retour à la ligne, ou écris-le comme une phrase (virgule, « et », « & »).` });
  }

  {
    // Only cased scripts can shout. Arabic, Hebrew and other caseless scripts are ignored here:
    // their letters are unchanged by toUpperCase(), which used to count every word as capitals.
    const casedLetters = (w: string) => [...w.replace(/[^\p{L}]/gu, '')].filter((ch) => ch.toUpperCase() !== ch.toLowerCase());
    const words = all.split(/\s+/).filter((w) => casedLetters(w).length >= 2);
    const caps = words.filter((w) => casedLetters(w).every((ch) => ch === ch.toUpperCase()));
    const share = words.length ? caps.length / words.length : 0;
    if (words.length >= 12 && share > 0.6) issues.push({ severity: 'hint', code: 'slop_caps_overuse',
      message: `${Math.round(share * 100)} % des mots en capitales : tout crier n'est plus de la hiérarchie. Capitales pour le titre court et les labels, casse normale ailleurs.` });
  }

  const hollow = HOLLOW_COPY.filter(([re]) => re.test(all)).map(([, label]) => label);
  if (hollow.length) issues.push({ severity: 'warning', code: 'slop_hollow_copy',
    message: `Formules creuses typiques de l'IA : ${hollow.join(' ; ')}. Remplace par un fait concret du brief (prix, délai, lieu, résultat chiffré, nom du produit).` });

  // Fill-in zones (fillIn: true) are fields the client writes later (price, date, phone): their marker is allowed.
  const fillIns = texts.filter((t) => t.fillIn);
  const ph = texts.filter((t) => !t.fillIn).map(textOf).join('\n').match(PLACEHOLDER);
  if (ph) issues.push({ severity: 'error', code: 'slop_placeholder',
    message: `Texte de remplissage visible (« ${ph[0]} ») : remplace-le par le vrai contenu du brief ou retire le calque. Si c'est une zone que le client remplira (prix, date, numéro), mets fillIn: true sur ce calque texte.` });
  if (fillIns.length) issues.push({ severity: 'hint', code: 'fill_in_zone',
    message: `${fillIns.length} zone(s) à remplir avant publication : ${fillIns.map((t) => `${t.id} (« ${textOf(t).slice(0, 40)} »)`).join(', ')}.` });

  // Redundant information: a heading repeated by the text right under it (Pixelslop #19, > 40 %).
  {
    const sig = (s: string) => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []));
    const sorted = texts.filter((t) => rects.get(t.id)).sort((a, b) => rects.get(a.id)!.y - rects.get(b.id)!.y);
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i], b = sorted[i + 1];
      if (size(a) < 1.3 * size(b)) continue;
      const ha = sig(textOf(a)), hb = [...sig(textOf(b))];
      if (ha.size < 2 || !hb.length) continue;
      const rep = hb.filter((w) => ha.has(w)).length / hb.length;
      if (rep > 0.4) { issues.push({ severity: 'hint', code: 'slop_redundant', layerId: b.id,
        message: `« ${b.id} » répète ${Math.round(rep * 100)} % des mots du titre « ${a.id} » : le sous-titre doit apporter une info nouvelle (prix, date, preuve), pas reformuler.` }); break; }
    }
  }

  // ---------------------------------------------------------------- images

  // Crushed photo: fit "fill" with a ratio that differs from the source (Stak: "ratios photo exacts, zéro écrasement").
  if (deps.imageSize) {
    for (const l of visible) {
      if (l.type !== 'image' || l.fit !== 'fill') continue;
      const s = deps.imageSize(l.src);
      if (!s) continue;
      const cw = s.width * (l.crop?.width ?? 1), ch = s.height * (l.crop?.height ?? 1);
      const src = cw / ch, box = l.width / l.height;
      const diff = Math.abs(src / box - 1);
      if (diff > 0.03) issues.push({ severity: 'error', code: 'image_stretched', layerId: l.id,
        message: `Photo « ${l.id} » écrasée de ${Math.round(diff * 100)} % (fit "fill", ratio source ${src.toFixed(2)} contre cadre ${box.toFixed(2)}). Mets fit "cover" (ou "contain"), ou un cadre au ratio de la photo.` });
    }
  }

  // ---------------------------------------------------------------- score

  const codes = new Set(issues.map((i) => i.code).filter((c) => c.startsWith('slop_')));
  if (codes.size >= 4) issues.push({ severity: codes.size >= 7 ? 'error' : 'warning', code: 'slop_score',
    message: `${codes.size} signes d'esthétique IA à la fois (${[...codes].join(', ')}) : niveau ${codes.size >= 7 ? 'terminal' : 'sloppy'} sur l'échelle Pixelslop (0-1 propre, 2-3 léger, 4-6 sloppy, 7+ terminal). Reprends la sous-niche et son blueprint avant de corriger au détail.` });

  void preset; void H;
  return issues;
}

/** Anti-slop guide for get_design_guidelines: the measured codes plus what only the eye can judge. */
export const ANTI_SLOP_GUIDE = `## Anti AI slop (render_preview codes slop_*, image_stretched)
Sources: Max's Stak skills; Pixelslop AI Slop Pattern Catalog; Impeccable anti-patterns (Paul Bakaus); 925 Studios "AI slop design tells"; Wikipedia "Signs of AI writing"; Creative Bloq "How to spot AI images".
Visual (measured):
- slop_ai_gradient: purple-to-blue / indigo-to-violet gradient on the background, a shape or text. Use a flat sub-niche colour or a single-hue gradient.
- slop_dark_neon: dark background + 2 or more neon elements (glow, fluo cyan/magenta/acid green). The banned trio "night blue + grid + fluo neon". Matte graphite #12151C with off-white text instead.
- slop_glow_overuse: more than 1 glowing text. slop_glass_overuse: 3+ backdropBlur layers (1-2 max, only for readability).
- slop_rounded_cards: more than 4 rounded rects with shadows. slop_identical_cards: 3+ identical rounded cards. slop_nested_boxes: a box inside a box. slop_uniform_shadows: 4+ identical soft shadows. slop_hairlines: 3+ repeated 1 px rules.
- slop_all_centered: more than 4 texts, over 70% centred on the axis. slop_perfect_symmetry: every element on the central axis. Prefer a flush-left grid and an asymmetric tension (unless the niche is central).
- slop_icon_headers: 3+ icons stacked above headings. slop_cliche_icon: sparkles, magic wand, robot, light bulb, rocket, brain. slop_icon_overload: more than 6 icons.
- slop_default_font: only default fonts (Inter, Roboto, Arial, Open Sans, Poppins) with no niche reason. slop_pure_bw: flat #000000 or #FFFFFF background outside the bright tech showroom.
- cutout_hard_edge (rules.ts): a cut-out whose silhouette ends on a straight cut inside the canvas (a torso stopped in mid-air, or flush on a panel edge while spilling out on the sides). Bleed it off the canvas edge, gradientFade the cut, hide it behind an opaque band in front, or keep the whole photo framed. Never put a drop shadow on the cut.
- image_stretched (error): photo with fit "fill" whose ratio differs from the source by more than 3%. Exact photo ratios, zero crushing.
- slop_score: 4+ slop signs at once (Pixelslop bands: 0-1 clean, 2-3 mild, 4-6 sloppy warning, 7+ terminal error).
Text (measured):
- slop_headline_period: no full stop at the end of a headline, kicker, button or short label (Helmut Krone's 1958 DDB trademark, now an inherited habit; Gregory Schmidt, "Full stops on Apple ads"). Running sentences keep their period.
- slop_separator: no "•", "·" or "|" (or " / ") between two labels ("NEW YORK • CHICAGO"). Separate with space, a line break, or write it as a phrase ("New York & Chicago").
- slop_long_dash: no long dash in any text. slop_exclamation: 1 exclamation mark at most on the whole visual. slop_caps_overuse: more than 60% of cased-script words in capitals (caseless scripts such as Arabic are ignored).
- slop_hollow_copy: inflated or empty formulas (révolutionnaire, boostez, élevez votre, sans effort, de pointe, tout-en-un, partenaire de confiance, joue un rôle clé, témoigne de, plongez dans, dans un monde où, non seulement… mais, ce n'est pas X c'est Y, Build faster, Get started, Learn more). Replace with a concrete fact from the brief.
- slop_placeholder (error): Lorem ipsum, "votre texte ici", [brackets], XXX left visible. A field the client fills in later (price, date, phone you must not invent) is a text layer with fillIn: true: its marker ([Prix], "Jusqu'au [date]") is allowed and render_preview lists it as fill_in_zone (hint). slop_redundant: a subtitle that repeats more than 40% of the title's words.
- ai_tics (already): decorative bars, more than one "•", "✦", system emoji.
Judgement (look at the preview, the linter cannot see these):
- AI images: never an AI-generated photo with hands, fingers, teeth or readable text/logos (they come out wrong), plastic airbrushed skin, impossible light or reflections, warped jewellery, broken patterns. Prefer real stock photos (search_stock_photos) or the user's own photos, and never an external flat image generator: 100% native Calque layers.
- Cliché stock: no handshake, light bulb, person pointing at a laptop, diverse team laughing at a salad, globe with network lines, generic city skyline. Pick a photo that shows the actual product, place or person.
- Emoji and generic icons are decoration, not information: an icon must carry an info (phone, WhatsApp, place, time) or go.
- Three identical feature cards, a hero metric with a gradient, glass cards everywhere, dark mode with glowing accents: the "ten thousand other products" look. Start from the sub-niche card and its blueprint instead.
- No caption, hashtags or long plan in the chat: the design is made in Calque, the answer is 3 lines max (editor link, export link, one short sentence), unless the user asks for the text.
`;
