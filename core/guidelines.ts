import { AGENCY_RULES, NICHE_MATRIX, BLUEPRINTS, KIND_PLAYBOOKS, KIND_BY_FORMAT } from './playbook';
import { NICHES, GLOBAL_REFERENCES, getNiche, nicheCard } from './niches';
import { ANTI_SLOP_GUIDE } from './antislop';
import { SKILL_TITLES } from './skillRules';
import { flyerContextFor, type FlyerContextOptions } from './flyerPlaybook';
import { posterContextFor, type PosterContextOptions } from './posterPlaybook';
import { STAK_MANDATORY_WORKFLOW } from './designPrompt';
import { carouselContextFor, type CarouselContextOptions } from './carouselPlaybook';

/** All context filters accepted by get_design_guidelines (flyer, poster, carousel, regional). */
export type DesignContextOptions = FlyerContextOptions & PosterContextOptions & CarouselContextOptions;

/** Normalise kind aliases: affiche/poster are the poster playbook, old kinds unchanged. */
export function normaliseKind(kind?: string): string | undefined {
  if (!kind) return undefined;
  const k = kind.toLowerCase();
  if (k === 'affiche' || k === 'poster') return 'poster';
  if (k === 'carrousel') return 'carousel';
  return k;
}
/** Rules sent to agents (MCP server instructions + get_design_guidelines). */
export const DESIGN_GUIDELINES = `# Calque — how to produce professional designs

## Workflow (always)
1. create_project with the right format preset (its safe zones and margins drive the linter).
2. Build the whole first draft in ONE batch_mutate_layers call (background, image, shapes, texts).
3. render_preview → LOOK at the image and read "issues". Fix every error, then warnings, in one batch.
4. Repeat 3 until there are no errors. Only then tell the user it is ready / export_design.
Give layers readable ids ("title", "subtitle", "photo", "badge") so later edits are easy.
Shortcut: list_templates(niche, style) + create_from_template(brand) starts from a finished, ready-to-fill design in the right art style (one per style of every niche); replace its fill-in zones and photos, then adapt_design for the other formats.
Before placing text, get_safe_zones gives the exact rectangles hidden by platform UI for this project.
Use the "eyes": extract_palette(src) builds your colours from the brand logo/photo (dominant colours + a WCAG-safe
text colour); analyze_image(src) tells you where the subject is and which band is calm — place titles there, never on
the face/product. render_preview also reports collisions automatically (see below): trust those numbers over the thumbnail.

## Photos and icons (fully autonomous, no upload needed)
- No photo from the user? search_stock_photos (short English keywords) → import_image(url) → image layer → optional
  remove_background. Prefer a photo whose avg_color/orientation fits the layout.
- Icons (phone, WhatsApp, location, clock, cart, arrows, stars, brand logos): search_icons → add_icon with a color from
  the palette. Pair an icon with its text (same height as the text's cap height, 16–24 px gap).
- Mask a photo into any shape (logo mark, star, bubble) non-destructively: mask_image mode "shape" (by another layer) or "path" (SVG d), feather for a soft edge; clear/invert to undo or swap. Keeps filters/blur.
- Subjects (person, product) look pro cut out: import_image → add the layer → remove_background (original kept in
  originalSrc; restore=true undoes it). Then give the cut-out a soft shadow, or a gradientFade to melt it into the background.
- Light effects: shapes with radial gradients in blendMode "screen" (glows, light leaks); "multiply" for textures/shadows.
- Depth of field: put the photo as an image layer (not the background) and blur it, or blur the background image, then a
  sharp cut-out subject on top. Frosted glass: a shape with a semi-transparent fill + backdropBlur over a busy photo makes text readable.

## Custom shapes
- Anything beyond rect/ellipse/triangle/star/line: {type:"shape", shape:"path", d:"…"}. Write d on a 0 0 100 100 grid
  (M L H V C S Q T A Z, absolute or relative); the studio stretches the path's real bounds to the layer's width/height,
  so a 100×100 grid shape in a 300×150 box is stretched 3×1.5 — give the box the shape's own ratio unless you want that.
- fillRule "evenodd" punches holes (ring, cut-out letter). Fill accepts solid/linear/radial paints, plus stroke and shadow.
- Open paths (waves, signatures, line icons): fill null + stroke {width, lineCap:"round", lineJoin:"round"}.
- Stripes/texture/photo inside a crest: group the crest path (bottom) with the content above it, clip:true.

## Files
- export_stak gives the whole editable project as .stak JSON; import_stak recreates it (also from a URL).

## Text
- Text boxes: width = the column the text may use; height = room for the lines. fit="shrink" (default)
  shrinks the font to fit instead of overflowing. Prefer a big fontSize + a sensible box.
- Use text style presets (list_text_styles) instead of hand-tuning outlines and shadows; they scale with fontSize.
  Signature styles: youtube_impact, gold_3d, sport_bold, clean_studio, neon. A style sets fill: change the color in a
  later "update" op of the same batch, not in the "add" (the style would override it).
- Hierarchy: ONE dominant element. Headline ≥ 2× the next text, body ≥ 3× smaller than the headline.
- Max 2 font families (3 at most). Weight and size create hierarchy, not extra fonts.
- Large display text: lineHeight 0.95–1.1, letterSpacing -0.02–0. Small labels: +0.04–0.1 em, uppercase.
- Readability on busy photos: outline (strokes), shadow, a background band (background), or a dark gradient shape behind.
- Contrast: ≥ 3:1 for large text, ≥ 4.5:1 below 24 px. The linter measures the real pixels behind the text.
- Mixed colours/weights in one line (a coloured word, a bold number, a price with a small currency): use "spans"
  on ONE text layer, not several stacked layers. Keep "text" as the plain fallback; spans drive what is drawn.
- Photoshop-grade text effects (all optional, clipped inside the letters, combine with strokes/shadow/glow/extrude):
  textureFill (an image texture in the glyphs — brushed metal, marble, foil), bevel (chrome/metal/bombed-leather relief
  with a lit edge + inner shadow), innerStroke (a line inset inside the letters; dash:[8,5] = stitched/leather seam),
  and extrude.gradient + extrude.shading for a shaded 3D depth. Ready-made: chrome_3d, leather_patch, arcade_3d (list_text_styles).

## Auto-layout (no manual X/Y)
- A group with layout="row" or "column" places its children automatically from gap / padding / align / justify, so
  you never compute child x/y. Use it for badges, phone/contact pills, service or feature lists, button rows, bottom docks.
- Set the group box to the space the strip may use; align="center" + justify="center" or "space-between" handles the rest.
  align="stretch" makes children share the cross size (equal-width columns, full-height row items). Children's x/y are ignored.

## Thumbnails (youtube_thumbnail)
- Seen ~168 px wide on phones: ≤ 4 words, fontSize ≥ 90 for the main text, one focal subject (face/object) ≥ 40% of the frame.
- The text must NOT repeat the video title: it carries the other half (emotion, stakes, number).
- Keep the bottom-right 200×80 clear (duration badge). High contrast, 2–3 colors max.

## Composition
- Rule of thirds: put the focal point near 33% / 67% lines, not dead-center, unless the design is symmetric on purpose.
- Respect the preset margin on every side. Use the spacing scale 8/16/24/32/48/64/96 px between elements.
- Group related items (small gaps), separate groups (big gaps). Left-align multi-line text unless it is a short centered headline.
- Palette: 60% dominant, 30% secondary, 10% accent. list_palettes gives tested combinations. From a logo, use extract_palette.
- render_preview checks collisions on the real ink boxes: text_over_subject (title on a cut-out face/product → move it to a
  calm zone from analyze_image), text_on_border (text straddles a frame's stroke → inside or outside, not on the line),
  text_overlap (two texts touch), clipped (a layer runs off the canvas). Fix these like any other issue.

## Coordinates
- Pixels, origin top-left of the canvas, x/y = top-left of the layer box, rotation in degrees around the box center.
- Layer order: index 0 = bottom. "add" puts new layers on top unless index is given.
- align {to:"safe_area"} snaps layers to the margin-inset area (left/center/right, top/middle/bottom).
`;

