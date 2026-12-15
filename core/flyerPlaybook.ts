/**
 * Research-backed flyer context served by the MCP server.
 *
 * Stak has no integrated AI: external agents read this context through
 * get_design_guidelines(kind="flyer", ...) and then pilot the editor.
 * The rules below distil web research checked on 2026-12-15 across poster
 * principles, commercial flyer patterns, Haiti/Caribbean/Africa local codes,
 * international design traditions, regional markets and print/digital specs.
 * They are decision rules, not designs to copy.
 */

export const FLYER_OBJECTIVES = [
  'promo',
  'event',
  'menu',
  'recruitment',
  'announcement',
  'opening',
  'product',
  'service',
  'training',
  'real_estate',
] as const;

export const FLYER_CHANNELS = ['print', 'poster', 'whatsapp', 'instagram', 'facebook'] as const;
export const FLYER_DENSITIES = ['minimal', 'standard', 'dense'] as const;
export const FLYER_MARKET_LEVELS = ['mass_promo', 'premium', 'luxury', 'youth_street', 'corporate'] as const;
export const FLYER_DIRECTIONS = ['ltr', 'rtl'] as const;

export type FlyerObjective = (typeof FLYER_OBJECTIVES)[number];
export type FlyerChannel = (typeof FLYER_CHANNELS)[number];
export type FlyerDensity = (typeof FLYER_DENSITIES)[number];
export type FlyerMarketLevel = (typeof FLYER_MARKET_LEVELS)[number];
export type FlyerDirection = (typeof FLYER_DIRECTIONS)[number];

export interface FlyerContextOptions {
  objective?: FlyerObjective;
  channel?: FlyerChannel;
  density?: FlyerDensity;
  market_level?: FlyerMarketLevel;
  region?: string;
  country?: string;
  city?: string;
  language?: string;
  direction?: FlyerDirection;
  platform?: string;
  payment?: string;
  cultural_moment?: string;
}

