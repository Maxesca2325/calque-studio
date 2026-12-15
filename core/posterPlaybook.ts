/**
 * Research-backed poster / affiche context served by the MCP server.
 *
 * Distilled 2026-12-15 from worldwide poster traditions and distance,
 * contrast, QR and print guidance. Patterns, blueprints and linter rules
 * only: no copied design, image or protected text. A poster is read standing,
 * walking, at distance, in 2-3 seconds, then re-read close to decide.
 */
import { regionalContextFor, type RegionalContextOptions } from './regionalCodes';

export const POSTER_TYPES = [
  'cinema', 'concert', 'festival', 'theatre_danse', 'exposition',
  'politique_social', 'sport', 'rue_wheatpaste', 'info_publique', 'typographique',
] as const;
export const POSTER_TRADITIONS = [
  'suisse', 'bauhaus', 'neerlandais', 'francais_monumental', 'polonais_metaphore',
  'japonais_signe', 'japonais_pop', 'cubain_serigraphie', 'vernaculaire_peint',
  'coreen_hangul', 'systeme_olympique', 'montage_bollywood_thai',
] as const;

export type PosterType = (typeof POSTER_TYPES)[number];
export type PosterTradition = (typeof POSTER_TRADITIONS)[number];

export interface PosterContextOptions extends RegionalContextOptions {
  poster_type?: PosterType;
  tradition?: PosterTradition;
  viewing_distance_m?: number;
  scan_distance_m?: number;
  density?: string;
  market_level?: string;
  channel?: string;
  objective?: string;
}

