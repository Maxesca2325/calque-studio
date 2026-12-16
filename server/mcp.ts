import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { createCanvas } from '@napi-rs/canvas';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Operation, OpError } from '../core/ops';
import { Background, BLEND_MODES, ICON_NAME, Shadow, subjectEdgesFromFrac } from '../core/schema';
import { CANVAS_PRESETS, TEXT_STYLE_PRESETS, PALETTES, getCanvasPreset, genericPreset } from '../core/presets';
import { flattenLayers } from '../core/render';
import { intersection, layerBounds } from '../core/geometry';
import { DESIGN_GUIDELINES, DESIGN_RULES_SUMMARY, FORMAT_GUIDELINES, guidelinesFor } from '../core/guidelines';
import { KIND_PLAYBOOKS } from '../core/playbook';
import { FLYER_CHANNELS, FLYER_DENSITIES, FLYER_DIRECTIONS, FLYER_MARKET_LEVELS, FLYER_OBJECTIVES, type FlyerChannel, type FlyerDensity, type FlyerDirection, type FlyerMarketLevel, type FlyerObjective } from '../core/flyerPlaybook';
import { POSTER_TRADITIONS, POSTER_TYPES, type PosterTradition, type PosterType } from '../core/posterPlaybook';
import { CAROUSEL_INTENTS, type CarouselIntent } from '../core/carouselPlaybook';
import { CONTEXT_LAYERS, PRICE_TREATMENTS, PROOF_TYPES, type ContextLayer, type PriceTreatment, type ProofType } from '../core/regionalCodes';
import { NICHES, getNiche } from '../core/niches';
import type { Issue } from '../core/lint';
import { SKILL_RULES, SKILL_TITLES, skillRulesPart } from '../core/skillRules';
import { buildDesignPrompt, STAK_MANDATORY_WORKFLOW } from '../core/designPrompt';
const NicheId = z.enum(NICHES.map((n) => n.id) as [string, ...string[]]);
const StyleId = z.string().max(40).describe(`Art style of the niche, carried to the end (get_design_guidelines niche → "Art styles"). Ids per niche: ${NICHES.map((n) => `${n.id}: ${(n.styles ?? []).map((s) => s.id).join(', ')}`).join('; ')}.`);

/** Art direction issues: no niche declared, no style chosen, or a style that is not one of the niche's. */
function artIssues(doc: { art?: { niche?: string; style?: string } }, niche?: string, style?: string): Issue[] {
  const n = getNiche(niche ?? doc.art?.niche);
  const st = style ?? (niche && niche !== doc.art?.niche ? undefined : doc.art?.style);
  if (!n) return [{ severity: 'warning', code: 'niche_missing',
    message: `Aucune niche déclarée : un designer pro choisit d'abord la sous-niche exacte et un style artistique, puis les tient jusqu'au bout. Appelle get_design_guidelines(niche) puis passe niche et style à batch_mutate_layers (ils sont mémorisés sur le projet). Niches : ${NICHES.map((x) => x.id).join(', ')}.` }];
  const ids = (n.styles ?? []).map((x) => x.id);
  if (!st && ids.length) return [{ severity: 'hint', code: 'style_missing',
    message: `Niche ${n.id} sans style artistique : choisis-en un (${ids.join(', ')}) et passe style à batch_mutate_layers. Chaque style a sa palette, sa typo, son traitement photo et sa mise en page.` }];
  if (st && !ids.includes(st)) return [{ severity: 'warning', code: 'style_unknown',
    message: `Style « ${st} » inconnu pour la niche ${n.id}. Styles possibles : ${ids.join(', ')}.` }];
  return [];
}
import { layoutText, type Ctx } from '../core/text';
import { TextLayer } from '../core/schema';
import { PATH_CHARS } from '../core/path';
import { ConflictError, NotFoundError } from './store';
import type { Runtime } from './runtime';
import { renderToBuffer, lint, layerMetrics, analyze, drawGuides, imageSize } from './renderer';
import { renderPdf, photoDpi } from './pdf';
import { FONT_CATALOGUE } from './fonts';
import { StakError, StakFile, toStak } from '../core/stak';
import { clearImageMask, invertImageMask, MaskError, maskImageFromLayer, maskImageFromPath } from './mask';
import { createFromTemplate, duplicateProject, importStak, listTemplates } from './stak';
import { publicUrl as checkPublicUrl } from './assets';
import { analyzeImage, extractPalette } from './imageanalysis';
import { searchStockPhotos, STOCK_PROVIDERS, StockError } from './stock';
import { IconError, iconSvg, searchIcons } from './icons';
import { applyKit, brandCheck, registerBrandTools } from './mcpBrand';
import { registerFormatTools } from './mcpFormats';
import { brandBrief } from '../core/brand';
import { BrandError } from './brands';
import { registerWorkTools, WORK_TOOLS_REFERENCE } from './workTools';


const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 1) }] });
const fail = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

async function guard<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof OpError || e instanceof ConflictError || e instanceof NotFoundError || e instanceof StakError || e instanceof StockError || e instanceof IconError || e instanceof MaskError || e instanceof BrandError) return fail(e.message);
    if (e instanceof z.ZodError) return fail(e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    return fail(`Error: ${(e as Error).message}`);
  }
}

const summarizeIssues = (issues: { severity: string }[]) => ({
  errors: issues.filter((i) => i.severity === 'error').length,
  warnings: issues.filter((i) => i.severity === 'warning').length,
});

