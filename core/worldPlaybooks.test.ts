import { test } from 'node:test';
import assert from 'node:assert/strict';
import { posterContextFor, POSTER_TYPES, POSTER_TRADITIONS } from './posterPlaybook';
import { carouselContextFor, CAROUSEL_INTENTS } from './carouselPlaybook';
import { regionalContextFor } from './regionalCodes';
import { guidelinesFor, normaliseKind } from './guidelines';

test('poster context defaults to three readings with type and tradition indexes', () => {
  const text = posterContextFor();
  assert.match(text, /Poster Playbook: three readings, one winner/);
  assert.match(text, /L1 hook/);
  assert.match(text, /Two L1 means no L1/);
  assert.match(text, /Poster type index/);
  for (const t of POSTER_TYPES) assert.ok(text.includes(t), t);
  for (const t of POSTER_TRADITIONS) assert.ok(text.includes(t), t);
  assert.match(text, /a region is not a style/);
});

test('poster context filters by type, tradition and distances', () => {
  const text = posterContextFor({
    poster_type: 'cinema', tradition: 'suisse',
    viewing_distance_m: 6, scan_distance_m: 2,
    country: 'FR', city: 'Paris', language: 'fr', layer: 'brand', price_treatment: 'discreet',
  });
  assert.match(text, /Poster type: cinema/);
  assert.match(text, /Billing block/);
  assert.match(text, /locked text supplied by the distributor/);
  assert.match(text, /Tradition suisse/);
  assert.match(text, /Selected viewing distance 6 m/);
  assert.match(text, /cap height at least about 5\.0 cm/);
  assert.match(text, /Selected scan distance 2 m/);
  assert.match(text, /QR symbol at least about 20 cm/);
  assert.match(text, /country=FR/);
  assert.match(text, /Layer brand/);
  assert.doesNotMatch(text, /Poster type: concert/);
});

test('poster concert keeps weekday date venue block mandatory', () => {
  const text = posterContextFor({ poster_type: 'concert', tradition: 'vernaculaire_peint', country: 'HT', language: 'ht', payment: 'MonCash' });
  assert.match(text, /weekday plus date plus month/);
  assert.match(text, /venue and city/);
  assert.match(text, /vernaculaire_peint/);
  assert.match(text, /payment=MonCash/);
  assert.match(text, /Never invent a phone number, till, QR payload, review, price/);
});

test('carousel context defaults to chain of promises with intent index', () => {
  const text = carouselContextFor();
  assert.match(text, /Carousel Playbook: a chain of micro-promises/);
  assert.match(text, /Hook slide: 4-10 words/);
  assert.match(text, /slide 2 confirmation plus first payoff/);
  assert.match(text, /1080x1350/);
  assert.match(text, /1080x1920/);
  for (const i of CAROUSEL_INTENTS) assert.ok(text.includes(i), i);
});

test('carousel context filters by intent, platform and regional proof', () => {
  const text = carouselContextFor({
    intent: 'local_commerce', platform: 'whatsapp', slide_count: 6,
    country: 'HT', city: 'Léogâne', language: 'fr', payment: 'MonCash',
    layer: 'commerce', proof_type: 'real_product_photo', price_treatment: 'hero',
  });
  assert.match(text, /Carousel intent: local_commerce/);
  assert.match(text, /Selected platform WhatsApp/);
  assert.match(text, /Selected slide count 6/);
  assert.match(text, /WhatsApp forwarding autonomy/);
  assert.match(text, /Proof real_product_photo/);
  assert.match(text, /Price treatment hero/);
  assert.match(text, /without decorative bars or bullet separators/);
  assert.doesNotMatch(text, /Carousel intent: saas_b2b/);
});

test('carousel tiktok and rtl rules are served when selected', () => {
  const text = carouselContextFor({ intent: 'educational', platform: 'tiktok', direction: 'rtl', language: 'ar', script: 'Arab' });
  assert.match(text, /Selected platform TikTok/);
  assert.match(text, /never below y=1600/);
  assert.match(text, /RTL selected/);
  assert.match(text, /no letter-spacing/i);
});

test('regional context is anti-cliche and never invents trust signals', () => {
  const text = regionalContextFor({ country: 'KE', payment: 'M-Pesa till', proof_type: 'till_number', layer: 'commerce', price_treatment: 'installment_first' });
  assert.match(text, /a region is not a style/);
  assert.match(text, /One country, not a continent/);
  assert.match(text, /Proof till_number/);
  assert.match(text, /Price treatment installment_first/);
  assert.match(text, /Regional linter guidance/);
});

test('guidelines route flyer, poster, affiche and carousel with filters', () => {
  assert.equal(normaliseKind('affiche'), 'poster');
  assert.equal(normaliseKind('poster'), 'poster');
  assert.equal(normaliseKind('flyer'), 'flyer');
  assert.equal(normaliseKind(undefined), undefined);

  const flyer = guidelinesFor(undefined, 'flyer', undefined, { objective: 'event', channel: 'whatsapp', country: 'HT', payment: 'MonCash' });
  assert.match(flyer, /Flyer Playbook: choose the job before the layout/);
  assert.match(flyer, /2\/3\/5 second test/);
  assert.match(flyer, /Mandatory facts by niche/);

  const poster = guidelinesFor(undefined, 'poster', undefined, { poster_type: 'concert', viewing_distance_m: 3 });
  assert.match(poster, /Poster Playbook: three readings/);
  assert.match(poster, /Poster type: concert/);

  const affiche = guidelinesFor(undefined, 'affiche', undefined, { poster_type: 'exposition', tradition: 'neerlandais' });
  assert.match(affiche, /Poster Playbook: three readings/);
  assert.match(affiche, /Poster type: exposition/);
  assert.match(affiche, /Tradition neerlandais/);

  const carousel = guidelinesFor(undefined, 'carousel', undefined, { intent: 'real_estate', platform: 'instagram', slide_count: 8 });
  assert.match(carousel, /Carousel Playbook: a chain of micro-promises/);
  assert.match(carousel, /Carousel intent: real_estate/);
});

test('guidelines backward compatibility: old calls keep working', () => {
  const bare = guidelinesFor();
  assert.match(bare, /Calque — how to produce professional designs/);
  assert.match(bare, /Worldwide playbooks/);
  const byFormat = guidelinesFor('poster');
  assert.match(byFormat, /Poster Playbook: three readings/);
  const flyerFormat = guidelinesFor('flyer_a5');
  assert.match(flyerFormat, /Flyer Playbook: choose the job before the layout/);
  const carouselFormat = guidelinesFor('carousel');
  assert.match(carouselFormat, /Carousel Playbook: a chain of micro-promises/);
  const oldFlyerCall = guidelinesFor(undefined, 'flyer', undefined, {
    objective: 'promo', channel: 'instagram', density: 'standard', market_level: 'mass_promo',
    region: 'Haiti', language: 'ht', direction: 'ltr', platform: 'instagram', payment: 'MonCash',
  });
  assert.match(oldFlyerCall, /Objective: promo/);
  assert.match(oldFlyerCall, /Channel: instagram/);
  assert.match(oldFlyerCall, /payment=MonCash/);
});