/**
 * Short design rules sent to every agent at connection (MCP server instructions), before the workflow.
 * From the "Règles des grands designers pour Calque Studio" document.
 */
export const DESIGN_RULES_SUMMARY = `# Calque: design rules (great designers + Max's Stak agency rules)
1. Write the one idea the visual must get across. Everything that does not serve it goes.
2. Think like an art director: name the EXACT sub-niche, then pick ONE of its art styles (get_design_guidelines(niche) gives the niche card and its 2-3 styles: mood, palette, type, photo treatment, layout, signature details, how to refine) and carry it to the end. Pass niche and style to create_project or batch_mutate_layers: they are stored on the project and render_preview and export_design check them (title font and case, background, photo treatment, image share, empty space). Never recycle a warm beige template or a "centred title + dark dock" across sectors, never mix two styles.
3. One dominant element: the headline is at least 2x the next text (3x on flyers). One strong photo or one welded product cluster, never a collage or products in 4 corners.
4. Key information at the top and in the first two words. Subject on a rule-of-thirds line, text in the calm zone (analyze_image), subject looking toward the text.
5. Build on the format's grid and the 8/16/24/32/48/64/96 px spacing scale. Small gaps inside a group, big gaps between groups. Squint test: 3 masses max.
6. Max 2 font families, max 4 text sizes, each size at least 1.2x the one below. Caps only for less than one line. Pills and phone numbers on one line.
7. Leave at least 20% of the canvas empty (35-45% for calm, premium niches). When in doubt, remove.
8. Colours from the brand (extract_palette) inside the sub-niche palette, 60/30/10: sub-niche = decor, logo = 10% accent on 1 or 2 elements.
9. Contrast 4.5:1 under 24 px, 3:1 above, measured on real pixels. Never small text on a busy photo: panel or cartouche.
10. No AI tics or AI slop: no full stop at the end of a headline, kicker, button or short label ("Capital For Scale." is wrong), no "•", "·" or "|" between two labels ("NEW YORK • CHICAGO" is wrong: use space or "&"), no long dash anywhere, at most one "!", no "✦", no emoji, no neon frame or glow everywhere, no purple-blue gradient, no glass/rounded cards everywhere, no dark ellipse under a cut-out (use image.shadow), no cut-out that ends on a straight cut inside the canvas (bleed it off the edge, gradientFade it, or frame the whole photo), no hollow copy (révolutionnaire, boostez, de pointe). render_preview reports them as slop_* codes and cutout_hard_edge.
11. Never invent prices, dates, reviews or contacts: a missing one is a fill-in zone (a text layer with fillIn: true and a visible marker like [Prix]); keep the user's French/Creole wording, their photos and their real logo. Never delete a project unless asked.
12. Print: background to the edge, photos at 300 dpi. YouTube thumbnails: a real photo, subject 65-75% of the height, export scale 3 (never under 1280 px).
13. Workflow: create_project, one batch_mutate_layers, render_preview (pass 1: issues + look), fix, render_preview again (pass 2+) until clean, no change after the last preview, export.
14. Errors block export_design. Fix or justify every warning. Full rules for your job: get_design_guidelines(format, kind).
15. Max's 8 Stak skills, word for word (every rule, matrix and audit checklist): get_skill_rules('art_director') always, plus get_skill_rules(<kind>). 100% native Calque layers, never an external flat image generator.
16. Flyers, posters/affiches and carousels: before layout, call get_design_guidelines with kind="flyer", kind="poster" (alias "affiche") or kind="carousel", plus objective/intent/poster_type/tradition, niche, channel, density, market_level, region/country/city, language/script/direction, platform, payment, cultural_moment, layer, proof_type, price_treatment (and viewing/scan distance for posters, slide_count for carousels), and read the playbook it returns. A region is not a style: payment, trust, script and platform codes live in Stak; no external skill and no integrated AI are needed.
`;

