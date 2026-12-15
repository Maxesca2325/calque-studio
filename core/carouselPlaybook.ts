/**
 * Research-backed carousel context served by the MCP server.
 *
 * Distilled 2026-12-15 from platform specs and swipe, save/share, RTL and
 * WhatsApp-forwarding patterns. Rules and blueprints only, no copied design.
 * A carousel is a chain of micro-promises, not a pile of images.
 */
import { regionalContextFor, type RegionalContextOptions } from './regionalCodes';

export const CAROUSEL_INTENTS = [
  'educational', 'storytelling', 'before_after', 'real_estate', 'beauty',
  'restaurant', 'saas_b2b', 'coaching', 'local_commerce', 'comparison', 'event',
] as const;
export type CarouselIntent = (typeof CAROUSEL_INTENTS)[number];

export interface CarouselContextOptions extends RegionalContextOptions {
  intent?: CarouselIntent;
  slide_count?: number;
  density?: string;
  market_level?: string;
  channel?: string;
  objective?: string;
}

const INTENT_PLAYBOOKS: Record<CarouselIntent, string> = {
  educational: `### Carousel intent: educational (listicle, about 7 slides)
Cover promise with a number or audience, slide 2 first concrete point or the mistake, one point per slide with an exact quantity, setting or phrase, recap checklist slide, one CTA (save the checklist, comment a keyword only if the resource really exists).
- Hook shapes: number plus audience plus result, mistakes that cost, checklist before an action. Ban vague hooks with no number, place, price, delay or proof.`,
  storytelling: `### Carousel intent: storytelling (8-12 slides)
Fact, mistake or tension, method, turning point, result, lesson, one CTA. Alternate full-page photo slides with breathing text slides; background changes mark problem, revelation, chapter or CTA only.
- Every middle slide carries a number, open question answered next, contrast, visible progression or mini-reward. No slide exists only to transition.`,
  before_after: `### Carousel intent: before_after (6-8 slides)
Cover result or problem, before state labelled in words, process steps with real quantities or delays, after state same light and angle, conditions and limits, recap, one booking or save CTA.
- Different light, angle or filter between before and after is a false claim. In RTL, label both states in words so visual order is unambiguous.`,
  real_estate: `### Carousel intent: real_estate (listing, 6-10 slides)
Cover strongest room or facade with place and price or key spec when supplied, slide 2 living space payoff, one room or fact per slide (beds, baths, surface, neighbourhood), plan or map when supplied, visit conditions, recap card, one CTA (comment keyword, DM or WhatsApp for a visit).
- Describe the property, not the occupant; label virtual staging; never invent price, surface, availability or reviews. Local rules and fair-housing discipline apply in the US.`,
  beauty: `### Carousel intent: beauty (skincare, salon, 5-7 slides)
Cover result or routine promise for an exact skin, hair or service, slide 2 first step or diagnosis limit, one step per slide with quantity, frequency and duration, honest limits and who it is not for, recap routine card, one booking or save CTA.
- No miracle promise, no plastic retouch, before/after same light. Claims stay substantiated and local health rules apply.`,
  restaurant: `### Carousel intent: restaurant (menu, cafe, 6-8 slides)
Cover hero dish close and warm, slide 2 signature dish with price, one dish or formula per slide with price aligned, hours and address, delivery or reservation conditions, recap menu card, one order or reserve CTA.
- Select signatures in the deck; the full menu belongs in link, catalogue or caption. Density is information here only when price lines stay aligned and large.`,
  saas_b2b: `### Carousel intent: saas_b2b (7-12 slides, LinkedIn document friendly)
Cover claim with a figure or exact audience, slide 2 proof or framework map, one step, screenshot or comparison per slide, sourced numbers with unit and period, recap framework card, one CTA (comment keyword, book, download) with real delivery behind it.
- Real interface readable, never a tiny fake dashboard, no invented client logos or statistics. Document PDF travels: title, author or handle and date/source on cover or recap, no internal data.`,
  coaching: `### Carousel intent: coaching (formation, creator, 6-10 slides)
Cover transformation or mistake for an exact audience, slide 2 first usable script or step, one idea per slide with a copyable phrase, proof with real numbers or authorised testimonial, recap checklist, one enrol, save or comment CTA.
- No guaranteed income or diploma promise without proof; price, duration, dates and level belong in slides or caption when they decide.`,
  local_commerce: `### Carousel intent: local_commerce (product, shop, 5-8 slides)
Cover product real photo with name, price and city when commercial, slide 2 detail, size or variant, usage or proof, delivery, payment and return conditions when confirmed, recap order card, one WhatsApp, DM or visit CTA.
- Every commercial slide survives forwarding alone: name, product, price, place, contact on key slides. Confirm payment route with the merchant; never assume MonCash, Pix, UPI, COD or a till.`,
  comparison: `### Carousel intent: comparison (buying guide, 6-9 slides)
Cover decision and audience, slide 2 verdict criteria, one criterion per slide or one option per slide, simple comparison table with units, who each option is for and not for, recap verdict card, one save or comment CTA.
- Label axes, units, source and date. Never code good/bad by red/green alone; add words.`,
  event: `### Carousel intent: event (announcement, 5-7 slides)
Cover event name with date and city, slide 2 line-up or programme payoff, venue and access, ticket price and conditions when supplied, recap date/place/price card, one reserve or share CTA.
- Weekday plus date plus month, venue plus city, time and entry route are mandatory facts; never invent line-up, price or deadline.`,
};