const OBJECTIVE_PLAYBOOKS: Record<FlyerObjective, string> = {
  promo: `### Objective: promo
Use for discounts, sales, bundles, limited offers and shop promotions.
- First read: the saving or the product name, whichever is stronger. A giant percentage is allowed only when it is the real offer.
- Image: product or customer using the product, cut out or full bleed. Multi-products form one welded cluster, hero product in front, satellites behind, never islands in four corners.
- Key detail: old price and new price together, or the exact bundle. Never show a discount without the condition that makes it true.
- Practical block: dates, store, delivery zone, stock limit only if supplied.
- Action: WhatsApp or visit, in one anchor. Phone pill on one line.
- Avoid: five badges, repeated percentage, subtitle repeating the title, price smaller than decorative text.`,
  event: `### Objective: event
Use for concert, party, church event, conference, festival, ceremony, match, masterclass.
- First read: event name or artist name. Date is second, place third.
- Image: artist, speaker, venue or ceremony subject as one dominant mass. Title behind a cut-out subject is allowed when the word stays fully readable.
- Key detail: day, date, time in one grouped block. Never scatter date, time and place in three corners.
- Practical block: address, ticket price, reservation contact, dress code only if supplied.
- Action: reserve, buy ticket, scan QR or call.
- Avoid: corporate layout for a night event, tiny date under a huge decoration, fake lineup, invented ticket price.`,
  menu: `### Objective: menu
Use for restaurant menu, café offer, lunch formula, dish of the day, price list.
- First read: dish name or formula name. Appetite comes before explanation.
- Image: one hero dish, close, warm light, real texture. Secondary dishes only in a clean grid with the same angle and light.
- Key detail: price next to the dish or formula, aligned in a column. Prices must be scannable.
- Practical block: opening hours, address, delivery, WhatsApp order.
- Action: order on WhatsApp or come today.
- Avoid: long ingredient paragraphs, five fonts, price hidden in a badge far from the dish, cold stock photo for warm food.`,
  recruitment: `### Objective: recruitment
Use for job offer, hiring, internship, sales agent, teacher, driver, technician.
- First read: exact job title. The candidate must know in one second if it concerns them.
- Image: real worker, workplace or team member, credible and human. No handshake cliché, no pointing at a laptop.
- Key detail: salary or concrete advantage near the top when supplied, location, contract type, shift, deadline or number of positions.
- Practical block: three requirements maximum on the flyer. Full description belongs in the message or form.
- Action: send CV to email, WhatsApp or QR form. One route only.
- Avoid: invented salary, long mission list, generic office photo, company logo bigger than the job title.`,
  announcement: `### Objective: announcement
Use for notice, schedule change, closure, new service, public information.
- First read: what changed. Write the fact, not a slogan.
- Image: only if it clarifies. A typographic flyer is often stronger.
- Key detail: date or period affected.
- Practical block: who is concerned, where, what to do next.
- Action: contact or visit if needed.
- Avoid: decorative stock, hollow formulas, exclamation marks, burying the date.`,
  opening: `### Objective: opening
Use for new shop, restaurant, salon, school, clinic, agency, branch.
- First read: business name and what it sells. A beautiful name without the activity fails.
- Image: storefront, interior, owner, product or service in action.
- Key detail: opening date or opening offer.
- Practical block: address, hours, phone, WhatsApp.
- Action: come, book, order or scan location.
- Avoid: ribbon clichés, confetti everywhere, address smaller than decoration, opening offer without dates.`,
  product: `### Objective: product
Use for one product launch, phone, gadget, appliance, beauty product, food product.
- First read: product name or main benefit in concrete words.
- Image: hero product large, clean cut-out, correct ratio, no residual rectangle, no hard straight cut floating in the canvas.
- Key detail: price, capacity, model, warranty or delivery only when supplied and decision-changing.
- Practical block: shop, delivery zone, payment option if supplied.
- Action: WhatsApp order, visit or scan.
- Avoid: accessory as hero, unreadable screen, stretched photo, feature list copied from a catalogue.`,
  service: `### Objective: service
Use for repair, delivery, cleaning, beauty service, coaching, design, installation, Starlink, transport.
- First read: service and result. Say what the client gets, not how passionate the business is.
- Image: person doing the service, before/after only when honest and supplied, tools or result.
- Key detail: starting price, zone served, delay or guarantee if supplied.
- Practical block: booking hours, address or service area.
- Action: book on WhatsApp or call.
- Avoid: icon diagram instead of a real scene, fake before/after, invented guarantee, contact split across the flyer.`,
  training: `### Objective: training
Use for course, school, workshop, certification, language class, computer training.
- First read: skill or diploma promised, in concrete words, for the exact audience.
- Image: teacher, students, classroom or tool of the trade. Faces must look real and local to the audience when possible. Consent matters for minors in photos.
- Key detail: start date, duration, price, schedule or registration deadline.
- Practical block: place or online, level required, fees near the training promise.
- Action: register by WhatsApp, form or visit.
- Avoid: graduation cliché for every course, programme list in tiny text, invented certificate, price without duration.`,
  real_estate: `### Objective: real_estate
Use for house, apartment, land, hotel, rental, agency listing.
- First read: place or property type, then price or key spec. What, where, how much, who to contact in three seconds.
- Image: one strong architecture or interior photo. No collage of small views unless the layout is a strict grid.
- Key detail: price, rooms, surface, location. Align specs, do not scatter them.
- Practical block: visit contact, agency, availability if supplied.
- Action: call or WhatsApp for a visit.
- Avoid: small text on a busy interior photo, marine and gold cliché for every property, cropped logo, invented surface or price.`,
};