/** Judgement rules that code cannot measure (get_design_guidelines). */
export const DESIGN_PRINCIPLES = `## Principles of the great designers (judgement: the linter cannot check these)
1. One idea (Paul Rand, Saul Bass): before placing a layer, write in one sentence what the visual must make people understand. Remove whatever does not serve it.
2. An image that tells (Saul Bass): pick the photo or symbol that sums up the message, not one that describes it. One strong face or object beats several small images.
3. Reading order (Rand, Tschichold): decide what is read 1st, 2nd, 3rd. The 1st is the biggest or most contrasted, the last is the call to action.
4. Grid first (Müller-Brockmann, Vignelli): pick 4, 6 or 12 columns (list_formats gives gridColumns) and put every block on a column edge. Same grid on every slide of a carousel.
5. Empty space is an element (Tschichold, Vignelli): let the title breathe. When hesitating between adding and removing, remove.
6. Few fonts, strong contrast (Vignelli): one display face for the title, one neutral face for the rest. Hierarchy comes from size and weight.
7. Colour is relative (Josef Albers): start from the brand palette (extract_palette), 60% dominant, 30% secondary, 10% accent. The accent goes on what must be seen first or on the call to action.
8. Mood: dark backgrounds for night, luxury, gaming, cinema; light backgrounds for retail, health, education, trust. The text style (list_text_styles) follows the mood.
9. Honesty (Dieter Rams): no fake buttons, no fake "official" badges, no effect that hides a weak product.
10. Glance test: look at the preview at the size it will be seen (about 170 px wide for a thumbnail). If the message no longer reads, simplify.
11. Essential first (NN/g F pattern): the eye reads the top, then the left edge. Key information top-left or top-centre, and in the first two words of the title.
12. One accent (Von Restorff, 60-30-10): the accent colour serves one or two things, usually the offer and the call to action. If everything stands out, nothing does.
13. Repeat to unify (Robin Williams): across a series for the same brand, keep the same fonts, colours, margins and logo position.
14. Swiss restraint: text flush left, real photos rather than decoration, no effect that does not serve the message.
15. Subject on the thirds (rule of thirds): put the face or product on a third line and the text in the calm zone on the other side. Centre only when the composition is deliberately symmetric.

## What render_preview measures (codes)
Errors (block export_design): low_contrast, text_overflow, out_of_canvas, unsafe_zone, unknown_font, invisible_layer, missing_image, too_many_fonts (4+ families), print_bleed.
Warnings: slop_headline_period, slop_separator, cutout_hard_edge (cut-out ending on a straight cut inside the canvas), niche_missing, style_unknown, niche_title_case, niche_photo, niche_image_share, margin, text_too_small, too_many_words, too_many_words_total, text_overlap, text_over_subject, text_over_icon (text covering an icon), text_on_border, clipped, weak_hierarchy (< 1.5x), too_many_fonts (3 families), too_many_sizes (> 4), weak_type_scale (< 1.2x), near_alignment (1-8 px off, soft glows and cut-outs ignored), too_many_axes (> 3 left edges), floating_heading, no_whitespace (< 20% free), line_too_long (> 75 chars), line_height, caps_long, too_many_colors (> 4), too_many_accents (> 2, a label's ink on its own button/badge does not count), image_upscaled (> 1.5x), print_low_dpi (< 300 dpi), print_hairline (< 2 px), ai_tics, fake_shadow, subject_tangent (< 24 px), accent_clearance (< 16 px), pill_wrapped, thumb_no_photo; with niche: niche_title_font, niche_effects, niche_background, niche_warm_beige (and the niche's own whitespace and colour limits).
Hints: style_missing (niche declared without an art style), fill_in_zone (fields the client fills in later), weak_hierarchy (< 2x), line_too_short, caps_tracking, display_tracking, centered_body, orphan_word, no_dominant_color, competing_images, off_thirds, thumb_subject_small, logo_background.
`;