function platformSection(options: CarouselContextOptions): string {
  const p = (options.platform ?? options.channel ?? '').toLowerCase();
  const lines = [
    '### Platform defaults and safe zones (decide before slide 1)',
    'Instagram feed and LinkedIn organic document default: 1080x1350, 4:5, one ratio for the whole deck (mixed ratios are recropped on the first slide). Instagram text margin about 100 px on every side, useful text area about 880x1150; keep keyword and subject in the central profile-grid crop, keep text and logo out of corners (slide counter, tags, mute icon). LinkedIn document margin 60-100 px, PDF proofread before publishing because type cannot be corrected after, handle/source on key slides because the document is downloadable and travels out of context. LinkedIn carousel ads are a separate square preset, not the organic document.',
    'TikTok photo mode: 1080x1920, 9:16, aggressive interface. Leave 150-200 px at the top, 300-480 px at the bottom depending on caption length, no essential text below y=1440 with a long caption and never below y=1600, 120-150 px on the right for the button rail; main text zone about x 72-930, y 220-1420. Test with the real account name and real caption. Reusing a 4:5 Instagram deck on TikTok is acceptable only when signalled.',
    'WhatsApp deck 1080x1350, product 1080x1080 or 4:5, status 1080x1920. No permanent interface on the image, but compression and screenshots are certain: no text under 36-40 px on a 1080-wide canvas, price and contact much larger, light files when data is slow or costly.',
    'Slide count follows ideas and proofs, not the platform limit: product/menu/announcement 4-7, educational/listicle/routine/listing 6-10, LinkedIn framework or case study 8-12, storytelling 7-15, catalogue 10-20 only when every slide has autonomous value. Beyond 12 without chapters, abandonment and repetition rise.',
  ];
  if (p.includes('tiktok')) lines.push('Selected platform TikTok: build 1080x1920 natively, hook 3-8 words, body 0-15 words per slide, read in 1-2 seconds, essential text inside x 72-930 and y 220-1420.');
  else if (p.includes('linkedin')) lines.push('Selected platform LinkedIn: 1080x1350 document, body up to about 32-40 words only when still scannable, never a paragraph; real selectable text in the PDF when export allows; title, author/handle and date/source on cover or recap.');
  else if (p.includes('whatsapp')) lines.push('Selected platform WhatsApp: design for loss of context (see forwarding rules below), numbered slides, autonomous commercial slides, first image works alone as a poster in a group preview, last image is the order card.');
  else if (p.includes('instagram') || p.includes('facebook')) lines.push('Selected platform Instagram/Facebook: 1080x1350 default, cover survives profile-grid crop and thumbnail, slide 2 already pays off because the platform can resurface the deck starting from a later slide.');
  if (options.slide_count && options.slide_count > 0) {
    lines.push(`Selected slide count ${options.slide_count}: map it to promise, slide-2 payoff, one proof or step per middle slide, recap/checklist, one CTA. If ideas are fewer than slides, cut slides; if ideas overflow, split the deck or move detail to the caption.`);
  }
  return lines.join('\n');
}