const TYPE_PLAYBOOKS: Record<PosterType, string> = {
  cinema: `### Poster type: cinema (one-sheet / grande affiche)
Anatomy: cast names above the title in condensed tracked caps in contractual order (never reorder to balance), key art dominant at 55-70 percent of height, title treatment as a logo readable in thumbnail, one tagline line, release date line, billing block at the bottom, classification and logos last.
- Billing block: ultra-condensed centred caps, 76-90 percent of width, at most 10 percent of height, conventional order distributor, presentation, cast, crew, director. It is locked text supplied by the distributor: place it, never rewrite it, never change contractual relative sizes, never invent credits.
- Genre is a colour and type code: action condensed caps and diagonals, horror fine or broken type in black void with one object, romance/drama serif and soft light, comedy rounded or hand lettering, sci-fi geometric with wide tracking, thriller huge cropped face and gaze, family animation characters in an arc with a bouncing but readable title.
- Variants are recompositions: teaser (art, title, date only), character posters on one grid, landscape quad, streaming 2:3 and 16:9 with title in a side third, social 4:5 and 9:16 without billing block.
- Avoid floating heads without hierarchy (except an assumed Bollywood/Ghana montage where scale equals billing), title over mouth or eyes, tagline that explains the whole film.`,
  concert: `### Poster type: concert
Five mandatory facts: who plays (headliner largest, that is billing not ego), when (weekday plus date plus month, people plan by weekday), where (venue and city), doors time, how to enter (ticketing, price, age limit when relevant).
- Hierarchy: L1 name, visual or festival name at 35-55 percent of height; L2 date and venue block at 12-20 percent on a calm flat area, this is the level beginners under-size; L3 times, price, support acts at 8-12 percent; partners at most 8 percent at the bottom.
- Festival line-up is a grid of names in decreasing size equal to billing hierarchy; never 40 names at one size. Choose line-up poster or atmosphere poster, do not mix both jobs.
- Decline by recomposition: print A3/A2, feed 4:5 1080x1350, story 9:16, square 1:1 loses height so recompose, never scale-crop.`,
  festival: `### Poster type: festival
Same mandatory facts as concert, plus the series system: fixed layer (festival name, families, base palette, grid, date/venue position, partner treatment, main ratio) never changes across editions; variable layer (key art, accent colour, glyph derived from the title, guests, date) changes each edition.
- Recognisable as a family at 10 m, distinguishable as an edition at 2 m. Line-up names decrease by billing; date and city stay L2 even when the art is loud.
- Decline from the start on one grid: poster, programme, ticket, badge, signage, social, foyer screen. Lock the fixed layer in the brand kit and expose only variable fields.`,
  theatre_danse: `### Poster type: theatre_danse (theatre, dance, circus, season)
Image and title in L1; dates, venue, company and genre in L2 (add the genre when the title is enigmatic: theatre, dance, circus, tale); ticketing, age, duration, credits and partners in L3.
- Two families maximum: expressive title family plus a very legible information family. A season identity must stay recognisable across ten shows: same grid, colour or artwork variable.
- Dates without calculation: weekday, start and end day and month in words, not bare numbers the reader must decode.`,
  exposition: `### Poster type: exposition (exhibition, museum)
Two schools: the work reproduced full frame with the title in a calm band, or typographic without the work (the title is the image, which avoids shrinking the work to a thumbnail).
- Mandatory: exhibition title, artist names, start and end dates, museum and city; artwork credit in L3 when required.
- Series: same grid, colour or work variable. Never crop a work without agreement and credit; reserve a title zone that does not cover the subject.`,
  politique_social: `### Poster type: politique_social (political, social, cause)
L1 slogan of 3-7 words or one symbol; L2 who calls plus date and place when it is a march or event; L3 contact or QR.
- Maximum contrast, two colours, readable photographed from far and in black-and-white photocopy. Placard version: same design, handle space at the bottom, text even larger.
- Stak supplies patterns (short slogan, single symbol, contrast), never prefabricated propaganda or hate iconography. One idea, one symbol: hand, crowd, single figure, map or giant number.`,
  sport: `### Poster type: sport
Action photo posterised or pictogram system, event or team name, date, venue or stadium, ticketing. Closed palette, 45/90 degree grid, one neutral grotesque, pictograms per discipline, one poster per discipline plus the official poster.
- Match poster is versus: two colours, two names, date in the centre; symmetry is assumed here, unlike the Swiss default. Score, time and venue are L2, never small print.`,
  rue_wheatpaste: `### Poster type: rue_wheatpaste (street, authorised wild posting)
Designed for repetition: one weak poster times fifty on a wall equals impact. Overlaps are possible, so no critical information at the edge: inner safe zone at least 8 percent on every side.
- Contrast must survive rain and sun for a 2-6 week outdoor life; thin paper that follows the wall. Legal warning is part of the context: wall or operator authorisation, local posting rules (in France the environment code and municipal rules, street furniture reserved to operators). Never encourage illegal posting.`,
  info_publique: `### Poster type: info_publique (public information, health, safety, transport)
Tested pictogram plus action verb plus where and when, never the reverse. Plain language, multilingual when the public needs it with equal hierarchy or local language first, no poetic metaphor.
- Reinforced contrast (aim 7:1), generous L2, QR plus a non-QR alternative (short number or address) because not everyone has a smartphone or data. Pictograms follow the Tokyo 1964 / Munich 1972 / DOT discipline: grid, solid silhouette, tested without text.`,
  typographique: `### Poster type: typographique (type as image)
The word is the image: repetition, stacking, rotation, variable deformation, giant cropped letter, letter grid. Conditions: the word stays decipherable in L1 (or it is a teaser for an already known name), L2 date and venue in calm contrast, often a small Swiss block in a corner, one dominant manipulation only.
- Contemporary festival version: variable type mimics dance or movement while the information baseline stays strictly aligned.`,
};