const CHANNEL_RULES: Record<FlyerChannel, string> = {
  print: `### Channel: print
- Bleed 3 mm on every side. Safe margin 5 mm inside trim for A5/A4, 10 mm for posters.
- A5 trim 148x210 mm, file with bleed 154x216 mm. A4 trim 210x297 mm, file with bleed 216x303 mm.
- A5/A4 images 300 ppi at final size. A3-A0 posters 150 ppi minimum, 300 ppi for fine detail.
- Final print colour CMYK with printer profile; screen export sRGB. Small black text 100% K only. Lines at least 0.25 pt.
- Practical type: body/practical info 9-11 pt, price/date/place/phone 12-16 pt, A5 headline 32-56 pt, A4 headline 40-80 pt.
- QR symbol at least 30x30 mm on a hand flyer, four-module quiet zone, error correction M default, Q/H for outdoor or rough handling. Test-scan the printed proof.`,
  poster: `### Channel: poster
- Title, date and place readable from 3 metres. Practical details grouped at the bottom. One main offer only.
- Comfortable font size in points is about 26 times viewing distance in metres: a title for 3 m needs about 80 pt or larger.
- Bleed 3 mm, safe margin 10 mm, images 150 ppi minimum at full size and 300 ppi for fine detail.
- QR minimum symbol width is about scanning distance divided by 10, plus the four-module quiet zone.`,
  whatsapp: `### Channel: whatsapp
- One offer, big title, contact above the reply field. Status canvas 1080x1920; keep essential content in y 250-1520 and side margins at least 64 px.
- Four mobile masses: hook, proof image, price/date/place, WhatsApp/QR. Number large, on one line.
- The flyer must remain readable after forwarding and compression. Light files matter when data is slow.
- Instagram discovers, WhatsApp closes: catalogue flyers need real photo, price, size/material, delivery, return and country payment when supplied.`,
  instagram: `### Channel: instagram
- Feed flyer default 4:5, 1080x1350 or 1440x1800. Hook in the top third, image proof in the middle, action anchor at the bottom.
- Keep faces, words, logos and price inside the centred 3:4 profile-grid safe area; side margins 64-72 px minimum on a 1080-wide canvas.
- Digital type on 1080-wide canvas: practical info at least 28 px, date/place/price/phone at least 32 px, subtitle at least 36 px, headline at least 64 px.
- Thumbnail test at 360, 220 and 168 px wide. Hook, image and price/date survive at 360; hook and image survive at 220.`,
  facebook: `### Channel: facebook
- Use 4:5 for a portrait flyer. Central content must survive side and placement crops.
- Fewer words, stronger image, contact impossible to miss. Do not put essential text in extreme bottom or side edges.
- For very small placements, simplify: hook and hero image only, practical details at full size.`,
};

const DENSITY_RULES: Record<FlyerDensity, string> = {
  minimal: `### Density: minimal
Luxury, fine dining, skincare, real estate, gallery, premium service. One image, one title, one detail, one contact. At least 35 percent calm space.`,
  standard: `### Density: standard
Most local businesses. Title, image, offer, three practical details maximum, contact anchor.`,
  dense: `### Density: dense
Supermarket, market, menu, catalogue, multi-product promo, school fees, event programme, hairstyle catalogue. Density is allowed only with a strict grid, repeated alignment and one dominant offer. Dense never means messy.`,
};

const MARKET_RULES: Record<FlyerMarketLevel, string> = {
  mass_promo: `### Market level: mass_promo
Offer or price hero, hierarchy about 60/25/15, deadline visible, old price only if real, medium to high density but controlled. Reject luxury silence when the job is urgent sale.`,
  premium: `### Market level: premium
One hero product, controlled light, calm price without aggressive strikethrough, limited palette, large margins, no red sale badge. Reject catalogue clutter.`,
  luxury: `### Market level: luxury
Silence, active empty space, high-contrast serif or widely tracked sans, price absent, discreet or on request, material and space as proof. Reject glitter, countdown, stickers and automatic black plus gold.`,
  youth_street: `### Market level: youth_street
Product in movement, massive type behind subject, drop date level two, shock colour, composed density. Reject corporate calm and fake limited edition.`,
  corporate: `### Market level: corporate
Who it is for, result, proof. Real screenshot or real person, tabular numbers, fees/rates visible when decision-changing, planned trust block. Reject blue-violet gradient, 3D coins, fake dashboard and placeholder logos.`,
};