const UNIVERSAL = `## Carousel Playbook: a chain of micro-promises
A carousel is not a sequence of images. Each slide gives an immediate reward and a precise reason to swipe: slide 1 precise promise, slide 2 confirmation plus first payoff (never an empty introduction or a long summary, the platform can resurface the deck from a later slide), middle slides one proof, step or piece each, second-to-last recap, checklist, comparison or revelation, last slide one action. The last slide is not a thank-you.
- Hook slide: 4-10 words, ideally 6-9, title in 2-4 lines maximum, one dominant subject (face, dish, room, product, screenshot, result), one trust qualifier when useful (place, price, number, delay, audience), one discreet swipe signal. No full list on the cover, no logo alone, text never over eyes, product, dish or the detail that proves the promise. Cover passes five tests: one second at arm length, profile thumbnail, no caption needed, promise clear with the logo hidden, stops the eye between six competing posts.
- One idea per slide: short title plus 1-2 useful lines. Word budgets: cover title 4-10 words and at most about 18 total; idea/step slide title 3-8 words, body 10-25, at most about 35 total; proof/photo slide at most about 22; recap/checklist 5-7 short items on one screenshot-readable screen; CTA slide at most about 20. If a slide needs two titles, split it. Menu, price and catalogue density is the exception only with aligned price lines and large type.
- Type scale on 1080 wide: hook 72-120 px strong weight, inner title 54-84 px, body 36-48 px, hero price or figure 72-140 px, handle and number 28-36 px readable after forwarding, essential photo caption at least 32 px. At most 2 families, often one family with weights. Same title position within a chapter. Latin body line height about 1.15-1.35, Arabic at least 1.5 with no letter-spacing. No justified narrow blocks, no long caps. Contrast 4.5:1 normal text, 3:1 large text, checked on the lightest and darkest zone behind each word or on a sober veil/plate.
- Save versus share versus comment: saving is future utility (checklist, numbered steps with exact quantities, price comparison, routine, menu with prices, recap card with handle and date when perishable). Sharing is social utility (a precise send-to line naming who it concerns, a two-person decision, local identity, a frequent mistake, a useful alert). Commenting is low friction plus a real opinion (visible A/B choice, a question whose answer shapes the next post, a keyword only when the resource and follow-up really exist). Design the recap for the save, the precise line for the share; never stack save plus share plus comment plus link plus DM.
- One CTA, one channel, one reason, mainly on the last slide after the value; a light reminder on the cover only when the CTA is the subject; an intermediate CTA only after strong proof in long decks. Caption completes and never repeats: slides carry promise and visual proof, caption carries details, conditions, sources, full prices, address, delays and the same CTA, not a second competing one. First comment carries links or precision, never essential facts alone.
- Continuity without decorative bars or bullet separators: same grid, margins, fonts, title and number positions, colour roles across the deck; variation signals a chapter change, not decoration. Progression is typographic and useful: discreet counter in a constant corner (Stak counter without slash, for example "01 of 06"), step label when procedural, or a giant step number when the number is the subject. No decorative progress bar, no repeated filets, no bullet separators, no fake interface, no huge arrow or emoji hand. Swipe word once, in the audience language and direction, not on every slide. Handle discreet on cover, recap and CTA, on every slide when WhatsApp forwarding or screenshots are likely; local commerce adds name, neighbourhood/city and phone/WhatsApp on commercial and final slides.
- Seamless rules: one wide canvas N times 1080 px, constant height, seams at exact multiples, every slice exported at identical size without border or padding. A photo, shape or horizon may cross the seam; a word never crosses a seam. Never cut a face, logo, price or key product on the seam unless explicitly intended and tested in a real swipe. Same exposure and white balance across the strip; preview slide by slide on a phone because a beautiful strip can become confusing slices. A cut element at the continuity edge is a deliberate swipe signal, never an accidentally cut word.
- WhatsApp forwarding autonomy: images arrive transferred, screenshotted, out of order, without caption. Number every slide, keep commercial slides autonomous (who, what, how much, where, how to order), no critical information only in the caption, big text and strong contrast after compression, first image works alone as a poster, last image is the order card (how to order, confirmed payment, delivery/pickup, hours), light files, phone number in readable digits not only a QR, QR only as a large tested complement with the number written beside it. Catalogue: one clean main image per product, then angles and details, searchable name, local price, description answering size, colour, delivery, return.
- RTL and accessibility: RTL is not a translation; reading order, start alignment, arrows, progression and swipe signal mirror, while logos, photos, clocks, media controls and digits inside a number do not. Numbers, URLs, emails, codes and phone numbers stay isolated LTR runs. Arabic: no letter-spacing, no caps, no Latin italic inside the Arabic line, line height about 1.5-1.8, font with correct shaping and ligatures, allow text expansion, never truncate an Arabic word to fit a Latin template, choose numeral system deliberately. Before/after labelled in words. Seamless continuity follows the real swipe direction of platform and audience; test in the app. Alt text per slide transcribes essential text and describes visual proof; never code information by colour alone; avoid red/green as the only good/bad signal; chart axes, units, source and key value in text; no flashing over 3 times per second; emoji never carries meaning alone.
- Anti-AI-slop: concrete or nothing. Real figures, real photos, annotated screenshots, price, place, delay, material, quantity, honest limit. Reject generic promises, decorative violet-blue gradients and halos, interchangeable icons instead of proof, the same rounded card repeated without hierarchy, decorative filets and bullet separators, tiny text to look premium, stock that does not show the real product or place, face cut by the title, huge logo with a tiny promise, every slide centred the same way, seamless cutting a word or face, fake testimonial, fake figure, fake scarcity, hidden price when the audience must decide fast. Thirty-second test with logo and colours removed: precise audience, precise fact, visible proof, reason to save or send, clear action; if one is missing, rewrite before redesigning.
- Never invent phone, QR payload, reviews, prices, statistics, deadlines, stock or client logos. Missing facts are fill-in zones or questions.`;

