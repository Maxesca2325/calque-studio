/**
 * Niche cards: for each sub-niche of Max's Stak skills, the reference designers and studios from around the
 * world (with their source), the rules taken from them, and the measurable expectations that render_preview
 * checks when an agent passes `niche`. Palettes and blueprints come from the Stak sub-niche matrix (playbook.ts),
 * improved with the references.
 */

import { ART_STYLES, styleCard, STYLE_FINISHING, type ArtStyle } from './artStyles';

export type FontClass = 'serif' | 'sans' | 'condensed' | 'heavy' | 'display' | 'script';

/** Class of each font in the Calque catalogue (list_fonts). Unknown fonts are not judged. */
export const FONT_CLASS: Record<string, FontClass> = {
  'Playfair Display': 'serif', 'DM Serif Display': 'serif', Cinzel: 'serif',
  Inter: 'sans', Montserrat: 'sans', Poppins: 'sans', Rubik: 'sans', Cairo: 'sans',
  Anton: 'condensed', 'Bebas Neue': 'condensed', 'Barlow Condensed': 'condensed', Oswald: 'condensed', Teko: 'condensed',
  'Archivo Black': 'heavy', 'Bowlby One': 'heavy', 'Russo One': 'heavy',
  Bangers: 'display', 'Black Ops One': 'display', Bungee: 'display', Creepster: 'display', 'Lilita One': 'display',
  'Luckiest Guy': 'display', Nosifer: 'display', Righteous: 'display', 'Special Elite': 'display', 'Permanent Marker': 'script',
  Caveat: 'script', Lobster: 'script', Pacifico: 'script', 'Sedgwick Ave Display': 'script',
};

/** Fonts that can set Arabic/RTL titles. A Latin serif expectation must not override these. */
export const ARABIC_FONTS = new Set([
  'Cairo', 'Amiri', 'Noto Kufi Arabic', 'Noto Naskh Arabic', 'IBM Plex Sans Arabic', 'Rubik',
]);
export const isArabicFont = (family: string) => ARABIC_FONTS.has(family);

export interface Reference { name: string; origin: string; url: string; lesson: string }

export interface Niche {
  id: string;
  label: string;
  /** Words that point to this niche in a brief (French, Creole, English). */
  matches: string[];
  references: Reference[];
  palette: string;
  type: string;
  photo: string;
  composition: string;
  blueprints: string;
  avoid: string;
  /** What the linter expects when the agent passes this niche. */
  expect: NicheExpect;
  /** Art directions of the niche (artStyles.ts): the agent picks one and carries it to the end. */
  styles?: ArtStyle[];
  /** The style the agent declared, when resolved with resolveNiche(niche, style). */
  activeStyle?: ArtStyle;
}

export interface NicheExpect {
  background?: 'light' | 'dark';
  titleClasses?: FontClass[];
  /** Case of the main title: capitals (fight bills, matchday) or mixed case (editorial, health, finance). */
  titleCase?: 'caps' | 'mixed';
  /** Photo treatment: a cut-out subject, a full-bleed photo, a framed photo, or no photo (typographic). */
  photo?: 'cutout' | 'full_bleed' | 'framed' | 'none';
  /** Share of the canvas the main image must cover (0-1). */
  minImageShare?: number;
  minWhitespace?: number;
  maxColors?: number;
  /** No glow, extrude, 3D material or neon on text: calm, premium niches. */
  calm?: boolean;
  /** Background hues that break the niche (warm beige for a tech showroom…). */
  forbidWarmBeige?: boolean;
  /** Off-thirds is expected (central, symmetric compositions). */
  central?: boolean;
}

