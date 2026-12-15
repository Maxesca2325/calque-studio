import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLYER_OBJECTIVES, flyerContextFor } from './flyerPlaybook';

test('flyer context defaults to the universal playbook with indexes', () => {
  const text = flyerContextFor();
  assert.match(text, /Flyer Playbook: choose the job before the layout/);
  assert.match(text, /Objective index/);
  for (const objective of FLYER_OBJECTIVES) assert.ok(text.includes(objective), objective);
  assert.match(text, /Local and international codes/);
  assert.match(text, /Final flyer checklist/);
});

test('flyer context filters by objective, channel, density and market level', () => {
  const text = flyerContextFor({
    objective: 'event',
    channel: 'whatsapp',
    density: 'standard',
    market_level: 'youth_street',
    region: 'Haiti',
    language: 'ht',
    direction: 'ltr',
    platform: 'whatsapp',
    payment: 'MonCash',
  });
  assert.match(text, /Objective: event/);
  assert.match(text, /Channel: whatsapp/);
  assert.match(text, /Density: standard/);
  assert.match(text, /Market level: youth_street/);
  assert.match(text, /region=Haiti/);
  assert.match(text, /payment=MonCash/);
  assert.doesNotMatch(text, /Objective: menu/);
  assert.doesNotMatch(text, /Market level: luxury/);
});

test('flyer context keeps local and international rules together', () => {
  const text = flyerContextFor({ objective: 'promo', market_level: 'luxury', direction: 'rtl', language: 'ar' });
  assert.match(text, /Haitian Creole is daily language/);
  assert.match(text, /Swiss for modular grid/);
  assert.match(text, /Middle East\/Arabic RTL is a redesign, not a mirror/);
  assert.match(text, /price absent, discreet or on request/);
});

test('flyer context serves worldwide discipline and regional filters', () => {
  const text = flyerContextFor({
    objective: 'service', channel: 'tiktok', density: 'dense', market_level: 'mass_promo',
    country: 'HT', city: 'Léogâne', language: 'fr', platform: 'whatsapp', payment: 'MonCash',
    layer: 'commerce', proof_type: 'face_person', price_treatment: 'hero',
  });
  assert.match(text, /2\/3\/5 second test/);
  assert.match(text, /Density is a price signal/);
  assert.match(text, /Channel before composition/);
  assert.match(text, /Mandatory facts by niche/);
  assert.match(text, /Channel: tiktok/);
  assert.match(text, /Layer commerce/);
  assert.match(text, /Proof face_person/);
  assert.match(text, /a region is not a style/);
  assert.match(text, /no decorative bars or filets, no bullet separators/);
});

test('flyer context rtl script rules are explicit', () => {
  const text = flyerContextFor({ direction: 'rtl', language: 'ar', script: 'Arab', country: 'AE', cultural_moment: 'eid_fitr', layer: 'brand', price_treatment: 'discreet' });
  assert.match(text, /RTL selected/);
  assert.match(text, /script=Arab/);
  assert.match(text, /cultural_moment=eid_fitr/);
  assert.match(text, /Price treatment discreet/);
});
