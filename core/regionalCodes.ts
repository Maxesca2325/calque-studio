/**
 * Worldwide regional codes served by the MCP server (flyer / poster / carousel).
 *
 * Research distilled 2026-12-15 (patterns and decision rules only, no copied
 * design). Core principle: a region is NOT a style. It is a bundle of
 * constraints: language, script, reading direction, platform habit, payment
 * and trust signals, market level, cultural moment, expected proof. The same
 * country produces a silent brand poster and a dense commerce flyer that
 * share almost nothing; layer and market level decide density, not a
 * continental stereotype.
 */

export const CONTEXT_LAYERS = ['brand', 'commerce', 'event', 'institutional', 'editorial'] as const;
export const PROOF_TYPES = [
  'face_person', 'real_product_photo', 'before_after', 'testimonial', 'licence_number',
  'till_number', 'qr_payment', 'celebrity', 'creator_ugc', 'spec_sheet', 'seasonal_word',
] as const;
export const PRICE_TREATMENTS = [
  'hero', 'secondary', 'discreet', 'on_request', 'installment_first', 'crossed_reference',
] as const;

export type ContextLayer = (typeof CONTEXT_LAYERS)[number];
export type ProofType = (typeof PROOF_TYPES)[number];
export type PriceTreatment = (typeof PRICE_TREATMENTS)[number];

/** Shared regional filters accepted by get_design_guidelines for every kind. */
export interface RegionalContextOptions {
  region?: string;
  country?: string;
  city?: string;
  language?: string;
  script?: string;
  direction?: 'ltr' | 'rtl';
  platform?: string;
  payment?: string;
  cultural_moment?: string;
  layer?: ContextLayer;
  proof_type?: ProofType;
  price_treatment?: PriceTreatment;
}

const LAYER_RULES: Record<ContextLayer, string> = {
  brand: 'Layer brand (key visual): desire, status, memory. Low to medium density, price discreet or absent, proof is face, season, material or empty space. Never judge a brand visual with commerce density, and never sell with brand silence when the job is an urgent offer.',
  commerce: 'Layer commerce (promo): sell now. High density is allowed only on a strict grid, price is hero or clearly secondary, conditions visible, proof is the real product photo, specs, till/QR number, delivery and returns when supplied.',
  event: 'Layer event: fill a date and a place. Medium to high density, ticket or entry price visible when supplied, proof is the line-up, venue and time in one inseparable block.',
  institutional: 'Layer institutional: credibility and compliance. Low density, strict grid, official price treatment (tax included where the market requires it, reference price for promotions where law requires it), licence or official mention only when supplied.',
  editorial: 'Layer editorial (knowledge carousel, guide): save and share. Medium density, one idea per unit, price usually absent, proof is a checklist, screenshot, diagram or sourced figure.',
};

const PROOF_RULES: Record<ProofType, string> = {
  face_person: 'Proof face_person: a real, recognisable person of the exact audience (owner, artist, teacher, technician, client with consent). No generic stock smile when the real person exists; never crop eyes or mouth with the title.',
  real_product_photo: 'Proof real_product_photo: the actual product, dish, room or stock being sold, recognisable in one second. Stock is allowed for brand or institutional layers, never presented as the real item in local commerce.',
  before_after: 'Proof before_after: same light, same angle, same framing, honest and supplied by the client. Different filters or angles make it a false claim; label both states in words, not colour alone.',
  testimonial: 'Proof testimonial: only a real, authorised review with a name or handle the client supplied. Never invent reviews, stars, counts or ratings.',
  licence_number: 'Proof licence_number: show the exact licence, registration or broker number the client supplied, small but legible in the trust block. Never invent or borrow one.',
  till_number: 'Proof till_number: the exact mobile-money till or paybill number supplied by the merchant, large, grouped, read back digit by digit. A wrong or invented till sends money to a stranger: if not supplied, use a fill-in zone.',
  qr_payment: 'Proof qr_payment: QR only from data the user gave, short payload, four-module quiet zone, action label beside it and the number or short URL written next to it. Never generate a payment QR from a guessed account.',
  celebrity: 'Proof celebrity: only with real rights and a real appearance or endorsement. A famous face without rights is a legal and trust failure, not proof.',
  creator_ugc: 'Proof creator_ugc: real creator content with permission, native framing kept, claims still substantiated. Do not polish UGC into a fake studio ad.',
  spec_sheet: 'Proof spec_sheet: three decision-changing specs maximum on the visual (model, capacity, size, duration), tabular numbers, full sheet in the caption, catalogue or message.',
  seasonal_word: 'Proof seasonal_word: one precise seasonal or cultural word the audience recognises, correct language and date. A season is a fact, not a decorative motif.',
};

