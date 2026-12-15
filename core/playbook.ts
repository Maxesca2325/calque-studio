/**
 * Agency playbook merged from Max's 8 Stak skills (stak_art_director, stak_flyer_promo, stak_ad_creative,
 * stak_youtube_thumbnail, stak_story_reel_cover, stak_carousel_social, stak_editorial_text, stak_logo_brand),
 * kept as they work, corrected where they contradicted the references, and completed with the great designers'
 * rules (see guidelines.ts). Returned by get_design_guidelines so an agent needs no skill.
 */

export const AGENCY_RULES = `## Agency rules (from the Stak skills)
Brief and fidelity
- Clear brief or "carte blanche": build at once, no long plan in the chat. Vague brief (only a name): ask 2-3 very short questions in ONE message, ending with "Réponds en 1 ligne (ou dis-moi \\"carte blanche\\" et je choisis tout pour toi)."
- Never invent prices, dates, slogans, reviews, discounts, statistics or contacts that are not in the brief. A missing one becomes a fill-in zone: a text layer with fillIn: true and a visible marker ("[Prix]", "Jusqu'au [date]", "WhatsApp : [numéro]"), listed by render_preview as fill_in_zone. Keep the user's French and Haitian Creole wording; only fix real typos.
- Keep the photos already in the project (or sent by the user) and build around them. Never delete a project unless the user asks.
- Use the brand's real logo (list_projects + get_project), never a fake one.
- Final answer: editor link + export link + one short sentence, unless the user asks for a caption or an explanation.

Sub-niche first (anti-template, blocking)
- Before the first layer, name the EXACT sub-niche (not "Sport" but "Pilates" or "CrossFit") and lock its 3 pillars together: (1) palette and temperature, (2) font pairing and case, (3) composition blueprint with its own bottom anchor.
- Never recycle the same warm palette (beige/cream + brown) or the same "centred title on top + big dark dock at the bottom" across sectors. The dark dock is one option among others (dense promos, high-tech, streetwear, auto, events).
- Sub-niche = decor (90%), logo = accent (10%): the sub-niche sets the background, photo light, type and structure; the logo colours only mark the accent (key word, offer pill, CTA).

Depth in 3 planes
- Back: background tuned to the sub-niche (cold studio, linen/sage, curve/diagonal path, light Swiss grid, blurred decor).
- Middle: structuring type, shapes/arches, homogeneous cards (backdropBlur, auto-layout).
- Front: a cut-out person or product cluster (remove_background), either clearly separated (≥ 24-32 px of air) or a deliberate magazine overlap with the giant title BEHIND the subject.

Photos and icons
- search_stock_photos with 6-8 results and English keywords that give sub-niche + light + angle ("pilates reformer sunlit minimalist interior", "modern matte power bank studio").
- Veto at pass 1: modern and selling look, compatible angles (never flat-lay mixed with front views), clean cut-out, no residual box/halo/fringe, no straight cut edge floating mid-canvas (stick it to the canvas edge, fade it with gradientFade, or replace it).
- Real people for human services (coaching, beauty, health, delivery): never replace a real scene by a dark neon card or an icon diagram.
- Icons only through search_icons + add_icon. No system emoji, no ASCII art.

Multi-product (blocking when several products)
- ONE welded cluster, 15-35% overlap, real z-order: 1 hero product in front (100%) + 2-4 satellites (55-75%) tight behind, separated by image.shadow. Never products scattered in 4 corners.
- The hero is the flagship (phone, console, TV, watch), never a charger or cable. Credible physical scale; never hide a watch face or a phone screen/camera.
- The offer pill or list matches the products actually visible. The cluster sits on the dock/wave crest or a clean ground line (no levitation).

Anchors, pills and micro-typography
- Contact, delivery zones and WhatsApp live in ONE anchor that fits the sub-niche (fine typographic footer, minimal cartouche, frosted glass, wave or dock). With a dock or wave: ≥ 40 px of air under the crest before the first text line.
- Every phone/contact/CTA pill holds on ONE clean line (never a number split on two lines, no broken parenthesis).
- Capital accents (È, É, À, Ô): ≥ 16-20 px of real air above them. Bullets, diamonds and vertical lines inside a frame: ≥ 24-32 px from its border.
- Squint test: half-closed eyes, only 3 clear masses. At most 4 levels of information. No boxes inside boxes.
- Three reading distances: 5 m (one visual shock, sub-niche recognisable), 2 m (promise/range), 50 cm (practical details, contrast ≥ 4.5:1, clean CTA anchor).

AI tics, banned (the linter flags them)
- No decorative bar "—" or "|" before a brand, no "•", "·" or "|" between two labels and no full stop at the end of a headline or label, no gratuitous star "✦", no system emoji, no neon frame, no repeated 1 px rules.
- Never a dark ellipse shape under a cut-out subject: use image.shadow or gradientFade.
- No pure #000000 or #FFFFFF flat background except a bright high-tech showroom. One saturated colour dominates; the rest stays neutral (cold or warm by sub-niche).
- Faces and products look toward the title or CTA (flipX). Same stroke width and corner radius everywhere.
- Accidental tangency (blocking): no subject or object grazing or biting the title letters. Either ≥ 24-32 px of air, or a deliberate magazine overlap with the word 100% readable.
- Never fake Photoshop effects with vectors (torn paper, 3D splashes, smoke, double exposure).

Passes (2 minimum)
- Pass 1: render_preview, read issues[], then check the image zone by zone (sub-niche fit, photo integrity, tangency, cluster, anchors, tics, gaze, fidelity).
- Pass 2+: fix every defect and every code (at least 2 precision fixes), do any final grouping, render_preview again until clean. No mutation after the last render_preview. Then export_design (scale 2; 3 for YouTube thumbnails).
- Name layers from back to front: BG_Base, Title_Back, Subject_Hero, Footer_Anchor.
`;