const R = {
  hara: { name: 'Kenya Hara (MUJI)', origin: 'Japan', url: 'https://qz.com/quartzy/1140182/mujis-design-philosophy-is-emptiness-not-minimalism-says-kenya-hara', lesson: 'Emptiness is "a creative receptacle", not minimalism: leave space that the viewer fills, plain surfaces, no insistence.' },
  aesop: { name: 'Aesop', origin: 'Australia', url: 'https://www.wallpaper.com/fashion-beauty/aesop-store-design', lesson: 'A presence that "does not scream out to passers-by": natural materials (plaster, stone, wood), soothing muted palette, each place shaped by its own context.' },
  tanaka: { name: 'Ikko Tanaka (Nihon Buyo poster)', origin: 'Japan', url: 'https://peoplesgdarchive.org/item/13853/nihon-buyo-theater-poster', lesson: 'Tradition made modern: a figure built from a few flat geometric colour blocks on a plain background, small justified type in a corner.' },
  hatch: { name: 'Hatch Show Print', origin: 'USA', url: 'https://en.wikipedia.org/wiki/Hatch_Show_Print', lesson: 'Event posters printed from hand-carved vintage wood type: big stacked lettering does the work, few inks.' },
  wyman: { name: 'Lance Wyman (Mexico 68)', origin: 'Mexico', url: 'https://www.vam.ac.uk/articles/iconic-design-official-poster-for-the-mexico-1968-olympic-games', lesson: 'Radiating parallel lines joining the logo to the word and running to the borders, drawn from Huichol folk art, in vibrant colourways: a whole system from one graphic gesture.' },
  aicher: { name: 'Otl Aicher (Munich 72)', origin: 'Germany', url: 'https://www.smithsonianmag.com/innovation/this-graphic-artists-olympic-pictograms-changed-urban-design-forever-180978256/', lesson: 'Pictograms on a strict grid with 45° diagonals, "non-heroic" figures, light fresh blues, greens, orange and yellow.' },
  pearlfisher: { name: 'Pearlfisher (McDonald\'s packaging)', origin: 'UK', url: 'https://www.dezeen.com/2021/02/18/mcdonalds-packaging-playful-graphics-pearlfisher/', lesson: 'Each product shown as its "best self" with one bold simplified ingredient graphic (a dripping yellow stripe = cheese) and minimal text: item name + logo.' },
  sato: { name: 'Kashiwa Satō (Uniqlo)', origin: 'Japan', url: 'https://www.nippon.com/en/people/e00109/', lesson: 'Find the core message and design "a potent anchor image or symbol" that crosses language barriers; a bilingual wordmark with "exquisite incongruity" that makes people look twice.' },
  keita: { name: 'Seydou Keïta', origin: 'Mali', url: 'https://www.metmuseum.org/toah/works-of-art/1997.364', lesson: 'Studio portraits with "pattern on pattern": the fabric of the clothes and the backdrop guide the eye up to a confident face.' },
  supreme: { name: 'Supreme box logo (after Barbara Kruger)', origin: 'USA', url: 'https://en.wikipedia.org/wiki/Supreme_(brand)', lesson: 'White Futura Heavy Oblique in a red box: one slab of type as the whole identity.' },
  ahn: { name: 'Ahn Sang-soo', origin: 'South Korea', url: 'https://en.wikipedia.org/wiki/Ahn_Sang-soo_(designer)', lesson: 'Experimental typefaces made to counter "the monotony and rigidity" of existing letters: the letterform itself becomes the image.' },
  mastercard: { name: 'Pentagram, Michael Bierut (Mastercard)', origin: 'USA', url: 'https://www.pentagram.com/work/mastercard/story', lesson: 'Reduce the mark to its "purest form", colours calibrated to glow on any background, a rounded sans echoing the shapes: flexible for digital.' },
  wollner: { name: 'Alexandre Wollner', origin: 'Brazil', url: 'https://revistapesquisa.fapesp.br/en/a-bridge-to-the-world/', lesson: 'Brazilian modernist identities that are "geometric, logical and functional", built from circles, squares and triangles with compass and ruler.' },
  scher: { name: 'Paula Scher (The Public Theater)', origin: 'USA', url: 'https://www.pentagram.com/work/25-years-at-the-public-a-love-story?gad=1', lesson: 'Street typography in an "extremely active, unconventional and almost graffiti-like juxtaposition": type is the image; one bold typeface (Knockout) varied season after season.' },
  yokoo: { name: 'Tadanori Yokoo', origin: 'Japan', url: 'https://www.ssense.com/en-us/editorial/art/aesthetic-shock-designer-tadanori-yokoo-2', lesson: 'Colourful psychedelic pop collage, dense on purpose, with the rising-sun rays reworked as a background.' },
  ghana: { name: 'Ghanaian hand-painted film posters', origin: 'Ghana', url: 'https://en.wikipedia.org/wiki/Ghanaian_film_poster', lesson: 'Bright palettes and exaggerated figures, backdrops and explosions, made to pull crowds to mobile cinemas: they beat imported printed posters.' },
  drapo: { name: 'Haitian Vodou flags (drapo)', origin: 'Haiti', url: 'https://en.wikipedia.org/wiki/Haitian_Vodou_art', lesson: 'A central image inside a diamond border, the whole field covered in sparkling sequins or geometric patterns, vèvè trace-work emblems, often made in pairs.' },
  abifares: { name: 'Huda Smitshuijzen AbiFarès', origin: 'Lebanon / Netherlands', url: 'https://eyeondesign.aiga.org/talking-type-and-culture-with-dr-huda-smitshuijzen-abifares/', lesson: 'Several scripts as "a single family having a civil conversation": no language overpowers the other, and another culture is "not a mirror of yourself, and not something exotic either".' },
  dheer: { name: 'Sudarshan Dheer', origin: 'India', url: 'https://www.afaqs.com/news/advertising/20842_sudarshan-dheer-the-identity-maker', lesson: 'Marks that tell one story (Hindustan Petroleum: oil spreading evenly from a circle across the country); "you have to feel it to create it".' },
  rams: { name: 'Dieter Rams', origin: 'Germany', url: 'https://www.vitsoe.com/gb/about/good-design', lesson: '"Good design is as little design as possible": honest, unobtrusive, thorough to the last detail.' },
  vignelli: { name: 'Massimo Vignelli', origin: 'Italy / USA', url: 'https://www.rit.edu/vignellicenter/sites/rit.edu.vignellicenter/files/documents/The%20Vignelli%20Canon.pdf', lesson: 'A few typefaces, one or two sizes, the right grid; "white space provides the silence".' },
} satisfies Record<string, Reference>;