const TRADITION_RULES: Record<PosterTradition, string> = {
  suisse: 'Tradition suisse (default base): modular grid decided before any element (4/6/8/12 columns, gutter equals small-text line height), margins 4-6 percent of the short side, one grotesque, flush-left ragged-right, no centring, no justification, asymmetry balanced by active empty space, objective photo, one accent. At most 2 families and 2-3 sizes. One deliberate grid break maximum (vertical name, word overflowing its cell); a second break reads as an alignment error. Hierarchy by size, weight and space, never decoration.',
  bauhaus: 'Tradition bauhaus: asymmetry, one dominant diagonal axis, geometric sans, elementary shapes with a role, primary colours, photo integrated at equal rank with type, the enlarged or stacked word becomes the image. Risk: a decorative diagonal that breaks L2. Rule: L2 date and venue stay horizontal and calm.',
  neerlandais: 'Tradition neerlandais: visible grid as identity, letters built or filled in cells, rationed spot colours, title often without reproducing the work. An institution or festival is recognised by its system over years, not by one visual. Keep the fixed layer locked across the series.',
  francais_monumental: 'Tradition francais_monumental: word before image, monumental lapidary caps, silhouette or flat area at least 60 percent of the surface or word at least 40 percent, venue or event name in monumental caps, no fine detail needed to understand. Built for facades, repetition in the city and reading while walking (120x160, Morris column). One visual idea readable from across the street.',
  polonais_metaphore: 'Tradition polonais_metaphore: condense the work into one metaphor, never illustrate a scene; no star face, no studio logo, no press quote; one image, one painted title, minimal text placed where the image allows. Techniques: fusion hybrid, substitution, word-picture. If the poster needs more than one sentence to describe the idea, it is overloaded, except an assumed montage tradition.',
  japonais_signe: 'Tradition japonais_signe: one dominant sign and charged empty space, geometric cells, vertical kanji/kana with horizontal Latin as two reading axes, 2-3 colours. The character is the image. Never generate pseudo-kanji, hangul, devanagari, Thai or Arabic: real text supplied or verified by a reader, or no text in that script. Respect line-break rules of the script.',
  japonais_pop: 'Tradition japonais_pop: saturated collage and multiple type layers are allowed only as a system with a single L1; otherwise it is noise. Excess must still pass the thumbnail test.',
  cubain_serigraphie: 'Tradition cubain_serigraphie: 2-4 flat inks, cream uncoated paper as one of the colours, central silhouette emblem instead of a portrait, hand lettering curved around the drawing, diagonals, overprint creating a third tint. Ink economy is clarity; no gradient needed, full shapes edge to edge.',
  vernaculaire_peint: 'Tradition vernaculaire_peint (Ghana, West African sign painting, hand-painted street codes): giant head or subject over a smaller action scene, title detached from a busy ground by double outline and frank shadow, saturated enamel on dark ground, full frame without polite margins. Crucial for Haiti and similar markets: strong sun, poor print and a busy street need outline, shadow, dark flat behind the title and saturation that survives sunlight, not pale minimalism and no fine grey. Hierarchical exaggeration (size equals importance, not perspective) is a readable code, not a mistake. Respect local sign and poster codes as they are; never paste invented folklore.',
  coreen_hangul: 'Tradition coreen_hangul: Hangul as the main material, syllable blocks reshaped or enlarged, Hangul and Latin as one multi-script system, often centred, one colour, repetition, letter-objects; one brush word can be the logotype. Anti-pattern: pasting hanbok, dancheong or taegeuk as Korean decoration instead of working the letter structure.',
  systeme_olympique: 'Tradition systeme_olympique: complete system where poster, signage, ticket and uniform speak the same language; pictogram plus posterised photo, 45/90 degree grid, closed palette, one sober grotesque. Use for sport, transport and public information systems.',
  montage_bollywood_thai: 'Tradition montage_bollywood_thai: multi-scene montage hierarchised by scale (genre, stars and emotion in one glance), title as a drawn logo, saturated colour, selling scenes fused into one montage. Equal scales turn it into noise; scale must equal rank.',
};