export const NICHE_MATRIX = `## Sub-niche matrix (palette, type, blueprints; 1 accent colour max)
Sport
- Pilates / Yoga / Wellbeing: linen #F7F4EF or stone #EFECE6, sage #7B7A5D, moss #4F5140, soft ink #2B211D (or powder mauve #CFC6D9, taupe #8D847C). Fine editorial serif + light humanist sans, mixed case. Soft daylight, 35-45% breathing. Blueprints I, H. Off-topic: black, neon, heavy dark dock, aggressive caps.
- Bodybuilding / CrossFit / Boxing / MMA: carbon #0E1012, steel #1C2026, off-white #F2F2F0 + one strong accent (red #D91E2A or orange #F95700). Ultra-bold condensed caps 800-900 + technical sans. Dramatic chiaroscuro. Blueprints D, C, F. Off-topic: pastel, soft beige, delicate serif.
- Running / Football / Outdoor: mineral white #F5F5F2, cobalt #1438B8 (or pitch green #137A4B), ink #111317, acid yellow #E8F038 as accent. Display/condensed (or sport italic) + clean sans. Daylight, frozen motion, subject breaking the frame. Blueprints D, H, F.
Food
- Specialty coffee / Matcha / Artisan bakery: oat cream #F4EDE3, forest green #1E3A2F (or espresso #2B211D), copper #B86B43. Artisan serif or warm geometric + fine sans/mono. Morning light, tactile materials. Blueprints I, H, B. Off-topic: fast-food red/yellow, loud promo badges.
- Fast-food / Street food / Delivery: cream #F6EFE2 or charcoal #141413, ember red #C81E1E, warm yellow #F4B400 (or fresh green #74C000). Extra-bold display + readable sans. Saturated appetite close-ups, bold curves. Blueprints B, A.
- Fine dining / Wine / Pastry: ink #0D0B0A or ivory #F8F5F0, brushed gold #C5A059, bordeaux #5C1624 or emerald #12312B. High-contrast couture serif (open tracking) + discreet fine sans. 40%+ empty space. Blueprints J, C, F. Never a big promo dock.
- Healthy / Juice / Vegan: fresh white #F7F9F4, botanical green #2E7D32, slate #1C241E, citrus #F59E0B touch. Organic modern sans (700 vs 400). High-key light. Blueprints H, B.
Beauty and fashion
- Skincare / Spa / Institute: alabaster #F6F2EC, clay rose #C78781 (or sage #7D8C7D), taupe #8C7A6B, ink brown #1E1715. Elegant editorial serif + airy fine sans. Diffuse light. Blueprints I, F, C. Never a massive dark dock.
- Luxury fashion / Jewellery / Perfume: black #0E0D0C / gallery white #F9F8F6, matte gold #B89758 or bordeaux #6E1423. Massive couture serif + micro-caption sans. Blueprints C, F, J. No loud discount badges.
- Streetwear / Sneakers: concrete #F2F2EE, matte black #111111 + one saturated shock (cobalt #1438B8, red #D91E2A or acid #DDF22E). Massive condensed or tight neo-grotesque 900. Direct flash. Blueprints D, F, H.
Tech
- Electronics / Phones / Gadgets / Starlink (showroom lock): pure white #FFFFFF or cold grey #F4F7FB / #F2F4F8, or matte graphite #12151C, night blue #0B1340, brand accent 10%. Geometric sans 800 vs 400, no serif. 100% cut-out products in one cluster. Blueprints G1, G2, G3. Forbidden: warm beige/cream (#F4F1EA, #EAE0D2), cyber neon dark mode, raw square thumbnails with mismatched backgrounds.
- SaaS / AI / Fintech / Agency: ice white #F6F8FC or slate #0B1120, ink #111827, royal blue #1D4ED8 / indigo #4F46E5 or emerald #10B981. Neo-grotesque/geometric sans 800 vs 400. Real expressive human + light grid or backdropBlur. Blueprints H, A, E. Off-topic: icon flowcharts, neon black.
Events
- Concert / Club / Festival: charcoal #121214 (or night indigo #0D1B2A), cream #F3EDE2, vermilion #E8501A or petrol #0D4F6B. Condensed display + technical sans for date/place. Blueprints D, F, C.
- Traditional ceremony / Vodou / Patron feast: deep red #6B1118, bright gold #F2B705, cream #FFF8EC. Noble serif + very readable bold sans. Blueprints C, D (1080x1350 for multi-day).
- Conference / Summit / Masterclass: mineral white #F8FAFC, navy #0F172A + one bright accent (blue #2563EB or coral #EA580C). Structured Swiss sans 800 vs 400. Blueprints H, A.
Real estate, B2B, trades, health
- Luxury real estate / Architecture: warm linen #F4F0E8, ink #141312, taupe #8B7E74, brushed brass #B6955E (or moss #2D3B32). Refined architectural serif + light geometric sans. Full-frame golden light, 35%+ breathing. Blueprints J, I, H. Never a big dark dock.
  Type systems: Editorial Prestige (Playfair Display 700/900 or DM Serif Display + Inter; mixed-case titles, line height 0.95-1.05, spaced caps kickers); Contemporary Urban (Montserrat 400/700/800 or Poppins alone, hierarchy by weight and size); Architectural Monumental (Cinzel 700 + Inter 400, short all-caps titles, never paragraphs).
- Residential / Local agency: off-white #F7F8FA, navy #13294B (or forest #1B4332), copper #C87D32. Structured modern sans 800 vs 400. Blueprints H, F, B.
- Finance / Legal / Consulting / B2B: pearl grey #F4F6F8, petrol #0F3D4C (or navy #0F233C), teal #0D9488 or muted amber #B87333. Statutory serif or rigorous neo-grotesque + clean sans. Blueprints H, A.
- Auto / Moto / Paint / Mechanics / Construction: anthracite #16181D, titanium #E5E7EB + one strong accent (yellow #F5B700, red #D62828 or orange #EA580C). Heavy industrial condensed + technical sans. Blueprints B, D, J.
- Freelance / Designer / Coaching / Training: blurred portfolio + white #FFFFFF + red/amber accent, or stone #EFECE6 + ink #0F233C + amber #C97A18. Massive statutory sans + readable sans. Blueprints E, A, H.
- Clinic / Dentist / Pharmacy: ice white #F8FBFC, medical teal #0E7490 (or clinic green #15803D), soft coral touch. Ultra-readable humanist sans 700 vs 400. Real smiling practitioner. Blueprints A, H, I. Never an anxious black background. Therapy / Nutrition: cream #F6F3EC + sage #6B8E78, soft serif + sans.
These hex codes are starting points: Albers reminds that a colour changes with its neighbours, so check contrast on render_preview and adapt to the brand logo (extract_palette).
`;