const LINTER = `### Carousel linter guidance (apply before export)
Blocking: word, face, logo or price cut on a seamless seam; essential text in TikTok interface zones or Instagram corner/crop zones; slide 1 without a readable hook in thumbnail; invented price, review, statistic, phone or QR; Arabic letter-spacing or missing glyphs; contrast under 4.5:1 body or 3:1 large text.
Warnings: cover title outside 4-10 words; slide 2 without payoff; slide over about 35 words or with two ideas; more than one CTA or a thank-you last slide; no recap/checklist when the intent is save-driven; numbering, handle or title position drifting between slides; decorative bars, bullet separators or fake progress UI; WhatsApp deck without numbering or autonomous commercial slides; caption repeating slides or carrying the only copy of a critical fact; background or accent role changing without a chapter reason.`;

/**
 * Carousel context for get_design_guidelines(kind="carousel").
 * With no filters it returns the universal playbook plus indexes; with
 * filters it returns the selected intent/platform sections.
 */
export function carouselContextFor(options: CarouselContextOptions = {}): string {
  const parts = [UNIVERSAL, platformSection(options)];
  if (options.intent) parts.push(INTENT_PLAYBOOKS[options.intent]);
  else parts.push(`## Carousel intent index\nPass intent for the full blueprint of one job: ${CAROUSEL_INTENTS.join(', ')}. Slide count follows the number of ideas and proofs, not the platform limit.`);
  const selected = [
    options.objective && `objective=${options.objective}`,
    options.channel && `channel=${options.channel}`,
    options.density && `density=${options.density}`,
    options.market_level && `market_level=${options.market_level}`,
  ].filter(Boolean);
  if (selected.length) parts.push(`### Selected carousel filters\n${selected.join(', ')}. Density and market level modulate proof and price treatment; they never break one idea per slide, the hook word budget or the single CTA.`);
  parts.push(regionalContextFor(options), LINTER);
  return parts.join('\n\n');
}
