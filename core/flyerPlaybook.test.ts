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