function distanceSection(options: PosterContextOptions): string {
  const d = options.viewing_distance_m;
  const scan = options.scan_distance_m;
  const lines = [
    '### Distance decides size, size decides word count',
    'Cap height (the height of the H, about 0.70-0.72 of the type size) is the measure, not screen points. Comfortable cap height in cm is about 0.83 times viewing distance in metres; the printer rule is about 1 cm of cap height per 1.2 m. Working table: 1 m counter, cap 1.5-2 cm, about 60-85 pt, short phrase allowed; 3 m window or corridor, cap 3-4 cm, about 120-165 pt, 5-8 words; 6 m hall, cap 5-7 cm, about 200-290 pt, at most 7 words, ideally 2-4; 10 m and beyond street, cap 9 cm and more, about 370 pt and more, 3-6 words, often one name.',
    'Capacity follows: at 4 m an A3 holds about 8 letters per line, A2 about 12, A1 about 17; at 8 m A1 about 8, A0 about 12. Never shrink type to fit text: shorten the text, enlarge the support, or accept a closer reading distance.',
    'Type scale: L1 display 100 percent, L2 support 25-40 percent of L1 (ratio 2.5-4x), L3 detail 10-16 percent of L1 (L2/L3 ratio 1.8-2.5x). A timid gap reads as an error. Display line height 0.9-1.0, detail 1.1-1.3; display tracking tight, spaced caps only for short words; long caps text reads slower.',
    'Format by place, not by screen: A4/Letter counter and door 0.3-1 m; A3/tabloid shop window 0.5-2 m; 40x60 small French cinema and merchants 1-3 m; A2 hall 1-3 m; 18x24 inch US event window; 60x80 partner display 2-4 m; A1 panel and entrance 2-5 m; A0 wall 3-8 m; US one-sheet 27x40 inch; French grande affiche 120x160; bus shelter about 120x176 with a smaller visible area inside the frame; 4x3 m roadside 5-50 m with 5-7 words maximum. Ratios differ (A series 1:1.414, 40x60 1:1.5, 120x160 1:1.33, one-sheet 1:1.48): every decline is a recomposition with protected zones, never a scale.',
  ];
  if (d && d > 0) {
    const cap = (0.83 * d).toFixed(1);
    const pt = Math.round((0.83 * d / 0.71) * 28.35);
    lines.push(`Selected viewing distance ${d} m: L1 cap height at least about ${cap} cm at final size (roughly ${pt} pt), L2 at least about ${(0.3 * d).toFixed(1)} cm cap. Budget L1 words for that distance and run the thumbnail test before export.`);
  }
  lines.push('QR size follows scan distance: QR width at least scan distance divided by 10 (1 m to 10 cm, 2 m window or shelter to 20 cm, 5 m to 50 cm; at 10 m a QR is useless, use a short searchable name or URL). Practical floor 2 cm in hand, module at least 0.4 mm and 0.5 mm safer, four-module quiet zone counted in the reserved space, short URL for fewer modules, error correction M default and H with a centre logo. Always an action label beside the QR plus a text alternative; test-scan at real distance in real light; vector only, never an enlarged blurry raster.');
  if (scan && scan > 0) {
    lines.push(`Selected scan distance ${scan} m: QR symbol at least about ${Math.round(scan * 10)} cm wide plus quiet zone, with label and text alternative.`);
  }
  return lines.join('\n');
}

const UNIVERSAL = `## Poster Playbook: three readings, one winner
A poster is not a beautiful visual enlarged. It is read standing, walking, at distance, often in 2-3 seconds, then re-read close to decide. Ask first for display place, viewing distance and real format; style and tradition come after, mandatory fields are checked before export.
- L1 hook, 5-15 m or phone thumbnail, 1-3 seconds: ONE element only, title or image or name. Two L1 means no L1. Word budget shrinks as distance grows.
- L2 decision, 2-4 m, 3-8 seconds: who or what, date with weekday plus day plus month, venue plus city. Readable without fully stopping. This date/venue block is one inseparable calm block, never scattered in corners, never smaller than partner logos.
- L3 detail, 0.5-1.5 m stopped: time, price, ticketing, QR, credits, partners, legal mentions. Grouped, calm, findable, ignorable from far.
- Universal test: shrink to stamp size or a 200 px thumbnail, or step back until blur. If L1 plus L2 do not survive, the poster fails even if it is beautiful at 50 cm.
- Dominance is a choice: image 70 / type 30 for star, place, product, emotion; type 70 / image 30 for a strong title, season, exhibition, concept; type 100 for teaser, typographic festival, politics (needs a known name or an intriguing word); symbol 60 / type 40 for cause, sport, public information; dense montage only in an assumed montage tradition with scale equal to rank.
- Text on image: calm zone planned at crop time, or flat area, bottom gradient scrim, or frank outline/shadow in the vernacular tradition. Never fine text on a busy zone. Check contrast on the lightest and darkest area under the text: normal text at least 4.5:1, large text and pictograms at least 3:1, aim 7:1 for public information and health; 4.49 fails, do not round. Never code information by colour alone; avoid yellow on white, light grey on white, red on green.
- Outdoor reality: sun fades magenta and yellow first, long outdoor life needs adapted inks and stronger starting saturation, total ink about 280 percent maximum on French operator specs; backlit shelters need even light transmission and the frame eats the edges; rain and pasting need adapted paper and no QR low near splashed ground; optical centre about 150-160 cm for close reading, L1 must also work seen from below or at an angle.
- Print safe zones: bleed 3 mm standard, 5 mm large format and operators; text safe 5 mm inside, 8-10 mm large format, more inside a shelter frame following the operator template which is the only authoritative document. CMYK for print, RGB for screen, brand colours checked in CMYK. Resolution at final size: 300 ppi up to A3/A2 close reading, 100-150 ppi large format seen from far, operator PDFs often CMYK 300 dpi at 1/5 or 1/10 scale. Glossy coated is vivid but reflects in windows; matte reads better; blue-back paper for pasting over old posters; dedicated backlit paper for shelters. Silkscreen and riso: flat inks, trapping between colours, no fine reversed text in a dense flat.
- Series system: fixed layer (name, families, base palette, grid, L2 date/venue position, partner treatment, main ratio) locked, variable layer (key art, accent, glyph, photo, date, guests) changes. Recognisable as a family at 10 m, distinguishable as an edition at 2 m. Decline poster, programme, ticket, badge, signage, social and screen on the same grid from the start.
- Anti-patterns: everything one size; two competing L1; date/venue small because it looked fine on screen; more than 2 families or two near-identical families; fine text on busy image; caps everywhere and 15 facts in L2; partner logos bigger than the date; QR too small, no quiet zone, no label, at the trim edge; soft systematic centring outside assumed centred traditions; generic AI decoration (decorative bars and filets, bullet separators, stacked badges, gradients everywhere) against Stak anti-tic rules; pseudo-script and invented billing or legal mentions; image promising something other than the event; decline by simple scale cutting title, face or date; missing weekday, city, or year when the poster can circulate next year.
- Never invent title credits, dates, venues, prices, ticketing, partners or legal mentions. Missing facts are fill-in zones or questions, not decoration.`;