const UNIVERSAL = `## Flyer Playbook: choose the job before the layout
A flyer is not a poster with more text. It is one offer, one audience, one action. Before placing the first layer, decide objective, exact sub-niche, channel, density, market level, region/language and action. If the job cannot be stated in one sentence, layout must not start.
- If the brief does not give a price, date, place or contact, do not invent it. Use a fill-in zone only when the client must complete it later. If objective or activity is unclear, ask two or three short questions or offer carte blanche.
- Reading order: 1 hook (offer, event, product or promise), 2 proof image (real product, place, person, dish, room or artist), 3 key detail (price, date, discount, menu line, job title, opening date, benefit), 4 practical block (place, time, address, delivery zone, decision-changing conditions), 5 action anchor (phone, WhatsApp, QR, address or registration, grouped in one clean anchor).
- Three reading distances maximum: dominant hook or image, qualifying detail, action anchor. A flyer with seven equal blocks has no hierarchy.
- Logo does not open the flyer. Offer, product, date, job, dish, property or result opens it.
- Group facts by decision: price near product, date near place, salary near job, fees near training, contact near CTA. Price becomes the headline only when price is the offer; otherwise it is a strong qualifying detail near the offer, often around one third of headline scale.
- One strong proof image beats a collage. Multi-products become one welded cluster with 15-35 percent overlap or a strict grid.
- Typography: two families maximum. Facts in a clean sans. Never decorative script for date, price or contact. Title scale jumps three to five times practical text.
- Colour by role: background, ink, accent, alert/price if needed. Normal text contrast at least 4.5:1, large text at least 3:1, measured on real pixels.
- Composition: pick one blueprint recommended for the niche, never the same architecture by habit. Three visual masses maximum in the squint test. Subject and title keep 24-32 px clear air on a 1080 base, or use a frank magazine overlap with the title behind the cut-out subject.
- Photo: prefer the client photo. Stock keywords include niche, light and angle. Cut-outs complete and clean, no halo, ghost rectangle or straight cut floating in the canvas. Faces and products look toward title or action. Never small text on a busy photo: calm zone, panel, cartouche or frosted glass.
- Reject average AI defaults: purple-blue gradient, identical cards, centred hero without niche reason, decorative icons, nested boxes, repeated hairlines, bullet separators, free stars, emoji icons, hollow copy, default font without justification.
- Reference judgement, never copying: Swiss event poster for grid discipline; street-food promo for appetite and price near dish; luxury property for silence and scale; tech showroom for cold precision and clustered cut-outs; konpa night poster for condensed rhythm with date/place band; café editorial for craft and calm; market promo for energy, local voice and exact client wording.`;

const LOCAL_INTERNATIONAL = `## Local and international codes
Local context makes the flyer trusted and actionable. International context makes it credible across markets, premium levels and cultures.
- Haiti/Caribbean/Africa local strength is not random colour: fast visibility, effortless understanding, proof the offer is real, immediate contact. Prepare separate feed 1080x1350, WhatsApp Status 1080x1920 and A4 print formats when needed.
- Respect client language. Haitian Creole is daily language; French is more formal, school, administrative and written. Use separate Creole/French/English versions by audience instead of mixing everything. Keep the client's exact Creole wording.
- Concrete trust: real product, real place, neighbourhood landmark, price in gourdes when relevant, payment/pickup/delivery only if supplied. WhatsApp often the main action, number large on one line.
- Colour frank but organised: one dominant, one accent, one reading neutral. Density only when it helps choice: hairstyles, menu, products, prices.
- Reject imported templates: foreign stock photo, empty English, tiny contact, no price, cultural motifs pasted as decoration. Drapo vodou and religious symbols carry meaning; never generic decoration. Tap-tap lesson: rich colour works when finish is clean. West African salon lesson: catalogue density works when styles are named or numbered in a strict grid.
- Europe/Japan traditions: Swiss for modular grid and controlled asymmetry (conference, SaaS, finance, training, B2B); Bauhaus for function and elementary shapes with a role (school, culture, architecture); Dutch for repeatable systems and typography as image (festival, museum, series); Japanese for one dominant sign and charged empty space (culture, beauty, premium); French editorial/luxury for one subject and one strong word with generous margins; German precision for complete systems and tabular numbers (tech, repair, auto, health, finance); Scandinavian for warm function, honest material and natural light (home, café, wellbeing, children, textile).
- Regional rules: Latin America separates Portuguese Brazil from Spanish markets, Instagram showcase and WhatsApp counter, local payment only when confirmed. Middle East/Arabic RTL is a redesign, not a mirror: title right, CTA often bottom-left, balanced bilingual hierarchy, symbols with restraint, Ramadan values over aggressive urgency. South Asia: WhatsApp catalogue, visible price, COD/UPI/delivery/return as trust, regional languages, precise festivals without mixing religious symbols. Southeast Asia: feed/live showcase, TikTok Shop/Shopee/Lazada, creator, live time, voucher, delivery, official platform, strong country differences. East Asia: do not export Instagram/WhatsApp assumptions; covers read in dense grids, claims precise without superlatives. African and Caribbean diasporas: precise national/cultural identity, authentic representation, WhatsApp family/church/school forwarding, readable after compression.`;