const PRICE_RULES: Record<PriceTreatment, string> = {
  hero: 'Price treatment hero: price or saving is the L1 or strong L2, currency and unit attached, conditions and dates next to it. Hero price without conditions is a false promise.',
  secondary: 'Price treatment secondary: price is a strong qualifying detail near the product or offer, roughly one third of headline scale, aligned and scannable.',
  discreet: 'Price treatment discreet: small, calm, in the practical block, no strikethrough theatre, no red sale badge. Fits premium and institutional layers.',
  on_request: 'Price treatment on_request: no price on the visual by deliberate strategy (luxury, bespoke). The action must still be obvious. In WhatsApp commerce markets, hiding the price usually kills trust: only choose this when the client insists.',
  installment_first: 'Price treatment installment_first: monthly or split price first only with total, number of payments and conditions visible. Never hide the total behind the installment.',
  crossed_reference: 'Price treatment crossed_reference: old price crossed only when it is the real reference price for the required period (for example the lowest price of the previous 30 days where EU/France rules apply). Never invent a reference price to fake a discount.',
};

const REGIONAL_UNIVERSAL = `## Regional codes: a region is not a style
Resolve in this order: country and city, then language and script, then platform habit, then payment and trust, then layer and market level, then cultural moment. Density follows layer and market level, never a continental stereotype: dense commerce exists in Tokyo and Lagos, silent luxury exists in Dubai and Port-au-Prince diaspora.
- One country, not a continent: "Africa", "Asia", "Latino", "Arab" or "Caribbean" without country, city and language is not a brief. Ask or state an explicit default; never invent local decoration to fill the gap.
- Payment and trust are the local signal: a flyer without the market payment route (MonCash or NatCash in Haiti, M-Pesa till in Kenya, Pix in Brazil, OXXO or Mercado Pago in Mexico, UPI or COD in India, PromptPay in Thailand, GCash in the Philippines, MoMo in Vietnam, card in France/US) reads as foreign even when beautiful. Name payment, delivery zone, return and pickup only when the merchant confirmed them. Never invent a phone number, till, QR payload, review, price, licence or discount.
- Price in the local currency, format and logic: tax-included consumer price and 30-day reference price in France/EU promotions, installments with total in Brazil, final coupon price in China commerce, delivery fee stated in Haiti/Kenya commerce when supplied. USD by default in a local-currency market needs a diaspora or import justification.
- Language hero, correct: fake script is an instant rejection. Arabic, Thai, Devanagari, Bengali, Tamil, Hangul, Kanji/Hanzi and Vietnamese diacritics need a font that covers the script, correct shaping and line height, and native proofreading or client-supplied text. Never generate pseudo-letters as decoration, never mix Japan/Korea/China or Brazil Spanish, never approximate Haitian Creole.
- Script and direction are structure: RTL is a redesign, not a mirror (start alignment right, progression and arrows mirrored, logos/photos/clocks never mirrored, phone/URL/price digits isolated LTR, no letter-spacing and no caps on Arabic, Arabic line height 1.5-2.0, Arabic punctuation when the language requires it). Vertical Japanese type is a cultural-poster system, not a rotated Latin headline. Thai and Vietnamese need room for loops and diacritics; never clip them.
- Cultural moment, not decor: carnival, Ramadan, Eid, Diwali, Holi, Lunar New Year, Mid-Autumn, sakura, Golden Week, Obon, Chuseok, Singles Day, Black Friday, rentree, soldes or pay day only when date, offer and audience match. Sacred or political symbols (veve, deities, Quranic calligraphy, Buddha, flags, sensitive maps) are never texture; they need context, rights and validation. Religious dates are verified locally, never calculated approximately.
- Colour meaning is local and secondary: red can mean luck, marriage, appetite, patriotism, mourning or warning; white can mean purity or mourning; violet can mean mourning in Thailand/Brazil contexts; green hats carry a specific insult in China; a name in red is sensitive in Korea. Lock brand colour, make accent swappable by market, pretest meaning, and never code information by colour alone.
- People of the exact market, without folklore costume unless it is a real event: precise city, trade, age and context. Real product, real place, real neighbourhood landmark beat imported stock.
- Platform habit beats format habit: WhatsApp status/catalogue and forwarding in Haiti, much of Africa, Latin America, India and Pakistan; Instagram discovery then WhatsApp closing; TikTok Shop, Shopee or Lazada in Southeast Asia; Xiaohongshu 3:4 and WeChat in China; LINE, KakaoTalk or Zalo where those dominate. Do not export Instagram/WhatsApp assumptions to East Asia, and do not export a print A4 to a phone market.
- Urgency must be dated and true: stock, deadline, pay day, open house. No decorative countdown, no fake scarcity.`;