const LINTER = `### Poster linter guidance (apply before export)
Blocking: more than one L1-sized element; L1 cap height under about 0.5 times target distance in metres expressed in cm, or L2 under about 0.3 times; event without complete date (weekday, day, month) or venue plus city; contrast under 4.5:1 small text or 3:1 large text and pictograms; QR under scan distance divided by 10, module under 0.4 mm or quiet zone under four modules; text, logo or QR in bleed, operator frame or wheatpaste edge zone; non-Latin script not supplied or verified; cinema billing block altered without a locked source.
Warnings: L1 over 7 words at 6 m or more, total over about 25 words at 3 m outside L3; type ratio L1/L2 under 2.5 or L2/L3 under 1.8, more than 3 levels or 2 families; more than one undeclared grid break; partner logo surface larger than the date/venue block; text on high-variance image zone without scrim, flat or outline; 200 px thumbnail or blur test fails; fixed series element moved or recoloured; information coded by colour alone or red/green adjacency in L1/L2; date without year for an event over 3 months away or an archivable poster.`;

/**
 * Poster context for get_design_guidelines(kind="poster" | "affiche").
 * With no filters it returns the universal playbook plus indexes; with
 * filters it returns the selected type/tradition/distance sections.
 */
export function posterContextFor(options: PosterContextOptions = {}): string {
  const parts = [UNIVERSAL, distanceSection(options)];
  if (options.poster_type) parts.push(TYPE_PLAYBOOKS[options.poster_type]);
  else parts.push(`## Poster type index\nPass poster_type for the full blueprint of one job: ${POSTER_TYPES.join(', ')}. Each blueprint fixes reading order, mandatory fields and what is forbidden in L1/L2.`);
  if (options.tradition) parts.push(`### Selected tradition\n${TRADITION_RULES[options.tradition]}\nTraditions are systems to apply, never designs to copy: grid, dominance, type role, colour economy and series logic transfer; artwork, lettering and compositions do not.`);
  else parts.push(`## Tradition index\nPass tradition for one system: ${POSTER_TRADITIONS.join(', ')}. Swiss is the default base; vernacular painted codes often beat pale minimalism in strong-sun street markets; script traditions make the local writing the structure, never an ornament.`);
  const selected = [
    options.objective && `objective=${options.objective}`,
    options.channel && `channel=${options.channel}`,
    options.density && `density=${options.density}`,
    options.market_level && `market_level=${options.market_level}`,
  ].filter(Boolean);
  if (selected.length) parts.push(`### Selected poster filters\n${selected.join(', ')}. Density and market level modulate L3 and price treatment only; they never create a second L1 and never shrink L2 date/venue below distance legibility.`);
  parts.push(regionalContextFor(options), LINTER);
  return parts.join('\n\n');
}