const LAYER_REFERENCE = `Layer fields (pixels, origin top-left):
common: id, name, x, y, width, height, rotation(deg), opacity(0-1), visible, locked, blendMode(normal|multiply|screen|overlay|soft-light|hard-light|darken|lighten|color-dodge|color-burn|difference|exclusion|hue|saturation|color|luminosity — screen lightens (light leaks, glows on dark), multiply darkens (textures, shadows), overlay/soft-light add contrast)
common blur: blur (px, Gaussian blur of the whole layer — soft glows, out-of-focus elements), backdropBlur (px, frosted glass: blurs whatever is behind the layer within its shape — put a semi-transparent fill on top for a readable bar/card)
text: text ("\\n" = new line), fontFamily (list_fonts), fontWeight, fontSize, lineHeight(1.1), letterSpacing(em), align(left|center|right; default left when you add a text without it), verticalAlign(top|middle|bottom), textTransform(none|uppercase|lowercase), fit(shrink|none), minFontSize, fill(Paint), gradientFill({type:linear|radial,angle,stops}|null — gradient inside the letters, overrides fill, keeps outlines/shadow/3D), strokes([{color,width}] inner→outer), shadow({color,blur,x,y}|null), glow({color,blur,strength 1-5}|null), extrude({depth,angle,color}|null), curve(-100..100), background({color,paddingX,paddingY,radius}|null), fillIn(bool — fill-in zone the client writes later: price, date, phone you must not invent; keep a visible marker like "[Prix]" and set fillIn:true, render_preview then lists it as fill_in_zone instead of slop_placeholder), spans([{text, color?, fontWeight?, fontSize?, fontFamily?, italic?, underline?}] — rich text: mix colours/weights/sizes in ONE text layer instead of stacking layers; concatenated spans replace "text" for rendering (keep "text" as the plain fallback); per-span fields fall back to the layer's; no effect with curve or extrude)
text studio effects (all optional, null by default, 100% clipped inside the glyphs, kept with strokes/shadow/glow/extrude/curve): extrude now also takes gradient({startColor,endColor}) + shading(0..1) for a shaded 3D depth (front→back); textureFill({src,scale 0.1..5,offsetX,offsetY,opacity,blendMode}|null — image texture tiled inside the letters, over fill/gradientFill: brushed metal, marble, foil, carbon); bevel({depth 1..30,angle 0..360=light dir (135=top-left),highlightColor,shadowColor,softness 0..20,style inner|emboss}|null — chrome/metal/bombed-leather relief); innerStroke({color,width 0.5..20,inset 0..40,dash[] e.g.[8,5],opacity}|null — a contour inset inside the letters; dash = stitched/leather seams)
shape: shape(rect|ellipse|triangle|star|line|path), fill(Paint|null), stroke({color,width,lineCap?:butt|round|square,lineJoin?:miter|round|bevel}|null — round caps/joins for open paths: waves, monograms, app-icon glyphs; use fill:null for an open path), radius, shadow; for shape "path": d (required SVG path data, commands MLHVCSQTAZ + numbers, best drawn on a 0 0 100 100 grid, e.g. heart "M50 88 C20 66 6 48 6 32 C6 18 17 8 30 8 C39 8 46 13 50 21 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 48 80 66 50 88 Z") and fillRule(nonzero|evenodd — evenodd turns inner sub-paths into holes). The path is stretched so its real bounds fill x/y/width/height (keep width:height = the path's ratio to avoid distortion); stroke width is not stretched
image: src (from import_image), fit(cover|contain|fill), radius, flipX, stroke, shadow, filters({brightness,contrast,saturation 0-3, blur px, grayscale 0-1, sepia 0-1, hueRotate 0-360}), mask(none|circle|rounded|diamond|hexagon|star — follows the layer box, use a square box for a perfect circle), crop({x,y,width,height} fractions 0-1 of the source image|null), gradientFade({direction:bottom|top|left|right, start 0-100 (% where the fade begins, from the opposite edge), intensity 0-100 (% transparent at the edge)}|null — melts a portrait/product into the background, e.g. {direction:"bottom",start:65,intensity:100}), originalSrc (set by remove_background; null otherwise)
icon: iconName (Iconify id from search_icons, e.g. "mdi:whatsapp"), color (#rrggbb), shadow — vector, sharp at any size, drawn centered ("contain") in its box; add with add_icon or {op:"add", layer:{type:"icon",…}}
group: created by op "group" (not "add"); clip (bool) — see Clipping above; children = text/shape/image layers with x/y relative to the group's top-left. Moving, rotating, hiding, locking or resizing the group applies to all children (resize scales them). Edit a child by ungrouping, or by updating the group's "children" array.
group auto-layout: layout(none|row|column — row=left→right, column=top→bottom), gap(px between children), padding(px inside the group box), align(start|center|end|stretch — cross axis; stretch makes children fill the group's width in a column / height in a row), justify(start|center|end|space-between — main axis). With a layout the engine computes every child's x/y (and, with align:stretch, the cross size) from the group box; children's stored x/y are ignored. Use it for badges, phone pills, service lists, bottom docks, button rows — set the group box + layout once instead of positioning each child by hand.
Paint: {type:"solid",color} | {type:"linear",angle,stops:[{offset,color}]} | {type:"radial",stops}
Background image: {type:"image", src, dim(0-1 darken), blur(px), look?, adjust?} — blur it to drop a photo behind readable text.
Colors: "#rrggbb", "#rrggbbaa", "rgba(r,g,b,a)".
${WORK_TOOLS_REFERENCE}`;

const FINISHING = `# Designer finishing (what separates "made by AI" from "made by a designer")
- Every photo gets a look that fits the niche (list_photo_looks): warm_film for food and family, clean_clinical for health, sport_punch for match day, luxury_muted for premium. Stock photos never stay raw.
- Tie photo and graphics together: a little grain (adjust.grain 8-15, or a full-canvas rect with pattern noise in overlay), the same colour cast (adjust.temperature or overlay in multiply with the brand colour).
- Depth: cut-outs and cards take stacked shadows (contact + ambient), never one big soft blur.
- Human touch, sparingly: one hand-drawn element (underline_brush, scribble_circle, arrow_hand) on the key word or price, not three.
- Shapes with character: arch or blob photo masks (add_element as_mask_for), a burst for the price; not rounded rectangles everywhere.
- Workflow tools: create_carousel (seamless carousels), batch_create (catalogue from a list), create_mockup (show the client), export_video (reels and statuses), share_for_review then get_review (client approval), add_qr_code (only with data the user gave).
`;