const REGIONAL_LINTER = `### Regional linter guidance (apply before export)
Blocking: payment, currency or cultural moment shown without a country; currency incompatible with the country without diaspora/import justification; Arabic with letter-spacing, forced italic, mirrored text or commerce CTA placed against RTL reading; text in a script without a covering font or with fake glyphs; France/EU promo without tax-included price or required reference price; invented phone, till, payment QR, licence, review or percentage; sacred symbol used as decorative background without a declared cultural moment and validation.
Warnings: WhatsApp/mobile-money commerce without price, delivery zone or payment route; price hidden behind "DM for price" in markets that expect visible prices; brand-low density applied to a commerce promo or marketplace density applied to luxury; colour with a known local risk; number 4 pushed forward in China/Japan/Korea contexts, or other locally sensitive numbers; mixed languages without hierarchy; platform/format mismatch (Xiaohongshu not 3:4, WhatsApp status text in UI zones, print without bleed); cultural moment out of date or a lunar date stated as certain without buffer.
Suggestions: add one local proof (till, Pix, UPI QR, licence, named review, real photo, city/neighbourhood); separate language versions instead of stacking bilingual text, except where bilingual is the code (Gulf, Maghreb, diaspora); swap the accent colour by region while keeping brand identity; decline brand and commerce versions of the same product instead of one average visual.`;

/**
 * Regional section for get_design_guidelines. Always returns the universal
 * anti-cliche rules; selected filters add their exact decision lines.
 */
export function regionalContextFor(options: RegionalContextOptions = {}): string {
  const facts = [
    options.region && `region=${options.region}`,
    options.country && `country=${options.country}`,
    options.city && `city=${options.city}`,
    options.language && `language=${options.language}`,
    options.script && `script=${options.script}`,
    options.direction && `direction=${options.direction}`,
    options.platform && `platform=${options.platform}`,
    options.payment && `payment=${options.payment}`,
    options.cultural_moment && `cultural_moment=${options.cultural_moment}`,
    options.layer && `layer=${options.layer}`,
    options.proof_type && `proof_type=${options.proof_type}`,
    options.price_treatment && `price_treatment=${options.price_treatment}`,
  ].filter(Boolean);
  const parts = [REGIONAL_UNIVERSAL];
  if (facts.length) {
    parts.push(`### Selected regional context\n${facts.join(', ')}.\nApply these facts literally: language, script and direction drive reading order, alignment and font choice; platform drives canvas, safe zones and action; payment, delivery, return and trust proof appear only when supplied or confirmed for that market; cultural moment must match a real date and audience. If country, language or payment is missing and the design shows money, a moment or a contact, ask or use a marked fill-in zone instead of inventing local colour.`);
  }
  if (options.layer) parts.push(`- ${LAYER_RULES[options.layer]}`);
  if (options.proof_type) parts.push(`- ${PROOF_RULES[options.proof_type]}`);
  if (options.price_treatment) parts.push(`- ${PRICE_RULES[options.price_treatment]}`);
  if (options.direction === 'rtl' || options.script === 'Arab') {
    parts.push('- RTL selected: start alignment is right, title enters from the right, CTA sits at the end of RTL reading (often bottom-left in commerce), progression arrows and swipe signals mirror, logos/photos/clocks/media controls do not. No letter-spacing, no caps, no forced italic on Arabic; line height 1.5-2.0; phone, URL, email and price digits stay isolated LTR runs and are read back character by character; choose Western or Eastern Arabic numerals deliberately and stay consistent; label before/after in words so order is unambiguous.');
  }
  parts.push(REGIONAL_LINTER);
  return parts.join('\n\n');
}