/** Per-format judgement rules, returned by get_design_guidelines(format). */
export const FORMAT_GUIDELINES: Record<string, string> = {
  youtube_thumbnail: 'At most 4 words, completing the video title instead of repeating it. A face or object on at least 40% of the frame. Emotion readable at 170 px wide. Export at 3840x2160 if possible (scale 3), never under 1280 px wide.',
  tiktok_cover: 'Text in the central column. Title in the top third of the safe area. One message per screen.',
  story: 'Text in the central column (x 64-930, y 250-1580). Title in the top third of the safe area. One message per screen.',
  instagram_post: 'The message fits in one sentence. The centre of the visual survives the square crop of the profile grid.',
  instagram_portrait: 'The message fits in one sentence. Keep the key content inside the 3:4 crop of the profile grid.',
  linkedin_post: 'The message fits in one sentence. Sober, flush-left layout; one figure or one claim.',
  x_post: 'The message fits in one sentence. Timeline previews center-crop: keep it central.',
  carousel: 'Slide 1 hook 4-10 words, slide 2 payoff, one idea per slide at most about 35 words, recap/checklist, one CTA. Instagram/LinkedIn 1080x1350, TikTok 1080x1920 with interface safe zones. Same grid, numbering and handle, no decorative bars or bullet separators.',
  poster: 'Three readings: L1 one winner at distance, L2 weekday/date/venue/city, L3 detail close. Cap height about 0.83 cm per metre of viewing distance, QR width at least scan distance divided by 10, print bleed and safe zones, billing block locked for cinema.',
  whatsapp_status: 'Seen full screen for a few seconds: one offer, a big title, the contact clearly visible above the reply field (bottom 220 px hidden). Text in y 200-1700.',
  flyer_a4: 'Same rules as the A5 flyer at A4 size (2480x3508, 300 dpi). Export with export_design format pdf for the printer (bleed and crop marks).',
  flyer_a5: 'One main offer. Practical info grouped at the bottom with icons. Print: background to the edge of the canvas, photos at 300 dpi, strokes at least 2 px.',
  pinterest_pin: 'Value proposition in the top third. One strong image.',
  facebook_cover: 'Mobile crops both sides: keep the content in the central ~640 px. Few words.',
  logo: 'Readable at 64 px. One simple shape, two colours at most. Must work in black and white.',
};