export const NICHES: Niche[] = [
  {
    id: 'wellness', label: 'Pilates, yoga, wellbeing, spa, skincare',
    matches: ['pilates', 'yoga', 'bien-être', 'spa', 'skincare', 'institut', 'massage', 'méditation', 'esthétique', 'cosmétique'],
    references: [R.hara, R.aesop],
    palette: 'Linen #F7F4EF or stone #EFECE6, sage #7B7A5D, moss #4F5140, soft ink #2B211D; alabaster #F6F2EC + clay rose #C78781 for skincare. One muted accent, never pure white or black.',
    type: 'Fine editorial serif for the title (Playfair Display or DM Serif Display, mixed case) + light sans (Inter 400). Small, calm sizes: title 60-110 px rather than 170.',
    photo: 'Natural light, natural materials (stone, plaster, linen, wood), real people at rest, skin and texture close-ups. No studio flash, no fake glossy 3D.',
    composition: 'Emptiness as the main element (Hara): 40% or more of the canvas empty, one photo in an arch or tall block, title and footer quietly aligned on the grid. Aesop: nothing shouts; the offer is a line, not a badge.',
    blueprints: 'I (airy editorial / arch), H (Swiss grid), C for skincare (magazine portrait).',
    avoid: 'Dark docks, neon, glow, 3D text, discount stickers, more than 3 colours, aggressive caps.',
    expect: { background: 'light', titleClasses: ['serif', 'sans'], titleCase: 'mixed', minWhitespace: 0.35, maxColors: 3, calm: true },
  },
  {
    id: 'combat_sport', label: 'Boxing, MMA, CrossFit, bodybuilding',
    matches: ['boxe', 'boxing', 'mma', 'crossfit', 'musculation', 'gym', 'fitness', 'powerlifting', 'combat', 'lutte'],
    references: [R.hatch, R.ghana],
    palette: 'Carbon #0E1012, steel #1C2026, off-white #F2F2F0 + ONE strong accent (red #D91E2A or orange #F95700). Or the poster-paper version: off-white with black and red ink only.',
    type: 'Ultra-bold condensed caps (Anton, Bebas Neue, Barlow Condensed 900) stacked like wood type: each line a different size so the stack fills the width (Hatch Show Print), + a technical sans for date and place.',
    photo: 'Dramatic chiaroscuro, low angle, sweat and tension; the athlete cut out and big. Ghana posters: exaggerate the strength and the stakes, it pulls the crowd.',
    composition: 'Fight-poster hierarchy: names in a stacked block, "VS" small, date/place in a band. Title behind the athlete (C) or bold columns (D).',
    blueprints: 'D (dynamic columns), C (title behind athlete), F (bands).',
    avoid: 'Pastels, soft beige, delicate serif, script fonts, more than 3 inks.',
    expect: { background: 'dark', titleClasses: ['condensed', 'heavy'], titleCase: 'caps', maxColors: 3 },
  },
  {
    id: 'field_sport', label: 'Football, running, athletics, outdoor, sport events',
    matches: ['football', 'foot', 'soccer', 'running', 'course', 'marathon', 'athlétisme', 'basket', 'match', 'tournoi', 'championnat'],
    references: [R.wyman, R.aicher],
    palette: 'Mineral white #F5F5F2, cobalt #1438B8 (or pitch green #137A4B), ink #111317, acid yellow #E8F038 accent; for a tournament identity, a vibrant colourway set (Mexico 68) or light fresh blues/greens/orange (Munich 72).',
    type: 'Condensed or sport display (Oswald, Teko, Bebas Neue) + clean sans (Inter). One type system for the whole event.',
    photo: 'Daylight, frozen motion, the subject breaking the frame; teams and crowds for tournaments.',
    composition: 'One graphic gesture repeated as a system: radiating parallel lines running to the borders (Wyman) or a strict grid with 45° diagonals and simple pictograms (Aicher). Diagonals carry the energy.',
    blueprints: 'D (dynamic), H (asymmetric), F (bands); for a tournament series, keep the same line system on every visual.',
    avoid: 'Brown/beige static palettes, spa softness, more than 4 colours, heroic clip-art.',
    expect: { titleClasses: ['condensed', 'heavy', 'sans'], maxColors: 4 },
  },
  {
    id: 'fast_food', label: 'Fast-food, street food, burgers, pizza, delivery',
    matches: ['fast-food', 'fast food', 'burger', 'pizza', 'street food', 'fritay', 'livraison', 'snack', 'poulet', 'griot'],
    references: [R.pearlfisher, R.ghana],
    palette: 'Cream #F6EFE2 or charcoal #141413, ember red #C81E1E, warm yellow #F4B400 (or fresh green #74C000). Flat bold colour fields.',
    type: 'Extra-bold rounded or display sans (Archivo Black, Lilita One, Poppins 800) + readable sans for the price.',
    photo: 'Saturated appetite close-up of THE product, big. Pearlfisher: show each product as its "best self"; one bold simplified ingredient graphic (cheese drip, yolk circle) is enough decoration.',
    composition: 'Product hero 50-65% of the canvas, name + price + logo and almost nothing else. A curve or diagonal split (B) or a colour wave (A).',
    blueprints: 'B (split with product), A (curve base), AD-5 (direct offer).',
    avoid: 'Faded pastels, corporate layouts, long ingredient lists, more than 4 colours.',
    expect: { maxColors: 4 },
  },
  {
    id: 'cafe_bakery', label: 'Specialty coffee, matcha, artisan bakery, healthy food',
    matches: ['café', 'coffee', 'matcha', 'boulangerie', 'pâtisserie artisanale', 'bakery', 'healthy', 'jus', 'vegan', 'smoothie'],
    references: [R.hara, R.tanaka],
    palette: 'Oat cream #F4EDE3, forest green #1E3A2F (or espresso #2B211D), copper #B86B43; healthy: fresh white #F7F9F4, botanical green #2E7D32, citrus #F59E0B touch.',
    type: 'Artisan serif (DM Serif Display) or warm geometric sans (Poppins, Montserrat) + fine sans. Mixed case.',
    photo: 'Morning light, ceramics, grain, wood; ingredient macro for healthy. One object, plenty of table around it.',
    composition: 'Plain background, few elements: a cup or loaf as a flat, calm shape (Tanaka) and generous empty space (Hara). Footer menu or hours as a fine typographic line.',
    blueprints: 'I (airy editorial), H (Swiss grid), B (vertical split, calm).',
    avoid: 'Fast-food red/yellow, loud promo badges, dark heavy docks.',
    expect: { background: 'light', titleClasses: ['serif', 'sans'], minWhitespace: 0.3, maxColors: 3, calm: true },
  },
  {
    id: 'fine_dining', label: 'Fine dining, wine, gastronomy, haute pâtisserie',
    matches: ['gastronomie', 'fine dining', 'restaurant gastronomique', 'vin', 'wine', 'chef', 'dégustation', 'traiteur haut de gamme'],
    references: [R.hara, R.tanaka],
    palette: 'Ink #0D0B0A or ivory #F8F5F0, brushed gold #C5A059, bordeaux #5C1624 or emerald #12312B.',
    type: 'High-contrast couture serif with open tracking (Playfair Display, Cinzel for short caps) + a discreet fine sans.',
    photo: 'Elegant chiaroscuro, minimalist plating, one dish on a large plate.',
    composition: 'Silence: 45% or more empty. One dish or one bottle, small type aligned to a margin (Tanaka puts the text block in a corner and lets the image breathe).',
    blueprints: 'J (full frame + cartouche), C (magazine), F (fine rules).',
    avoid: 'Promo docks, bursts of colour, text-heavy menus, display fonts.',
    expect: { titleClasses: ['serif'], titleCase: 'mixed', minWhitespace: 0.4, maxColors: 3, calm: true },
  },
  {
    id: 'luxury_fashion', label: 'Luxury fashion, jewellery, perfume, haute coiffure, African fashion',
    matches: ['mode', 'luxe', 'bijou', 'joaillerie', 'parfum', 'couture', 'coiffure', 'wax', 'pagne', 'boutique de mode'],
    references: [R.sato, R.keita],
    palette: 'Black #0E0D0C / gallery white #F9F8F6, matte gold #B89758 or bordeaux #6E1423. For African prints, the fabric brings the colour: keep everything else neutral.',
    type: 'Massive couture serif (Playfair Display 900, Cinzel) + micro-caption sans with wide tracking.',
    photo: 'Tight editorial portrait, confident face. Keïta: pattern on pattern (outfit against a patterned backdrop) with the eye led up to the face; Satō: one iconic anchor image, not a catalogue.',
    composition: 'One anchor image filling the frame, the brand name as a calm slab, 35%+ breathing. Magazine (C) or lookbook rules (F).',
    blueprints: 'C (magazine), F (lookbook), J (discreet cartouche).',
    avoid: 'Discount badges, many pop colours, effects, stock "fashion" clichés.',
    expect: { titleClasses: ['serif', 'sans'], minWhitespace: 0.3, maxColors: 3, calm: true },
  },
  {
    id: 'streetwear', label: 'Streetwear, sneakers, urban ready-to-wear',
    matches: ['streetwear', 'sneakers', 'baskets', 'drop', 'hoodie', 'urbain', 'hype'],
    references: [R.supreme, R.ahn],
    palette: 'Concrete #F2F2EE, matte black #111111 + one saturated shock (cobalt #1438B8, red #D91E2A or acid #DDF22E).',
    type: 'Heavy oblique or tight neo-grotesque (Archivo Black, Montserrat 900, Anton): one slab of type in a colour box can be the whole visual (Supreme). Ahn Sang-soo: letters can break their own frame and become the image.',
    photo: 'Direct flash, raw attitude, subject cut out and breaking the frame.',
    composition: 'Type as image: a box or band of heavy type, the product or model overlapping it. Brutal Swiss grid (H) or bands (F).',
    blueprints: 'D (dynamic), F (bands), H (brutal Swiss).',
    avoid: 'Soft romantic beige, classic serif, decorative effects.',
    expect: { titleClasses: ['heavy', 'condensed', 'sans'], maxColors: 3 },
  },
  {
    id: 'tech_showroom', label: 'Electronics, phones, gadgets, accessories, Starlink',
    matches: ['téléphone', 'iphone', 'android', 'électronique', 'gadget', 'accessoires', 'power bank', 'écouteurs', 'starlink', 'console'],
    references: [R.rams, R.hara],
    palette: 'Pure white #FFFFFF or cold grey #F4F7FB, or matte graphite #12151C, night blue #0B1340, brand accent 10%.',
    type: 'Geometric sans 800 vs 400 (Montserrat, Inter, Poppins). No serif, no script.',
    photo: '100% cut-out products, intact ratios, one welded cluster; screens and camera visible.',
    composition: 'Rams: as little design as possible, every detail thorough; the products are the decoration. Fan (G1), macro edge (G2) or orbit (G3).',
    blueprints: 'G1, G2, G3.',
    avoid: 'Warm beige or cream backgrounds, cyber-neon dark mode, raw square thumbnails with mismatched backgrounds.',
    expect: { titleClasses: ['sans', 'heavy'], maxColors: 3, forbidWarmBeige: true },
  },
  {
    id: 'saas_fintech', label: 'SaaS, AI, fintech, digital agency, mobile money',
    matches: ['saas', 'ia', 'ai', 'fintech', 'application', 'app', 'agence digitale', 'moncash', 'natcash', 'transfert'],
    references: [R.mastercard, R.wollner],
    palette: 'Ice white #F6F8FC or slate #0B1120, ink #111827, royal blue #1D4ED8 / indigo #4F46E5 or emerald #10B981.',
    type: 'Neo-grotesque or geometric sans 800 vs 400 (Inter, Montserrat, Rubik); a rounded sans when the mark is round (Mastercard).',
    photo: 'A real expressive person using the product; UI cards in backdropBlur glass.',
    composition: 'Reduce every mark to its purest form (Bierut) and build from basic geometry, logically (Wollner): circles, squares, a strict grid. Colours calibrated to stay bright on light and dark.',
    blueprints: 'H (Swiss grid), A (curve + human), E (proof).',
    avoid: 'Icon flowcharts, neon black, ornaments, more than 3 colours.',
    expect: { titleClasses: ['sans', 'heavy'], maxColors: 3, calm: true },
  },
  {
    id: 'concert_festival', label: 'Concert, club night, festival, theatre, cinema, culture',
    matches: ['concert', 'soirée', 'festival', 'club', 'dj', 'kompa', 'rara', 'théâtre', 'cinéma', 'spectacle', 'artiste'],
    references: [R.scher, R.yokoo, R.ghana],
    palette: 'Charcoal #121214 or night indigo #0D1B2A, cream #F3EDE2, vermilion #E8501A or petrol #0D4F6B. Culture posters may go vivid and dense (Yokoo, Ghana) with up to 5 colours.',
    type: 'One bold condensed display used as image (Scher: Knockout varied each season; here Anton, Bebas Neue, Oswald), + a technical sans for date/place.',
    photo: 'Massive artist portrait, stage light; or an exaggerated hand-painted-style scene (Ghana) to pull the crowd.',
    composition: 'Type IS the image: active, unconventional juxtaposition of big words (Scher). Density is allowed on purpose (Yokoo collage, rising-sun rays) as long as the artist, date and place read at 5 m.',
    blueprints: 'D (artist columns), F, C; a series of events keeps one typeface and changes the colourway.',
    avoid: 'Sage corporate layouts, timid small titles.',
    expect: { background: 'dark', titleClasses: ['condensed', 'heavy', 'display'], minWhitespace: 0.1, maxColors: 5 },
  },
  {
    id: 'haitian_culture', label: 'Haitian ceremony, Vodou, patron feast, cultural heritage, church event',
    matches: ['vodou', 'vaudou', 'lwa', 'fête patronale', 'cérémonie', 'kanaval', 'carnaval', 'patrimoine', 'église', 'culte', 'konvansyon'],
    references: [R.drapo, R.abifares],
    palette: 'Deep red #6B1118, bright gold #F2B705, cream #FFF8EC; drapo-inspired fields of one shimmering colour with a contrasting central motif.',
    type: 'Noble serif (Playfair Display, Cinzel) + very readable bold sans. French and Creole set as equals (AbiFarès): same family, clear levels, no language as a tiny afterthought.',
    photo: 'Real ceremony or community photos with consent and dignity; portrait space when asked.',
    composition: 'Drapo structure: a central image inside a diamond frame (rotated square), a textured field around it, pairs of symbols when two lwa or two themes are honoured. Central and symmetric on purpose.',
    blueprints: 'C (central portrait), D (multi-day programme in columns), drapo diamond (central motif).',
    avoid: 'Cold tech styles, mockery or horror clichés of Vodou, invented vèvè (draw a real vèvè only from a reference the user gives).',
    expect: { titleClasses: ['serif', 'sans', 'heavy'], maxColors: 4, central: true },
  },
  {
    id: 'conference', label: 'Conference, summit, masterclass, training, school',
    matches: ['conférence', 'sommet', 'forum', 'masterclass', 'formation', 'webinaire', 'atelier', 'école', 'université', 'séminaire'],
    references: [R.aicher, R.vignelli],
    palette: 'Mineral white #F8FAFC, navy #0F172A + one bright accent (blue #2563EB or coral #EA580C).',
    type: 'Structured Swiss sans 800 vs 400 (Inter, Montserrat). Two sizes for the programme (Vignelli).',
    photo: 'Speakers cut out cleanly and consistently (same crop, same light).',
    composition: 'Strict modular grid; simple pictograms for practical info (date, place, online) in the Aicher spirit; speakers aligned on the same baseline.',
    blueprints: 'H (modular Swiss), A (date/place footer on the grid).',
    avoid: 'Nightclub effects, script fonts, uneven speaker crops.',
    expect: { background: 'light', titleClasses: ['sans', 'heavy'], maxColors: 3, calm: true },
  },
  {
    id: 'real_estate', label: 'Real estate (luxury and residential), architecture, hotels',
    matches: ['immobilier', 'villa', 'maison à vendre', 'appartement', 'terrain', 'location', 'hôtel', 'architecture', 'résidence'],
    references: [R.hara, R.vignelli],
    palette: 'Luxury: warm linen #F4F0E8, ink #141312, taupe #8B7E74, brushed brass #B6955E. Residential: off-white #F7F8FA, navy #13294B, copper #C87D32.',
    type: 'Editorial Prestige (Playfair Display or DM Serif Display + Inter), Contemporary Urban (Montserrat or Poppins alone), or Architectural Monumental (Cinzel 700 + Inter 400, short caps only).',
    photo: 'One strong full-frame architecture photo in golden or natural light; specs (rooms, area, price if given) in a clean cartouche.',
    composition: 'The architecture breathes (35%+ calm): one photo, one cartouche, type discreet. Never small text on a busy interior.',
    blueprints: 'J (full frame + cartouche), I (editorial arch), H (grid); residential: H, F, B.',
    avoid: 'Big dark docks on luxury, collages of stuck thumbnails, loud navy + gold combos.',
    expect: { titleClasses: ['serif', 'sans'], minWhitespace: 0.3, maxColors: 3, calm: true },
  },
  {
    id: 'finance_b2b', label: 'Finance, legal, consulting, B2B, insurance',
    matches: ['finance', 'banque', 'juridique', 'avocat', 'cabinet', 'conseil', 'b2b', 'assurance', 'comptable', 'consulting'],
    references: [R.mastercard, R.wollner],
    palette: 'Pearl grey #F4F6F8, petrol #0F3D4C or navy #0F233C, teal #0D9488 or muted amber #B87333.',
    type: 'Statutory serif or rigorous neo-grotesque (DM Serif Display or Inter) + clean sans.',
    photo: 'Confident editorial portrait, sober setting.',
    composition: 'Geometric, logical, functional (Wollner): one geometric mark, a strict grid, no ornament. Pure form (Bierut).',
    blueprints: 'H (Swiss grid), A (sober footer on the grid).',
    avoid: 'Fluo colours, script fonts, effects, stock handshake clichés.',
    expect: { background: 'light', titleClasses: ['serif', 'sans'], titleCase: 'mixed', maxColors: 3, calm: true },
  },
  {
    id: 'auto_trades', label: 'Auto, moto, garage, paint, mechanics, construction',
    matches: ['garage', 'auto', 'voiture', 'moto', 'mécanique', 'carrosserie', 'peinture', 'btp', 'construction', 'pièces'],
    references: [R.hatch, R.wollner],
    palette: 'Anthracite #16181D, titanium #E5E7EB + one strong accent (yellow #F5B700, red #D62828 or orange #EA580C).',
    type: 'Heavy industrial condensed (Anton, Russo One, Barlow Condensed) + technical sans.',
    photo: 'Clean metal reflections, the vehicle or the craftsman massive, strong contrast.',
    composition: 'A diagonal split (B) or bold bands; services as a technical list on a grid; geometric marks (Wollner) rather than clip-art tools.',
    blueprints: 'B (diagonal split), D, J.',
    avoid: 'Pastels, spa aesthetics, cartoon tools.',
    expect: { titleClasses: ['condensed', 'heavy', 'sans'], maxColors: 3 },
  },
  {
    id: 'coaching_freelance', label: 'Freelance, designer, coaching, personal brand, consultant',
    matches: ['coach', 'coaching', 'freelance', 'graphiste', 'consultant', 'personal branding', 'formateur', 'mentor'],
    references: [R.sato, R.keita],
    palette: 'White #FFFFFF + red or amber accent, or stone #EFECE6 + ink #0F233C + amber #C97A18.',
    type: 'Massive statutory sans (Montserrat 900, Archivo Black) + readable sans.',
    photo: 'Sharp confident portrait (Keïta: the gaze and the face are the point), blurred real work behind it.',
    composition: 'One anchor image: the person (Satō). Two-line two-tone title, proof of work, one clear contact.',
    blueprints: 'E (visual proof), A, H.',
    avoid: 'Generic icons without a face, motivational clichés, more than 3 colours.',
    expect: { titleClasses: ['heavy', 'sans', 'condensed'], maxColors: 3 },
  },
  {
    id: 'health_clinic', label: 'Clinic, dentist, pharmacy, therapy, nutrition',
    matches: ['clinique', 'dentiste', 'pharmacie', 'médecin', 'santé', 'hôpital', 'thérapie', 'nutrition', 'laboratoire'],
    references: [R.aicher, R.hara],
    palette: 'Ice white #F8FBFC, medical teal #0E7490 (or clinic green #15803D), soft coral touch; therapy: cream #F6F3EC + sage #6B8E78.',
    type: 'Ultra-readable humanist sans 700 vs 400 (Inter, Poppins); therapy: soft serif + sans.',
    photo: 'A real smiling practitioner, bright reassuring light.',
    composition: 'Clear, calm, legible: simple pictograms for services (Aicher), generous space (Hara), information that reassures.',
    blueprints: 'A (soft curve), H, I.',
    avoid: 'Anxious black backgrounds, blood-red, crowded text.',
    expect: { background: 'light', titleClasses: ['sans', 'serif'], titleCase: 'mixed', minWhitespace: 0.3, maxColors: 3, calm: true },
  },
  {
    id: 'retail_promo', label: 'Supermarket, shop, boutique, market, general store, sales',
    matches: ['supermarché', 'supermarche', 'boutique', 'magasin', 'market', 'mache', 'marché', 'épicerie', 'soldes', 'promo', 'shopping', 'achat', 'dépôt', 'quincaillerie'],
    references: [R.vignelli, R.rams],
    palette: 'White dominant (Beaumont for Sainsbury\'s), one brand colour from the logo, prices in one strong accent; or flat bright blocks for a lively local shop.',
    type: 'Big bold lettering for the offer (Archivo Black, Montserrat 900, Anton), clean sans for products and prices.',
    photo: 'Real products cut out with intact ratios, welded in one cluster or a tidy grid on one ground; or the owner/the shop front for a boutique.',
    composition: 'Offer first, products second, prices next to their product, store and phone in a clean base. Never products scattered in four corners.',
    blueprints: 'A (curve base), B (split), G (product cluster), typographic sale.',
    avoid: 'Starbursts everywhere, mismatched product backgrounds, exclamation marks, invented prices (use fill-in zones).',
    expect: { titleClasses: ['heavy', 'condensed', 'sans', 'display'], maxColors: 4 },
  },
];