export const BLUEPRINTS = `## 12 composition blueprints (pick ONE recommended for the sub-niche, never the same by habit)
- A. Curve base + human: light background with a very light grid, big colour curve/dome at the bottom (shape path), cut-out person anchored on the curve, auto-layout service bar, phone pill at the bottom.
- B. Curve/diagonal split with product: S-curve or clean diagonal (path), massive cut-out dish/drink/vehicle/rider overlapping the split, two-tone price cards or 3 circular thumbnails (mask circle).
- C. Magazine, title behind subject: saturated monochrome or editorial background, giant title BEHIND the cut-out portrait (deliberate overlap), micro-info aligned on the margins.
- D. Dynamic streetwear/event/sport: 3 tinted photo columns behind a colour cut-out subject + clean date/place blocks at the bottom, or a vivid diagonal band crossed by the subject.
- E. Visual proof freelance/coaching: blurred work grid behind (filters.blur), sharp centred portrait, massive two-tone 2-line title (spans) at the bottom, ultra-readable white WhatsApp box.
- F. Lookbook grid / cinema split: cold plain or black background with geometric crops and thin white rules, or 5 vertical bands (colour centre, dark duotone sides), or an editorial diptych/triptych.
- G1. High-tech fan + wave dock: white or cold studio grey background, two-tone title (spans), segmented pill matching the products, 4-5 flagship cut-outs overlapped 15-35% in a fan on a colour wave (≥ 40 px under the crest).
- G2. High-tech macro edge + catalogue cluster: huge cut-out phone cropped on the left edge, bold title + 3-4 auto-layout bullets on the right, dark wave bottom-left (contact), compact flagship cluster bottom-right.
- G3. High-tech model + orbiting products: bright blue-white studio, giant title behind a dynamic cut-out person, 4-6 gadgets in a tight orbit, dark dock with rounded top corners at the bottom.
- H. Asymmetric Swiss grid (no dock): mineral/light or structured monochrome background, title flush left on a strict grid, sharp photo offset or bleeding off one edge, info/CTA block on the same column. (SaaS, B2B, conference, coffee, running, health, Pilates.)
- I. Airy editorial / organic arch (no dock): linen/chalk/alabaster, 35-45% empty, photo in an arch (mask_image) or tall asymmetric block, mixed-case title ≥ 28 px from it, fine typographic footer on the light background. (Pilates, yoga, spa, coffee, therapy, luxury real estate.)
- J. Full-frame photo + minimal cartouche / frosted glass: full-bleed atmosphere or architecture photo, title in the calm zone from analyze_image (or a subtle gradientFade), one cartouche or backdropBlur glass in a corner for CTA/contact. (Luxury real estate, fine dining, architecture, premium auto.)
Scale reference (1080 wide): margins ≥ 64-72 px, main title 76-170 px (line height 0.90-1.08), subtitle 24-34 px (1.30-1.45), body ≥ 28 px; with a dock or wave: 150-220 px high and ≥ 40 px under the crest.
`;