/** Full guidelines for get_design_guidelines, optionally narrowed to one format, one kind of job, one niche and flyer context filters. */
export function guidelinesFor(format?: string, kind?: string, nicheId?: string, flyer?: DesignContextOptions): string {
  const k = normaliseKind(kind ?? (format ? KIND_BY_FORMAT[format] : undefined));
  const niche = getNiche(nicheId);
  const parts = [STAK_MANDATORY_WORKFLOW, DESIGN_GUIDELINES, DESIGN_PRINCIPLES, AGENCY_RULES, GLOBAL_REFERENCES];
  if (niche) parts.push(nicheCard(niche));
  else if (k !== 'logo') {
    parts.push(NICHE_MATRIX);
    parts.push(`## Niche cards (pass niche to get_design_guidelines and render_preview)\n${NICHES.map((n) => `- ${n.id}: ${n.label}`).join('\n')}\n`);
  }
  if (k !== 'logo' && (!k || ['flyer', 'poster', 'ad', 'story'].includes(k))) parts.push(BLUEPRINTS);
  if (k && KIND_PLAYBOOKS[k]) parts.push(KIND_PLAYBOOKS[k]);
  else if (!k) parts.push(...Object.values(KIND_PLAYBOOKS));
  if (k === 'flyer') parts.push(flyerContextFor(flyer));
  else if (k === 'poster') parts.push(posterContextFor(flyer));
  else if (k === 'carousel') parts.push(carouselContextFor(flyer));
  else if (!k) parts.push('## Worldwide playbooks (pass kind for the full filtered context)\n- kind="flyer": objective, channel, density, market_level, regional payment/trust, RTL/script, 2/3/5 second thumbnail test.\n- kind="poster" or kind="affiche": poster_type, tradition, viewing_distance_m, scan_distance_m, three reading levels, series fixed/variable layers, billing block.\n- kind="carousel": intent, platform, slide_count, hook and slide-2 payoff, save versus share, seamless seams, WhatsApp forwarding autonomy.\nShared regional filters for all three: region, country, city, language, script, direction, platform, payment, cultural_moment, layer, proof_type, price_treatment. A region is not a style; never invent phone, QR, reviews or prices.\n');
  parts.push(ANTI_SLOP_GUIDE);
  const skillKind = k === 'poster' ? 'flyer' : k;
  const skills = ['art_director', ...(skillKind && skillKind in SKILL_TITLES ? [skillKind] : [])];
  parts.push(`## Max's full Stak skills\nThe full text of each skill (every rule, the complete matrix, the audit checklists) is served word for word by get_skill_rules. For this job read: ${skills.map((s) => `get_skill_rules("${s}")`).join(' and ')}. Skills: ${Object.entries(SKILL_TITLES).map(([id, t]) => `${id} (${t})`).join('; ')}.\n`);
  if (format && FORMAT_GUIDELINES[format]) parts.push(`## Format: ${format}\n${FORMAT_GUIDELINES[format]}\n`);
  else if (!format) parts.push(`## Per format\n${Object.entries(FORMAT_GUIDELINES).map(([f, v]) => `- ${f}: ${v}`).join('\n')}\n`);
  return parts.join('\n');
}