for (const n of NICHES) n.styles = ART_STYLES[n.id] ?? [];

export const getNiche = (id: string | undefined) => (id ? NICHES.find((n) => n.id === id) : undefined);

/**
 * The niche with the declared art style applied: the style's expectations override the niche's. Unknown style ids
 * are ignored here (the MCP layer reports them).
 */
export function resolveNiche(nicheId: string | undefined, styleId?: string): Niche | undefined {
  const n = getNiche(nicheId);
  if (!n) return undefined;
  const st = styleId ? n.styles?.find((s) => s.id === styleId) : undefined;
  if (!st) return n;
  return { ...n, expect: { ...n.expect, ...st.expect }, activeStyle: st };
}

/** Global references that apply to every niche (bilingual text, logos, thumbnails). */
export const GLOBAL_REFERENCES = `## References from around the world for every niche
- Bilingual French / Haitian Creole / English (Huda Smitshuijzen AbiFarès, Lebanon; Kashiwa Satō, Japan): set the languages as one family in a civil conversation. Same typeface family, each language with its own clear level, never one language as a tiny afterthought. Source: https://eyeondesign.aiga.org/talking-type-and-culture-with-dr-huda-smitshuijzen-abifares/
- Logos (Sudarshan Dheer, India): a mark tells ONE story, like the HP drop spreading evenly from a circle. Source: https://www.afaqs.com/news/advertising/20842_sudarshan-dheer-the-identity-maker
- Thumbnails and entertainment posters (Ghanaian hand-painted film posters): bright palettes and exaggerated stakes pull the crowd, but keep one subject and one promise. Source: https://en.wikipedia.org/wiki/Ghanaian_film_poster
`;