export const KIND_PLAYBOOKS: Record<string, string> = {
  flyer: `## Flyers and posters
- Readable in 2 seconds, like a big studio's work, faithful to the exact sub-niche codes (matrix above), never a recycled AI template.
- High-tech showroom lock: white/cold grey/graphite background, zero beige, 100% cut-out products in one cluster.
- No repetition between subtitle and the products already shown. Contact in the sub-niche anchor, phone pill on one line.
- Never small text directly on a busy interior photo: plain panel or cartouche, contrast ≥ 4.5:1. One single clear call to action.
- Print (flyer_a5): background to the canvas edge (bleed), photos at 300 dpi, strokes ≥ 2 px (0.5 pt).`,
  ad: `## Ads (Facebook / Instagram paid social)
- Stop the scroll in 0.8 s. Order: Hook (benefit, not the brand name, 3-7 words, 72-120 px, key word or price in accent via spans) → visual proof (real cut-out product, expressive person, comparison, verified review) → ONE high-contrast CTA on one line (auto-layout row, Iconify icon + text, e.g. "Commander sur WhatsApp").
- Feed test at 15%: secondary text 26-34 px minimum, no sentence longer than 2 lines.
- Six architectures, pick one: AD-1 Us vs Them (2 auto-layout columns, mdi:close-circle vs mdi:check-circle); AD-2 Before/After (2 sharp photos, AVANT/APRÈS badges, result title, CTA dock); AD-3 Hero product + 3 callouts (product 55-65% of height, 3 short icon badges not covering it); AD-4 Social proof (photo with gradientFade + one review card, solid or backdropBlur, 5 Iconify stars, 1-2 line quote, CTA dock); AD-5 Direct offer (massive two-tone offer title, hero in the centre, price badge, full-width CTA dock); AD-6 Problem → Solution / shock figure (84-140 px figure or pain question, solution cut-out, one proof line, CTA button).
- Never invent reviews, discounts (-50%) or statistics. Studio white/cold/graphite for tech, SaaS, delivery, hardware; warm and organic for food and beauty. Export scale 2.`,
  thumbnail: `## YouTube thumbnails (1280x720)
- Photo lock: at least one real photo layer (search_stock_photos → import_image → remove_background or full frame). Shapes + text + icons only = failure. No abstract PowerPoint diagrams (crossed icons + arrow + "0 €" card + star, magic wand, generic robot, light bulb).
- Subject (expressive person, or a stylised mannequin/silhouette for faceless channels) on 65-75% of the height. 0 to 4 words that complete the video title, never repeat it. Main text 110-220 px, line height 0.90-1.02, checked with measure_text. One saturated colour max.
- Bottom-right duration badge 100% clear. Subject well lit (filters brightness/contrast 1.15-1.35), never a muddy dark thumbnail; gradientFade only behind the text, never on the face. Subject looks toward the text (flipX).
- Five CTR architectures, pick one: YT-1 giant title behind the subject (1-2 words 160-220 px, darkened/blurred decor, blur 5-8); YT-2 KPI proof / before→after (expressive portrait + 1-2 clean white cards with big black figures); YT-3 AI/tech hook + highlighted block (subject left on clean dark graphite, 2-line title right with ONE highlighted line, a path curve carrying 3 real tool icons); YT-4 curiosity & comparison (white grid + rising curve + one blurred word, or a surprised subject holding 2 colour blocks linked by a dotted arrow); YT-5 pure scene (full-frame contrasted photo + strong reaction, 0-2 words in a clear corner).
- Niches: tech/AI/productivity → YT-3, YT-2, YT-1; business/finance/crypto → YT-2, YT-4, YT-1; documentary/history/sport → YT-5, YT-1; entertainment/gaming/vlogs → YT-5, YT-1, YT-4; lifestyle/cooking/travel/beauty → YT-5, YT-1.
- Glance test: at 15% on YouTube's black background, subject, emotion and hook read in 0.5 s. Export scale 3 (3840 px) if possible, never under 1280 px wide.`,
  story: `## Stories, Reels and TikTok covers (1080x1920)
- get_safe_zones right after create_project. Nothing important at the top (y 0-250: progress bar, avatar), at the bottom (y 1580-1920: reply field, caption) or on the right rail (x ≥ 920 on Reels/TikTok).
- Reel/TikTok cover double crop: the profile grid shows only the centre (4:5 or 1:1), so the main title + face/product go in y 360-1560 (ideally 420-1500).
- Hook in 1 second: title 3-7 words, 76-130 px, line height 0.92-1.05, at most 3 levels (hook, visual/proof, action). Half the text of a flyer.
- CTA (WhatsApp) above y 1560, never at y > 1650.
- Five blueprints: SR-1 cover (full-height photo with dark gradientFade or colour studio, centred cut-out, 2-3 line title in y 460-1440); SR-2 promo/new arrivals (two-tone title at y ≥ 260, hero or welded cluster of 2-4 products, CTA pill at y 1440-1550); SR-3 editorial/event (giant condensed title behind the portrait, minimal date/place block in the lower safe zone); SR-4 interactive/behind the scenes (sharp or blurred photo, one contrast card, a calm zone left for native stickers); SR-5 WhatsApp Business status (3 masses: logo + short promise on top, product in the centre, price/city/contact pill just above y 1560).
- Export png scale 2.`,
  carousel: `## Carousels (Instagram/LinkedIn 1080x1350, TikTok 1080x1920)
- Lock the design system before slide 1 and keep it on 100% of slides: same format, palette (1 background + 1 ink + 1 accent), 1-2 fonts with the same size per level (title, body, tag, number), same margins (≥ 72 px) and same fixed frame (brand top-left, counter top-right, discreet swipe arrow bottom-right with lucide:arrow-right or mdi:arrow-right).
- Counter without slash (Max's rule): "01 of 06", not "01/06".
- 1 slide = 1 idea. Cover: 4-8 words, 60-118 px, no paragraph, one strong photo (no collage), promise without the answer. Inner slides: title 40-72 px + 20-35 words of body at 28-38 px (line height 1.35-1.45) + one visual anchor (big step number, cut-out photo, comparison card, icon). Labels/counters 20-26 px. Under 28 px is unreadable on mobile: cut text rather than shrink it. Last slide: very airy, one clear action (save, share, comment, WhatsApp) + brand signature.
- Slide 2 hooks at once (first concrete tip, figure or strong fact). Vary the inner layouts slightly (text top/visual bottom, giant number left/text right, centred contrast card) while keeping the frame.
- Panoramic carousel: shapes and images may cross the 1080 px cut, never a word.
- Four styles: CS-1 minimalist editorial (light paper #F6F8FC or #F4F1EA, dark ink #0B1340 or #141413, one bright accent, big step numbers); CS-2 dark authority (matte graphite #12151C, never pure black or neon, off-white text #F5F7FA, raised cards #1B202C without glowing borders); CS-3 visual & products (one product or scene per slide, same brand band and bottom dock); CS-4 storytelling / case study (Fact → Mistake → Method → Result, last slide CTA).
- Vague subject: propose a 5-slide mini-plan in 5 lines or ask for "carte blanche" before creating 5 projects. Name projects "[Name] - Slide 01". Export each slide png scale 2.`,
  editorial: `## Text visuals, quotes, announcements and typographic polish
- Typography IS the visual: no forced stock photo when the message stands alone. Impact comes from 35-50% calm space, weight contrast (800/900 vs 400), the accent colour on 1-3 key words and a clean architecture (one card or a Swiss grid). In polish mode on an existing project, keep the photo, decor and structure; only refine type, alignment, inner margins.
- Copy check (French and Haitian Creole, blocking): no involuntary repeated strong word between title and body, no typos or broken punctuation, never "correct" the client's deliberate Creole wording, no orphan word on the last line.
- Mobile density: note/announcement 30-65 words, body 30-38 px, line height 1.40-1.55; quote/mindset 8-25 words, main text 52-88 px, line height 1.15-1.30; practical info/checklist 3-5 short points at 28-34 px, each with a real Iconify icon.
- Noble plain backgrounds: cold studio white (#F4F7FB, #FFFFFF), warm cream paper (#F6F2EA), night blue (#0B1340) or matte graphite (#12151C). No neon black, fluo glows, glowing frames or emojis.
- Centre short texts (2-4 lines); align longer texts and lists flush left. One clean card is enough, no grey sub-boxes inside a white card.
- Five blueprints: TX-1 official note card (light studio background, thin brand-colour rule on top, big white rounded card radius 28-36 with a very soft shadow, discreet badge, logo, 2-line two-tone title, airy paragraph, signature, full-width dark contact dock); TX-2 editorial quote (rich plain background, 56-86 px text with 1-3 accent words, signature on the margin); TX-3 thought/tweet card (centred card, compact header with monogram + name + @handle, 36-44 px flush-left message, discreet date); TX-4 practical info/hours/checklist (badge + short title, 3-5 lines separated by air, each anchored by a consistent icon, contact dock); TX-5 Swiss typographic manifesto (no card, massive flush-left type 88-136 px, line height 0.92-1.04, strong contrast on the key line, margins ≥ 80 px, minimal signature).
- measure_text before placing text blocks. Default formats: instagram_portrait for WhatsApp/Instagram, instagram_post for quotes/LinkedIn.`,
  logo: `## Logos, avatars and banners (Paul Rand, Sagi Haviv, Pentagram school)
- Pure logo: transparent canvas (background {type:"solid", color:"rgba(0, 0, 0, 0)"}), no hidden opaque rectangle. Inner cuts are real transparent voids (fillRule evenodd, fill null for open paths, a real gap, or group clip), never a white/grey "patch" shape.
- Visible on light AND dark backgrounds: no 100% pure white or pure black as the main version (unless a monochrome variant is asked). Calibrated self-standing tints: champagne gold #C5A059, vermilion #E13223, cobalt #2563EB, terracotta #C85A32, emerald #15803D, petrol #1E6091, steel grey #52606D, or a closed self-contrasted emblem.
- ONE graphic idea per brand (2-4 paths, except crests/mascots), redrawable from memory after 3 seconds (napkin rule), never a clone: organic ligature, negative-space cut, continuous monoline ribbon, or a tense abstract symbol. No symbol + star + frame stacks, no inner blurred shadows faking interlacing, no plastic fluo gradients, textures or photos (unless glass/3D is asked).
- Constant structural voids, strong wordmark contrast (opposite weights in one font, wide caps tracking 0.14-0.28 em, or a compact stacked block), 1-2 tints max, same stroke unit, overshoot round/pointed shapes by 2-3%, optical centring, no accidental 2-4 px tangency. A symbol alone fills 52-65% of the 1000x1000 canvas with ≥ 15% margin (~150 px) for circular crops. Must stay legible at 64 px and at 15%.
- Paths: draw on the 0 0 100 100 grid; never a purely horizontal or vertical path (empty box): use rect or line. lineJoin "miter" for sharp crests, "round" for flowing monolines.
- Sectors: apps/AI/tech/fintech/holding → tense abstract symbol or monoline ribbon; clubs/football/academies → multi-compartment crest (group clip + crown/monogram of the same weight); gaming/esport → mascot shield (miter joins, game-icons, massive title with strokes/extrude); studios/fashion/luxury/shops → ligature wordmark, negative-space cut or circular seal (curve). Avatars, app icons and banners get a background only when asked; reuse an existing logo's colours with extract_palette.
- Finish: group everything as Logo_Main (no clip unless the first layer is a crest mask), check the transparent background, final render_preview after the grouping, export png scale 2.`,
};

/** Which playbook a format preset gets by default. */
export const KIND_BY_FORMAT: Record<string, string> = {
  youtube_thumbnail: 'thumbnail',
  story: 'story',
  tiktok_cover: 'story',
  carousel: 'carousel',
  flyer_a5: 'flyer',
  flyer_a4: 'flyer',
  whatsapp_status: 'story',
  poster: 'poster',
  pinterest_pin: 'flyer',
  instagram_post: 'flyer',
  instagram_portrait: 'flyer',
  facebook_cover: 'flyer',
  linkedin_post: 'editorial',
  x_post: 'editorial',
  logo: 'logo',
};