const CHECKLIST = `## Final flyer checklist
Before export, answer yes to every line:
- Objective, niche, channel, density, market level, region/language/direction and action were decided before layout.
- Hook readable in two seconds and in thumbnail. Image proves the hook and belongs to the exact sub-niche.
- Price, date, place and contact grouped by decision, not scattered. No invented price, date, slogan, guarantee, logo, payment or contact.
- No collision, clipped text, residual photo border, accidental tangency or unsafe zone. Contrast at least 4.5:1 for practical text.
- Phone pill on one line, accents clear, margins respected. No AI tics: decorative bars, separators, nested boxes, identical cards, hollow copy.
- Market level matches price treatment: mass promo loud, premium calm, luxury silent, youth/street energetic, corporate proof-led.
- Platform habit, payment, delivery, return and trust proof match the market and were supplied. Cultural or religious symbols precise, respectful and necessary.
- Export format matches channel: print PDF with bleed for print, clean PNG for WhatsApp and social. QR quiet zone four modules and test-scanned when printed.
If one line fails, fix the design or the context. Do not export and hope.
Sources checked 2026-12-15 include Vignelli, Tschichold, Cooper Hewitt Swiss Style, Saul Bass, Paul Rand, W3C WCAG, OneCraft flyer/price-placement research, sector flyer guides, Haiti WhatsApp event-flyer guidance, tap-tap and West African sign/catalogue references, DENSO WAVE QR guidance, print artwork guidance and Meta/WhatsApp/Instagram format guidance.`;

function selectedContext(options: FlyerContextOptions): string {
  const facts = [
    options.region && `region=${options.region}`,
    options.country && `country=${options.country}`,
    options.city && `city=${options.city}`,
    options.language && `language=${options.language}`,
    options.direction && `direction=${options.direction}`,
    options.platform && `platform=${options.platform}`,
    options.payment && `payment=${options.payment}`,
    options.cultural_moment && `cultural_moment=${options.cultural_moment}`,
  ].filter(Boolean);
  if (!facts.length) return '';
  return `## Selected flyer context
${facts.join(', ')}.
Apply these facts literally: language and direction drive reading order and alignment; platform drives safe zones and action; payment, delivery, return and trust proof appear only when supplied or confirmed for that market; cultural moment must be precise and respectful, never a decorative stereotype.`;
}

/**
 * Flyer context for get_design_guidelines(kind="flyer").
 * With no filters it returns the universal playbook plus indexes; with filters
 * it returns the selected objective/channel/density/market sections.
 */
export function flyerContextFor(options: FlyerContextOptions = {}): string {
  const parts = [UNIVERSAL];
  if (options.objective) parts.push(OBJECTIVE_PLAYBOOKS[options.objective]);
  else {
    parts.push(`## Objective index
Pass objective to get_design_guidelines for the full playbook of one job: ${FLYER_OBJECTIVES.join(', ')}. Choose the objective before layout; do not mix playbooks.`);
  }
  if (options.channel) parts.push(CHANNEL_RULES[options.channel]);
  else parts.push(`## Channel index\nPass channel for exact specs: ${FLYER_CHANNELS.join(', ')}. Print needs bleed and CMYK; WhatsApp needs reply-field safety and forwarding readability; Instagram/Facebook need crop and thumbnail safety.`);
  if (options.density) parts.push(DENSITY_RULES[options.density]);
  else parts.push(`## Density index\nPass density: ${FLYER_DENSITIES.join(', ')}. Low density by default; dense only with strict grid.`);
  if (options.market_level) parts.push(MARKET_RULES[options.market_level]);
  else parts.push(`## Market level index\nPass market_level: ${FLYER_MARKET_LEVELS.join(', ')}. Market level decides price treatment, density, whitespace and urgency.`);
  const selected = selectedContext(options);
  if (selected) parts.push(selected);
  parts.push(LOCAL_INTERNATIONAL, CHECKLIST);
  return parts.join('\n\n');
}