/** Text card for one niche (get_design_guidelines). */
export function nicheCard(n: Niche): string {
  const refs = n.references.map((r) => `- ${r.name} (${r.origin}): ${r.lesson} Source: ${r.url}`).join('\n');
  const e = n.expect;
  const checks = [
    e.background && `background ${e.background}`,
    e.titleClasses && `title font: ${e.titleClasses.join(' or ')}`,
    e.minWhitespace !== undefined && `empty space ≥ ${Math.round(e.minWhitespace * 100)}%`,
    e.maxColors && `≤ ${e.maxColors} strong colours`,
    e.calm && 'no glow, 3D or neon on text',
    e.forbidWarmBeige && 'no warm beige/cream background',
    e.titleCase && `title in ${e.titleCase === 'caps' ? 'capitals' : 'mixed case'}`,
    e.photo && `photo ${e.photo.replace('_', ' ')}`,
    e.minImageShare !== undefined && `main image ≥ ${Math.round(e.minImageShare * 100)}%`,
  ].filter(Boolean).join('; ');
  const styles = n.styles?.length
    ? `\n## Art styles of this niche: pick ONE, declare it (render_preview and batch_mutate_layers style="…"), carry it to the end\n${n.styles.map((st) => styleCard(st, n.id)).join('\n')}\n${STYLE_FINISHING}\n`
    : '';
  return `## Niche: ${n.label} (niche="${n.id}")
References
${refs}
- Palette: ${n.palette}
- Type: ${n.type}
- Photo: ${n.photo}
- Composition: ${n.composition}
- Blueprints: ${n.blueprints}
- Avoid: ${n.avoid}
- render_preview(niche="${n.id}") checks: ${checks}.
${styles}`;
}