export function buildMcpServer(rt: Runtime) {
  const { store, publicUrl, assets, files, brands, editorUrl: linkFor, newKey } = rt;
  const server = new McpServer(
    { name: 'calque-studio', version: '0.1.0' },
    { instructions: `${STAK_MANDATORY_WORKFLOW}\n${DESIGN_RULES_SUMMARY}\n${DESIGN_GUIDELINES}\n${FINISHING}` },
  );
  // Hosted: the link also opens the caller's private workspace in the browser (valid 24 h).
  const editorUrl = (id: string) => linkFor ? linkFor(id) : Promise.resolve(`${publicUrl}/#/p/${id}`);


  server.registerTool('build_design_prompt', {
    title: 'Build professional design prompt',
    description: 'MANDATORY FIRST STEP before creating or editing a design: build a professional art-direction prompt for any niche from the user information. If critical facts are missing, returns questions to ask and marks facts [À CONFIRMER] instead of inventing them. Only in explicit carte_blanche/test mode may it invent clearly fictional details. Then follow the returned mandatory Stak workflow: get_design_guidelines, get_skill_rules, niche/style/templates, Stak tools, render_preview corrections to 0 errors, export only after 0 errors.',
    inputSchema: {
      mode: z.enum(['provided', 'carte_blanche', 'test']).optional().describe('provided = only user facts, ask if critical facts missing. carte_blanche/test = invent clearly fictional details.'),
      brief: z.string().max(4000).optional(),
      niche: z.string().max(120).optional(),
      kind: z.string().max(60).optional().describe('flyer, poster/affiche, carousel, ad, thumbnail, story, editorial, logo or other design kind.'),
      format: z.string().max(120).optional(),
      channel: z.string().max(80).optional(),
      objective: z.string().max(500).optional(),
      audience: z.string().max(500).optional(),
      offer: z.string().max(1000).optional(),
      message: z.string().max(1000).optional(),
      region: z.string().max(80).optional(),
      country: z.string().max(80).optional(),
      city: z.string().max(80).optional(),
      language: z.string().max(60).optional(),
      script: z.string().max(30).optional(),
      direction: z.enum(['ltr', 'rtl']).optional(),
      market_level: z.string().max(60).optional(),
      style: z.string().max(500).optional(),
      composition: z.string().max(1000).optional(),
      photo: z.string().max(1000).optional(),
      typography: z.string().max(500).optional(),
      colours: z.string().max(500).optional(),
      proof: z.string().max(1000).optional(),
      price: z.string().max(200).optional().describe('Only a user-supplied real price, or fictional in carte_blanche/test mode.'),
      cta: z.string().max(300).optional(),
      contact: z.string().max(300).optional().describe('Only user-supplied contact details, or fictional in carte_blanche/test mode.'),
      date: z.string().max(300).optional(),
      constraints: z.string().max(2000).optional(),
    },
  }, async (args) => {
    const result = buildDesignPrompt({
      mode: args.mode,
      brief: args.brief,
      niche: args.niche,
      kind: args.kind,
      format: args.format,
      channel: args.channel,
      objective: args.objective,
      audience: args.audience,
      offer: args.offer,
      message: args.message,
      region: args.region,
      country: args.country,
      city: args.city,
      language: args.language,
      script: args.script,
      direction: args.direction,
      marketLevel: args.market_level,
      style: args.style,
      composition: args.composition,
      photo: args.photo,
      typography: args.typography,
      colours: args.colours,
      proof: args.proof,
      price: args.price,
      cta: args.cta,
      contact: args.contact,
      date: args.date,
      constraints: args.constraints,
    });
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  });

  server.registerTool('get_design_guidelines', {
    title: 'Design guidelines',
    description: 'Rules for producing professional designs with this tool: workflow, typography, composition, the principles of the great designers (Müller-Brockmann, Vignelli, Rand, Bass, Rams, Tschichold, Albers…), what render_preview measures, and the rules of each format, the sub-niche matrix (palettes, font pairings), the composition blueprints and the playbook of each kind of job (flyer, poster/affiche, ad, thumbnail, story, carousel, editorial, logo). Worldwide context lives in Stak: pass kind="flyer" with objective, kind="poster" or kind="affiche" with poster_type/tradition/viewing_distance_m/scan_distance_m, or kind="carousel" with intent/slide_count, plus niche, channel, density, market_level and the shared regional filters region/country/city, language/script/direction, platform, payment, cultural_moment, layer, proof_type, price_treatment. A region is not a style. Pass format and/or kind to get only what your job needs. Read once per session, before the first design.',
    inputSchema: {
      format: z.enum(Object.keys(FORMAT_GUIDELINES) as [string, ...string[]]).optional().describe('Format preset id (list_formats). Omit for all formats.'),
      kind: z.enum([...Object.keys(KIND_PLAYBOOKS), 'poster', 'affiche'] as unknown as [string, ...string[]]).optional()
        .describe('Kind of job: flyer (flyers, promos), poster or affiche (posters, three reading levels, distance rules), ad (paid social), thumbnail, story (stories, Reels/TikTok covers, WhatsApp status), carousel, editorial (quotes, notes, checklists, typographic polish), logo. Default: from the format.'),
      niche: NicheId.optional().describe(`Exact sub-niche: its card gives the reference designers of that niche worldwide, palette, type, photo, composition and what render_preview checks. One of: ${NICHES.map((n) => `${n.id} (${n.label})`).join('; ')}.`),
      objective: z.enum(FLYER_OBJECTIVES as unknown as [FlyerObjective, ...FlyerObjective[]]).optional().describe('Flyer objective: promo, event, menu, recruitment, announcement, opening, product, service, training or real_estate.'),
      channel: z.enum(FLYER_CHANNELS as unknown as [FlyerChannel, ...FlyerChannel[]]).optional().describe('Channel: print, poster, whatsapp, instagram, facebook, tiktok or linkedin. Drives bleed, safe zones, type sizes and thumbnail tests.'),
      density: z.enum(FLYER_DENSITIES as unknown as [FlyerDensity, ...FlyerDensity[]]).optional().describe('Density: minimal, standard or dense. Density is a price signal set by market level and layer; dense only with a strict grid.'),
      market_level: z.enum(FLYER_MARKET_LEVELS as unknown as [FlyerMarketLevel, ...FlyerMarketLevel[]]).optional().describe('Market level: mass_promo, premium, luxury, youth_street or corporate. Drives price treatment, whitespace and urgency.'),
      region: z.string().max(80).optional().describe('Region for local/international codes, e.g. Haiti, Caribbean, West Africa, Latin America, Middle East, South Asia, Europe, Japan.'),
      country: z.string().max(80).optional().describe('Country when it changes language, payment, platform or trust proof.'),
      city: z.string().max(80).optional().describe('City or neighbourhood when local landmarks matter.'),
      language: z.string().max(40).optional().describe('Language code or name, e.g. ht, fr, en, es, pt, ar. Keep client wording exact, especially Haitian Creole.'),
      direction: z.enum(FLYER_DIRECTIONS as unknown as [FlyerDirection, ...FlyerDirection[]]).optional().describe('Text direction: ltr or rtl. RTL is a redesign, not a mirror.'),
      platform: z.string().max(60).optional().describe('Distribution platform, e.g. whatsapp, instagram, facebook, tiktok_shop, shopee, print, poster.'),
      payment: z.string().max(80).optional().describe('Confirmed payment/trust route only, e.g. MonCash, Pix, UPI, COD, card, cash. Never invent it.'),
      cultural_moment: z.string().max(80).optional().describe('Precise cultural moment when relevant, e.g. Ramadan, Diwali, Eid, patron feast, carnival. Never use religious symbols as decoration.'),
      script: z.string().max(20).optional().describe('Script code, e.g. Latn, Arab, Deva, Beng, Taml, Thai, Jpan, Kore, Hans, Hant. Non-Latin script needs a covering font and verified text; never pseudo-script.'),
      layer: z.enum(CONTEXT_LAYERS as unknown as [ContextLayer, ...ContextLayer[]]).optional().describe('Context layer: brand, commerce, event, institutional or editorial. Layer and market level decide density, not region.'),
      proof_type: z.enum(PROOF_TYPES as unknown as [ProofType, ...ProofType[]]).optional().describe('Expected proof: face_person, real_product_photo, before_after, testimonial, licence_number, till_number, qr_payment, celebrity, creator_ugc, spec_sheet or seasonal_word. Only real, supplied proof.'),
      price_treatment: z.enum(PRICE_TREATMENTS as unknown as [PriceTreatment, ...PriceTreatment[]]).optional().describe('Price treatment: hero, secondary, discreet, on_request, installment_first or crossed_reference.'),
      poster_type: z.enum(POSTER_TYPES as unknown as [PosterType, ...PosterType[]]).optional().describe('Poster blueprint: cinema, concert, festival, theatre_danse, exposition, politique_social, sport, rue_wheatpaste, info_publique or typographique.'),
      tradition: z.enum(POSTER_TRADITIONS as unknown as [PosterTradition, ...PosterTradition[]]).optional().describe('Poster tradition as a system, never a design to copy: suisse, bauhaus, neerlandais, francais_monumental, polonais_metaphore, japonais_signe, japonais_pop, cubain_serigraphie, vernaculaire_peint, coreen_hangul, systeme_olympique or montage_bollywood_thai.'),
      viewing_distance_m: z.number().positive().max(100).optional().describe('Poster L1 viewing distance in metres. Cap height about 0.83 cm per metre; word budget shrinks as distance grows.'),
      scan_distance_m: z.number().positive().max(100).optional().describe('Poster QR scan distance in metres. QR width at least scan distance divided by 10, plus quiet zone, label and text alternative.'),
      intent: z.enum(CAROUSEL_INTENTS as unknown as [CarouselIntent, ...CarouselIntent[]]).optional().describe('Carousel intent: educational, storytelling, before_after, real_estate, beauty, restaurant, saas_b2b, coaching, local_commerce, comparison or event.'),
      slide_count: z.number().int().min(2).max(35).optional().describe('Planned carousel slide count. Count follows ideas and proofs, not the platform limit.'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ format, kind, niche, objective, channel, density, market_level, region, country, city, language, direction, platform, payment, cultural_moment, script, layer, proof_type, price_treatment, poster_type, tradition, viewing_distance_m, scan_distance_m, intent, slide_count }) => ({
    content: [{ type: 'text', text: guidelinesFor(format, kind, niche, { objective, channel, density, market_level, region, country, city, language, direction, platform, payment, cultural_moment, script, layer, proof_type, price_treatment, poster_type, tradition, viewing_distance_m, scan_distance_m, intent, slide_count }) }],
  }));

  server.registerTool('get_skill_rules', {
    title: "Max's Stak skill rules (full text)",
    description: `Full text, word for word, of Max's 8 Stak design skills: every rule, the complete sub-niche matrix, the blueprints, the forbidden list and the binary audit checklists of each pass. No skill is needed outside this server. Always read "art_director" (the base, for every design), then the skill of your job. Long skills come in parts: call again with part=2, 3… while "parts" is larger. Skills: ${Object.entries(SKILL_TITLES).map(([id, t]) => `${id} (${t})`).join('; ')}.`,
    inputSchema: {
      skill: z.enum(Object.keys(SKILL_RULES) as [string, ...string[]]).describe('art_director (base), flyer, ad, thumbnail, story, carousel, editorial or logo'),
      part: z.number().int().min(1).optional().describe('Part number for long skills (default 1)'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ skill, part }) => json(skillRulesPart(skill as keyof typeof SKILL_RULES, part ?? 1)));

  server.registerTool('list_formats', {
    title: 'List formats',
    description: 'Canvas format presets with size, margin, platform UI zones that hide content (unsafe), and minimum readable font size.',
    annotations: { readOnlyHint: true },
  }, async () => json(CANVAS_PRESETS));

  server.registerTool('list_fonts', {
    title: 'List fonts',
    description: 'Fonts available in the editor and renderer, with categories and available weights. Only these render correctly.',
    inputSchema: { category: z.string().optional().describe('display, sans, serif, condensed (sport), streetwear, comic, script, handwriting, typewriter, horror, arabic') },
    annotations: { readOnlyHint: true },
  }, async ({ category }) => json(FONT_CATALOGUE
    .filter((f) => !category || f.category === category)
    .map((f) => ({ family: f.family, category: f.category, weights: f.weights.map((w) => w.weight) }))));

  server.registerTool('list_text_styles', {
    title: 'List text styles',
    description: 'Tested text style presets (font + fill + outlines + shadow/glow/3D). Apply with batch op {op:"apply_text_style"} or add {style}. Effect sizes scale with the layer fontSize.',
    annotations: { readOnlyHint: true },
  }, async () => json(TEXT_STYLE_PRESETS.map((p) => ({ id: p.id, label: p.label, use: p.use, font: p.style.fontFamily }))));

  server.registerTool('list_palettes', {
    title: 'List palettes',
    description: 'Tested color palettes (dominant → accent) with their mood.',
    annotations: { readOnlyHint: true },
  }, async () => json(PALETTES));

  server.registerTool('list_projects', {
    title: 'List projects',
    description: 'Projects in the editor, most recently edited first.',
    annotations: { readOnlyHint: true },
  }, async () => guard(async () => json(await Promise.all((await store.list()).map(async (p) => ({ ...p, editorUrl: await editorUrl(p.id) }))))));

  server.registerTool('create_project', {
    title: 'Create project',
    description: 'Creates an empty design. Use a format preset (list_formats) so margins and platform safe zones are checked. Returns the project id and the live editor URL to give to the user.',
    inputSchema: {
      name: z.string().max(120).optional(),
      format: z.string().optional().describe('Preset id, e.g. youtube_thumbnail, instagram_post, story, flyer_a5'),
      width: z.number().int().min(16).max(8000).optional().describe('Custom size (ignored if format given unless both set)'),
      height: z.number().int().min(16).max(8000).optional(),
      background: Background.optional().describe('Default solid white'),
      niche: NicheId.optional().describe('Exact sub-niche (get_design_guidelines niche): stored on the project, its checks apply to every render_preview and export.'),
      style: StyleId.optional(),
      brand: z.string().max(40).optional().describe('Brand kit id of the client (list_brand_kits): attached to the project, its fonts, colours and logo come back in "brand" and are checked on every preview'),
    },
  }, async ({ name, format, width, height, background, niche, style, brand }) => guard(async () => {
    const kit = brand ? await brands.get(brand) : null;
    const n = niche ?? (kit?.niche && NICHES.some((x) => x.id === kit.niche) ? kit.niche : undefined);
    const st = style ?? (n && n === kit?.niche ? kit?.style : undefined);
    let doc = await store.create({ name, preset: format, width, height, background }, 'agent');
    if (n || st || kit) doc = (await store.mutate(doc.id, [{ op: 'set_canvas', ...(n || st ? { art: { ...(n ? { niche: n } : {}), ...(st ? { style: st } : {}) } } : {}), ...(kit ? { brand: kit.id } : {}) }], 'agent')).doc;
    const preset = CANVAS_PRESETS.find((p) => p.id === doc.preset);
    return json({
      projectId: doc.id, editorUrl: await editorUrl(doc.id), version: doc.version, canvas: doc.canvas,
      margin: preset?.margin, unsafeZones: preset?.unsafe ?? [], tips: preset?.tips ?? [], art: doc.art ?? null,
      ...(kit ? { brand: { kit, brief: brandBrief(kit) } } : {}),
      next: doc.art?.niche
        ? 'Build the first draft in the declared art style in one batch_mutate_layers call, then render_preview.'
        : 'Pick the exact niche and one of its art styles (get_design_guidelines niche), build the first draft in one batch_mutate_layers call with niche and style, then render_preview.',
    });
  }));

  server.registerTool('duplicate_project', {
    title: 'Duplicate project',
    description: 'Copies a whole project (all layers and settings) into a new one. Returns the new project id and editor URL. Handy before trying a risky variation.',
    inputSchema: { project_id: z.string(), name: z.string().max(120).optional() },
  }, async ({ project_id, name }) => guard(async () => {
    const doc = await duplicateProject(project_id, store, 'agent');
    if (name) await store.mutate(doc.id, [{ op: 'set_canvas', name }], 'agent');
    return json({ projectId: doc.id, editorUrl: await editorUrl(doc.id) });
  }));

  server.registerTool('delete_project', {
    title: 'Delete project',
    description: 'Permanently deletes a project. This cannot be undone — only use it when the user clearly asked to delete that project.',
    inputSchema: { project_id: z.string() },
  }, async ({ project_id }) => guard(async () => {
    await store.doc(project_id);
    await store.remove(project_id);
    return json({ deleted: project_id });
  }));

  server.registerTool('get_project', {
    title: 'Get project',
    description: 'Full scene graph (canvas + ordered layers, index 0 = bottom) and current version. The user may have edited it by hand: re-read before editing after a pause.',
    inputSchema: { project_id: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ project_id }) => guard(async () => json(await store.doc(project_id))));

  server.registerTool('batch_mutate_layers', {
    title: 'Edit layers (batch)',
    description: `Applies operations atomically: all succeed or nothing changes. Changes appear live in the user's editor.
Custom vector shapes (badges, arrows, blobs, speech bubbles, logo marks): {type:"shape", shape:"path", d:"M…Z"} — see the shape fields below.
Ops: add {layer, index?, style?} · update {id, props} · remove {id} · move {id, to: front|back|forward|backward|index} · duplicate {id, newId?, dx, dy} · apply_text_style {id, style} · align {ids, to: safe_area|canvas, horizontal?, vertical?} · set_canvas {width?, height?, background?, name?} · group {ids (≥2 top-level layers), groupId?, clip?} · ungroup {id}.
Clipping: a group with clip:true uses its FIRST child (the bottom-most of the grouped layers; a rect/ellipse/triangle/star/path shape) as a mask: its fill is drawn, the other children are cut to its silhouette (stripes, textures, photos inside a crest or badge), then its stroke is drawn on top. fill:null + stroke:null = invisible mask. Toggle later with update {id: group, props: {clip}}.
Returns created ids and the design issues found (overflow, contrast, safe zones…). Fix errors, then render_preview to check visually.
${LAYER_REFERENCE}`,
    inputSchema: {
      project_id: z.string(),
      operations: z.array(Operation).min(1).max(100),
      base_version: z.number().int().optional().describe('If set, fails when the project changed since (user edits)'),
      niche: NicheId.optional().describe('Sub-niche of the design: stored on the project (later calls and export_design use it) and adds its checks to the returned issues.'),
      style: StyleId.optional(),
    },
  }, async ({ project_id, operations, base_version, niche, style }) => guard(async () => {
    const ops = niche || style ? [...operations, { op: 'set_canvas' as const, art: { ...(niche ? { niche } : {}), ...(style ? { style } : {}) } }] : operations;
    const res = await store.mutate(project_id, ops, 'agent', base_version);
    const { issues: found } = await analyze(res.doc);
    const issues = [...found, ...artIssues(res.doc), ...await brandCheck(rt, res.doc)];
    return json({
      version: res.doc.version, created: res.created, changed: res.changed, removed: res.removed,
      ...summarizeIssues(issues), issues,
    });
  }));

  server.registerTool('render_preview', {
    title: 'Render preview',
    description: 'Renders the design exactly as the editor and export do, and returns the image plus measured issues (overflow, WCAG contrast measured on real pixels, platform UI zones, margins, readability) and each layer\'s real box (text: font size actually used after shrink, wrapped lines, ink box). Look at the image before declaring a design finished. guides=true overlays margins (cyan), hidden UI zones (red) and layer ids (pink).',
    inputSchema: {
      project_id: z.string(),
      size: z.number().int().min(128).max(2048).default(1024).describe('Longest side in px'),
      guides: z.boolean().default(false),
      niche: NicheId.optional().describe('Sub-niche of the design (get_design_guidelines niche): adds its checks (title font and case, background, calm effects, colours, empty space, photo treatment). Default: the niche stored on the project.'),
      style: StyleId.optional(),
      slide: z.number().int().min(1).max(10).optional().describe('Carousel: show only this slide (1 = first). Issues still cover the whole carousel'),
      time: z.number().min(0).max(60).optional().describe('Animated design: the frame at this time in seconds (checks motion before export_video)'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ project_id, size, guides, niche, style, slide, time }) => guard(async () => {
    const doc = await store.doc(project_id);
    const slides = doc.slides ?? 1;
    const viewW = slide && slides > 1 ? doc.canvas.width / slides : doc.canvas.width;
    const scale = size / Math.max(viewW, doc.canvas.height);
    const shot = await renderToBuffer(doc, scale, 'png', 92, { ...(slide && slides > 1 ? { slide: slide - 1 } : {}), ...(time !== undefined ? { time } : {}) });
    const { buffer, canvas } = shot;
    // Issues are measured on the whole still design, whatever is shown.
    const result = slide && slides > 1 || time !== undefined ? (await renderToBuffer(doc, Math.min(1, 1024 / Math.max(doc.canvas.width, doc.canvas.height)), 'png')).result : shot.result;
    let png = buffer;
    if (guides) {
      const c = createCanvas(canvas.width, canvas.height);
      const ctx = c.getContext('2d');
      ctx.drawImage(canvas, 0, 0);
      if (slide && slides > 1) ctx.translate(-(slide - 1) * viewW * scale, 0);
      drawGuides(ctx, doc, scale);
      png = await c.encode('png');
    }
    const issues = [...lint(doc, result, niche, style), ...artIssues(doc, niche, style), ...await brandCheck(rt, doc)];
    return {
      content: [
        { type: 'image' as const, data: png.toString('base64'), mimeType: 'image/png' },
        { type: 'text' as const, text: JSON.stringify({
          version: doc.version, canvas: { width: doc.canvas.width, height: doc.canvas.height, preset: doc.preset }, art: doc.art ?? null,
          ...summarizeIssues(issues), issues, layers: layerMetrics(doc, result),
        }, null, 1) },
      ],
    };
  }));

  server.registerTool('get_safe_zones', {
    title: 'Get safe zones',
    description: 'Exact pixel rectangles of the project\'s format: the safe area (inside the margin) where important text and faces belong, and the forbidden zones covered by platform UI (YouTube duration badge, TikTok/Reels buttons and caption, profile-grid crop of carousels…). Never put important text in a forbidden zone; render_preview reports it as an "unsafe_zone" error.',
    inputSchema: { project_id: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ project_id }) => guard(async () => {
    const doc = await store.doc(project_id);
    const W = doc.canvas.width;
    const H = doc.canvas.height;
    const p = getCanvasPreset(doc.preset) ?? genericPreset(W, H);
    const flat = flattenLayers(doc.layers);
    const zones = p.unsafe.map((z) => ({
      ...z,
      textInside: flat.filter((l) => l.type === 'text' && l.visible && intersection(layerBounds(l), z)).map((l) => l.id),
    }));
    return json({
      format: p.id === 'custom' ? 'custom' : p.id, label: p.label, canvas: { width: W, height: H }, margin: p.margin,
      safeArea: { x: p.margin, y: p.margin, width: W - 2 * p.margin, height: H - 2 * p.margin },
      forbiddenZones: zones,
      rule: 'Keep every important element inside safeArea and outside every forbidden zone. textInside lists text layers currently overlapping a zone: move them.',
    });
  }));

  server.registerTool('measure_text', {
    title: 'Measure text',
    description: 'Measures how a text wraps in a box with a given font, before placing it. Returns lines, size used (after shrink) and whether it fits.',
    inputSchema: {
      text: z.string(),
      font_family: z.string(),
      font_weight: z.number().int().default(400),
      font_size: z.number().min(4).max(2000),
      width: z.number().min(1),
      height: z.number().min(1).max(20000).default(20000).describe('Box height; omit to measure the natural height (up to 20000 px)'),
      line_height: z.number().default(1.1),
      letter_spacing: z.number().default(0),
      text_transform: z.enum(['none', 'uppercase', 'lowercase']).default('none'),
      fit: z.enum(['shrink', 'none']).default('none'),
    },
    annotations: { readOnlyHint: true },
  }, async (a) => guard(async () => {
    const layer = TextLayer.parse({
      id: 'm', type: 'text', x: 0, y: 0, width: a.width, height: a.height, text: a.text, fontFamily: a.font_family,
      fontWeight: a.font_weight, fontSize: a.font_size, lineHeight: a.line_height, letterSpacing: a.letter_spacing,
      textTransform: a.text_transform, fit: a.fit,
    });
    const ctx = createCanvas(1, 1).getContext('2d') as unknown as Ctx;
    const lay = layoutText(ctx, layer);
    return json({
      fontSizeUsed: lay.fontSize, lines: lay.lines.map((l) => ({ text: l.text, width: Math.round(l.width) })),
      contentWidth: Math.round(lay.contentWidth), contentHeight: Math.round(lay.contentHeight),
      fits: !lay.overflows, shrunk: lay.shrunk,
    });
  }));

  server.registerTool('import_image', {
    title: 'Import image',
    description: 'Stores an image (public http(s) URL or base64) so layers can use it. Returns src to put in an image layer (or a background {type:"image",src}) and its intrinsic size to keep the aspect ratio.',
    inputSchema: {
      url: z.string().url().optional(),
      data_base64: z.string().optional().describe('PNG/JPEG/WebP bytes, base64'),
    },
  }, async ({ url, data_base64 }) => guard(async () => {
    if (!url && !data_base64) return fail('Give url or data_base64');
    const asset = url ? await assets.importFromUrl(url) : await assets.save(Buffer.from(data_base64!, 'base64'));
    return json(asset);
  }));

  server.registerTool('search_stock_photos', {
    title: 'Search stock photos',
    description: 'Free HD stock photos (Unsplash, Pixabay or Pexels — the studio uses whichever is configured). Use short English keywords (e.g. "white sneaker studio", "happy woman shopping bags"). Then pass the returned url to import_image, add an image layer with its src (keep the width/height ratio), and call remove_background if you want to isolate the subject. Each result says its source and photographer: credit them when the design allows.',
    inputSchema: {
      query: z.string().min(1).max(100).describe('Short English keywords'),
      orientation: z.enum(['landscape', 'portrait', 'square']).optional(),
      count: z.number().int().min(1).max(12).default(6),
      provider: z.enum(STOCK_PROVIDERS).optional().describe('Force one source; default = first configured (unsplash, then pixabay, then pexels)'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ query, orientation, count, provider }) => guard(async () => json(await searchStockPhotos(query, { orientation, count, provider }))));

  server.registerTool('search_icons', {
    title: 'Search icons',
    description: 'Searches Iconify (200k+ free vector icons) and returns ids like "mdi:whatsapp", "simple-icons:instagram", "lucide:phone". Use English keywords; brand logos are in simple-icons. Place one with add_icon (or an "icon" layer in batch_mutate_layers).',
    inputSchema: {
      query: z.string().min(1).max(80),
      limit: z.number().int().min(1).max(48).default(16),
    },
    annotations: { readOnlyHint: true },
  }, async ({ query, limit }) => guard(async () => json(await searchIcons(query, limit))));

  server.registerTool('add_icon', {
    title: 'Add icon',
    description: 'Adds a recolorable vector icon layer (sharp at any size). x/y = top-left of a size×size box. Change it later with batch_mutate_layers update {color, width, height, …}.',
    inputSchema: {
      project_id: z.string(),
      icon_name: z.string().regex(ICON_NAME).describe('Iconify id from search_icons, e.g. "mdi:whatsapp"'),
      x: z.number(),
      y: z.number(),
      size: z.number().min(4).max(4000).default(96),
      color: z.string().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i).default('#111111'),
      id: z.string().regex(/^[\w-]+$/).max(64).optional(),
      name: z.string().max(80).optional(),
      rotation: z.number().min(-360).max(360).default(0),
      opacity: z.number().min(0).max(1).default(1),
      blendMode: z.enum(BLEND_MODES).default('normal'),
      shadow: Shadow.nullable().default(null),
    },
  }, async (a) => guard(async () => {
    const [prefix, iconName] = a.icon_name.split(':');
    await iconSvg(prefix, iconName, '111111');
    const r = await store.mutate(a.project_id, [{ op: 'add', layer: {
      type: 'icon', iconName: a.icon_name, color: a.color, x: a.x, y: a.y, width: a.size, height: a.size,
      rotation: a.rotation, opacity: a.opacity, blendMode: a.blendMode, shadow: a.shadow,
      ...(a.id ? { id: a.id } : {}), ...(a.name ? { name: a.name } : {}),
    } }], 'agent');
    const { issues } = await analyze(r.doc);
    return json({ version: r.doc.version, created: r.created, ...summarizeIssues(issues) });
  }));

  server.registerTool('remove_background', {
    title: 'Remove background',
    description: 'Cuts the subject (person, product, animal…) out of an image layer: the background becomes transparent. Non-destructive: the previous image is kept in the layer\'s originalSrc, and restore=true puts it back. Takes a few seconds (longer on the first call while the model loads). The transparent margins are auto-cropped and the layer box is moved/resized so the subject stays exactly where it was (centred/aligned at the pixel — "trimmed":true in the result when this happened; fit becomes "fill"). Then render_preview: a cut-out usually wants a shadow or a gradientFade to sit in the design.',
    inputSchema: {
      project_id: z.string(),
      layer_id: z.string().describe('Id of an image layer (top-level, not inside a group)'),
      restore: z.boolean().default(false).describe('true = go back to the original image'),
    },
  }, async ({ project_id, layer_id, restore }) => guard(async () => {
    const doc = await store.doc(project_id);
    const layer = doc.layers.find((l) => l.id === layer_id);
    if (!layer || layer.type !== 'image') return fail(`"${layer_id}" is not a top-level image layer`);
    if (restore) {
      if (!layer.originalSrc) return fail('This layer has no original image to restore');
      const r = await store.mutate(project_id, [{ op: 'update', id: layer_id, props: { src: layer.originalSrc, originalSrc: null, subjectEdges: null } }], 'agent', doc.version);
      return json({ version: r.doc.version, src: layer.originalSrc, restored: true });
    }
    const cut = await assets.removeBackground(layer.src);
    const props: Record<string, unknown> = { src: cut.src, originalSrc: layer.originalSrc ?? layer.src, subjectEdges: subjectEdgesFromFrac(cut.frac) };
    // Transparent margins were cropped: move/resize the layer box so the subject stays exactly where it was on
    // the canvas (centre/align at the pixel), whatever the fit mode or rotation. fit becomes "fill": the box now
    // matches the subject's aspect, so fill == cover == contain with no distortion.
    if (cut.trimmed) {
      const { x, y, width: bw, height: bh, rotation, fit } = layer;
      const uW = cut.width / cut.frac.width;
      const uH = cut.height / cut.frac.height;
      const k = fit === 'cover' ? Math.max(bw / uW, bh / uH) : fit === 'contain' ? Math.min(bw / uW, bh / uH) : 0;
      const dispW = fit === 'fill' ? bw : uW * k;
      const dispH = fit === 'fill' ? bh : uH * k;
      const sw = cut.frac.width * dispW;
      const sh = cut.frac.height * dispH;
      const dx = (bw - dispW) / 2 + cut.frac.x * dispW + sw / 2 - bw / 2;
      const dy = (bh - dispH) / 2 + cut.frac.y * dispH + sh / 2 - bh / 2;
      const a = (rotation * Math.PI) / 180;
      const ncx = x + bw / 2 + dx * Math.cos(a) - dy * Math.sin(a);
      const ncy = y + bh / 2 + dx * Math.sin(a) + dy * Math.cos(a);
      const round = (n: number) => Math.round(n * 100) / 100;
      props.x = round(ncx - sw / 2);
      props.y = round(ncy - sh / 2);
      props.width = round(sw);
      props.height = round(sh);
      props.fit = 'fill';
    }
    const r = await store.mutate(project_id, [{ op: 'update', id: layer_id, props }], 'agent');
    const sliced = Object.entries(subjectEdgesFromFrac(cut.frac)).filter(([, v]) => v).map(([k]) => k);
    return json({ version: r.doc.version, src: cut.src, originalSrc: layer.originalSrc ?? layer.src, width: cut.width, height: cut.height, trimmed: cut.trimmed,
      ...(sliced.length ? { sliced, tip: `The photo frame slices the subject on the ${sliced.join(', ')} side: bleed that side off the canvas edge, melt it with gradientFade, or hide it behind an opaque band in front, never stop it in mid-canvas.` } : {}) });
  }));

  // Resolve an image reference (a stored /assets/... src, or an http(s) URL which is imported first) to its bytes.
  const srcBuffer = async (src: string): Promise<{ src: string; buf: Buffer }> => {
    if (src.startsWith('/assets/')) {
      const buf = await assets.getBuffer(src);
      if (!buf) throw new Error(`Image not found: ${src}. Import it with import_image first.`);
      return { src, buf };
    }
    const a = await assets.importFromUrl(src);
    const buf = await assets.getBuffer(a.src);
    if (!buf) throw new Error(`Could not read ${src}`);
    return { src: a.src, buf };
  };

  server.registerTool('extract_palette', {
    title: 'Extract palette',
    description: 'Reads a logo/photo and returns its 4–5 dominant colours (hex), plus a text colour (black or white) that is legible over the dominant colour with its WCAG contrast ratio (aim ≥ 4.5:1). Use it to build a design whose colours come from the brand logo instead of guessing. Pass an image already in the studio (/assets/...) or an http(s) URL (it is imported automatically).',
    annotations: { readOnlyHint: true },
    inputSchema: {
      src: z.string().min(1).describe('Image src (/assets/... from import_image) or an http(s) image URL'),
    },
  }, async ({ src }) => guard(async () => {
    const { src: resolved, buf } = await srcBuffer(src);
    const p = await extractPalette(buf);
    return json({ src: resolved, ...p });
  }));

  server.registerTool('analyze_image', {
    title: 'Analyze image',
    description: 'Reads a photo and returns where its subject is and where it is calm, so a title never lands on a face/product. Returns: regionOfInterest/subject (the busy area to keep clear — for a cut-out it is the opaque subject box), calmZones (a 0–1 score per band top/bottom/left/right/center, higher = freer), calmest (the best band for text) and recommendedTextColor over the subject. All boxes are fractions 0–1 of the image — multiply by the image layer\'s width/height to get pixels. Pass an image already in the studio (/assets/...) or an http(s) URL.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      src: z.string().min(1).describe('Image src (/assets/... from import_image) or an http(s) image URL'),
    },
  }, async ({ src }) => guard(async () => {
    const { src: resolved, buf } = await srcBuffer(src);
    const a = await analyzeImage(buf);
    return json({ src: resolved, ...a });
  }));

  server.registerTool('list_templates', {
    title: 'List templates',
    description: 'Finished designs (.stak) to start from: one ready-to-fill template per art style of every niche (get_design_guidelines lists them), plus 4 showcases (YouTube thumbnail, sport poster, product flyer, TikTok cover). Filter by niche, style or format. Every text the client must write is a fill-in zone ([Prix], [Date], [Téléphone]) and every photo is marked to replace (fill_in_photo). Start from one with create_from_template (pass brand to put it in the client\'s kit), replace the zones and photos, then adapt_design for other formats.',
    inputSchema: {
      niche: z.string().max(40).optional().describe('Niche id, e.g. fast_food, field_sport, haitian_culture'),
      style: z.string().max(40).optional().describe('Art style id of that niche'),
      format: z.string().max(40).optional().describe('Format preset, e.g. instagram_portrait'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ niche, style, format }) => guard(async () => json(await listTemplates({ niche, style, format }))));

  server.registerTool('create_from_template', {
    title: 'Create from template',
    description: 'Creates a new project that is a full copy of a template (layers, effects, images). Returns the project id and the live editor URL. Then get_project to see the layer ids to edit.',
    inputSchema: {
      template_id: z.string().describe('Id from list_templates'),
      name: z.string().max(120).optional(),
      brand: z.string().max(40).optional().describe('Brand kit id: the template is put in the client\'s fonts, colours and logo right away'),
    },
  }, async ({ template_id, name, brand }) => guard(async () => {
    const kit = brand ? await brands.get(brand) : null;
    let doc = await createFromTemplate(template_id, assets, store, 'agent', name);
    const branded = kit ? await applyKit(rt, doc, kit) : null;
    if (branded) doc = await store.doc(doc.id);
    return json({ projectId: doc.id, editorUrl: await editorUrl(doc.id), version: doc.version, art: doc.art ?? null,
      layers: doc.layers.map((l) => ({ id: l.id, type: l.type, ...(l.role ? { role: l.role } : {}), ...('fillIn' in l && l.fillIn ? { fillIn: true } : {}), ...(l.type === 'text' ? { text: l.text } : {}) })),
      ...(branded ? { brand: { id: branded.brand, changes: branded.changes, errors: branded.errors, warnings: branded.warnings } } : {}) });
  }));

  server.registerTool('mask_image', {
    title: 'Mask image',
    description: 'Non-destructively masks an image layer so only part of it shows, kept in the layer and in .stak. Modes: shape (mask by another layer\'s silhouette — a shape, path, text or icon placed over the image), path (mask by SVG path data on a 0 0 100 100 grid stretched to the image box), clear (remove the mask), invert (swap kept/hidden). feather softens the edge (px). To cut a photo into a logo mark, star, speech bubble… or to blend it with a soft-edged shape.',
    inputSchema: {
      project_id: z.string(),
      layer_id: z.string().describe('The image layer to mask'),
      mode: z.enum(['shape', 'path', 'clear', 'invert']),
      from_layer: z.string().optional().describe('mode "shape": id of the layer whose silhouette masks the image'),
      d: z.string().regex(PATH_CHARS).optional().describe('mode "path": SVG path data'),
      fillRule: z.enum(['nonzero', 'evenodd']).default('nonzero'),
      feather: z.number().min(0).max(200).default(0).describe('Soft edge, px'),
    },
  }, async ({ project_id, layer_id, mode, from_layer, d, fillRule, feather }) => guard(async () => {
    if (mode === 'clear') return json(await clearImageMask(store, project_id, layer_id));
    if (mode === 'invert') return json(await invertImageMask(store, assets, project_id, layer_id));
    if (mode === 'shape') {
      if (!from_layer) return fail('mode "shape" needs from_layer');
      return json(await maskImageFromLayer(store, assets, project_id, layer_id, from_layer, feather));
    }
    if (!d) return fail('mode "path" needs d');
    return json(await maskImageFromPath(store, assets, project_id, layer_id, d, fillRule, feather));
  }));

  server.registerTool('export_stak', {
    title: 'Export .stak',
    description: 'The whole project as a portable .stak JSON (scene graph + metadata + asset URLs + fonts). It can be re-imported here or in another Calque Studio with import_stak.',
    inputSchema: { project_id: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ project_id }) => guard(async () => json(toStak(await store.doc(project_id), publicUrl))));

  server.registerTool('import_stak', {
    title: 'Import .stak',
    description: 'Creates a new project from a .stak (the JSON object, or a public URL to the file). Images are copied into this studio. Returns the new project id.',
    inputSchema: {
      stak: StakFile.optional().describe('The .stak content'),
      url: z.string().url().optional().describe('Public https URL of a .stak file'),
      name: z.string().max(120).optional(),
    },
  }, async ({ stak, url, name }) => guard(async () => {
    if (!stak && !url) return fail('Give stak or url');
    let raw: unknown = stak;
    if (!raw) {
      const res = await fetch(checkPublicUrl(url!), { signal: AbortSignal.timeout(20000) });
      if (!res.ok) return fail(`Download failed: HTTP ${res.status}`);
      raw = await res.text();
    }
    const doc = await importStak(raw, assets, store, 'agent', name);
    return json({ projectId: doc.id, editorUrl: await editorUrl(doc.id), layers: doc.layers.length });
  }));

  server.registerTool('export_design', {
    title: 'Export design',
    description: 'Renders the final file and returns its download URL. Refused while render_preview still reports errors (the list comes back): fix them first. force=true exports anyway, only when the user explicitly accepts the remaining errors. YouTube thumbnails: export at least 1280 px wide (scale ≥ 1), ideally 3840 (scale 3). For the printer: format "pdf" gives a print-ready PDF at 300 dpi with bleed (fond perdu, default 3 mm: backgrounds and photos touching an edge are extended past the cut), crop marks and TrimBox/BleedBox; photos under 300 dpi at the finished size are reported, under 150 dpi the export is refused. Print formats (flyer_a5, flyer_a4) know their size; for others give width_mm.',
    inputSchema: {
      project_id: z.string(),
      format: z.enum(['png', 'jpeg', 'webp', 'pdf']).default('png'),
      scale: z.number().min(0.25).max(4).default(1).describe('png/jpeg/webp only'),
      force: z.boolean().default(false).describe('Export despite errors. Only when the user explicitly accepts them.'),
      bleed_mm: z.number().min(0).max(10).default(3).describe('pdf: bleed around the cut, mm (printers usually ask 3 mm)'),
      crop_marks: z.boolean().default(true).describe('pdf: crop marks and a slug line outside the bleed'),
      width_mm: z.number().min(20).max(2000).optional().describe('pdf: finished width in mm (default: the canvas at 300 dpi, e.g. 148 mm for flyer_a5, 210 mm for flyer_a4)'),
    },
  }, async ({ project_id, format, scale, force, bleed_mm, crop_marks, width_mm }) => guard(async () => {
    const doc = await store.doc(project_id);
    if (format === 'pdf') {
      const pdf = await renderPdf(doc, assets, { widthMm: width_mm, bleedMm: bleed_mm, cropMarks: crop_marks });
      const issues = [...lint(doc, pdf.result), ...await brandCheck(rt, doc)];
      for (const p of photoDpi(doc, pdf.trim.widthMm, imageSize)) {
        if (p.dpi < 150) issues.push({ severity: 'error', code: 'print_blurry', layerId: p.id, message: `Photo ${p.id} à ${p.dpi} dpi au format fini : elle sera floue à l'impression (300 dpi visés, 150 au strict minimum). Prends une photo plus grande ou réduis le calque.` });
        else if (p.dpi < 280) issues.push({ severity: 'warning', code: 'print_low_dpi', layerId: p.id, message: `Photo ${p.id} à ${p.dpi} dpi au format fini (300 visés) : un peu molle de près.` });
      }
      const seen = new Set<string>();
      const uniq = issues.filter((i) => { const k = `${i.code}|${i.layerId ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; });
      const errors = uniq.filter((i) => i.severity === 'error');
      if (errors.length && !force) return json({ exported: false, reason: 'Fix these errors first (render_preview), then export again.', ...summarizeIssues(uniq), issues: errors });
      // 128 random bits, as for the other exports: a print file cannot be guessed from the project id.
      const file = `${doc.id}-v${doc.version}-print-${randomBytes(16).toString('hex')}.pdf`;
      await files.put('export', file, 'application/pdf', pdf.buffer);
      return json({
        url: `${publicUrl}/exports/${file}`, format: 'pdf', bytes: pdf.buffer.length, dpi: pdf.dpi,
        trim: pdf.trim, bleedMm: pdf.bleedMm, cropMarks: pdf.cropMarks, page: pdf.page,
        printerNote: `PDF RVB, ${pdf.dpi} dpi, format fini ${pdf.trim.widthMm} × ${pdf.trim.heightMm} mm, fond perdu ${pdf.bleedMm} mm${pdf.cropMarks ? ', traits de coupe' : ''}. Si l'imprimeur demande du CMJN, il convertit avec son profil.`,
        ...summarizeIssues(uniq), warnings_list: uniq.filter((i) => i.severity === 'warning').map((i) => `${i.code}${i.layerId ? ` (${i.layerId})` : ''}`),
        ...(errors.length ? { forced: true, issues: errors } : {}),
      });
    }
    const { buffer, result } = await renderToBuffer(doc, scale, format);
    const issues = lint(doc, result);
    const width = Math.round(doc.canvas.width * scale);
    const height = Math.round(doc.canvas.height * scale);
    if (doc.preset === 'youtube_thumbnail' && width < 1280) {
      issues.push(width < 640
        ? { severity: 'error', code: 'thumb_export', message: `Export de ${width} px de large : YouTube exige au moins 640 px. Utilise scale ≥ 1 (1280 px), idéalement 3 (3840 px).` }
        : { severity: 'warning', code: 'thumb_export', message: `Export de ${width} px de large : vise au moins 1280 px (scale 1), idéalement 3840 px (scale 3).` });
    }
    const errors = issues.filter((i) => i.severity === 'error');
    if (errors.length && !force) {
      return json({ exported: false, reason: 'Fix these errors first (render_preview), then export again.', ...summarizeIssues(issues), issues: errors });
    }
    const ext = format === 'jpeg' ? 'jpg' : format;
    if ((doc.slides ?? 1) > 1) {
      // Carousel: one file per slide, in order (128 random bits each: links cannot be guessed).
      const urls: string[] = [];
      const rnd = randomBytes(16).toString('hex');
      for (let s = 0; s < doc.slides!; s++) {
        const part = await renderToBuffer(doc, scale, format, 92, { slide: s });
        const name = `${doc.id}-v${doc.version}-${scale}x-${rnd}-s${s + 1}.${ext}`;
        await files.put('export', name, `image/${format}`, part.buffer);
        urls.push(`${publicUrl}/exports/${name}`);
      }
      return json({ url: urls[0], slides: urls, width: Math.round(width / doc.slides!), height, ...summarizeIssues(issues), ...(errors.length ? { forced: true, issues: errors } : {}) });
    }
    // 128 random bits: an export link cannot be guessed from the project id.
    const file = `${doc.id}-v${doc.version}-${scale}x-${randomBytes(16).toString('hex')}.${ext}`;
    await files.put('export', file, `image/${format}`, buffer);
    return json({
      url: `${publicUrl}/exports/${file}`, width, height,
      bytes: buffer.length, ...summarizeIssues(issues),
      ...(errors.length ? { forced: true, issues: errors } : {}),
    });
  }));

  registerBrandTools(server, rt, json, guard as never, editorUrl);
  registerFormatTools(server, rt, json, guard as never, editorUrl);

  server.registerTool('undo', {
    title: 'Undo',
    description: 'Undoes the last change on the project (whoever made it).',
    inputSchema: { project_id: z.string() },
  }, async ({ project_id }) => guard(async () => {
    const r = await store.undo(project_id, 'agent');
    return r ? json({ version: r.doc.version, undone: r.undone.summary }) : fail('Nothing to undo');
  }));

  server.registerTool('redo', {
    title: 'Redo',
    description: 'Redoes the last undone change.',
    inputSchema: { project_id: z.string() },
  }, async ({ project_id }) => guard(async () => {
    const r = await store.redo(project_id, 'agent');
    return r ? json({ version: r.doc.version, redone: r.undone.summary }) : fail('Nothing to redo');
  }));

  registerWorkTools(server, { store, publicUrl, assets, files, editorUrl: linkFor, newKey } as Runtime);
  return server;
}
