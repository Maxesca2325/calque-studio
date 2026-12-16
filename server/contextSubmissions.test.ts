import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextSubmissionPayload, isHoneypotFilled, parseContextSubmission } from './contextSubmissions';

const valid = {
  email: '  Test@Example.COM ',
  country: 'Sénégal',
  city: 'Dakar',
  language: 'Français',
  format: 'flyer',
  sector: 'Commerce local',
  context: 'Les prix et le numéro WhatsApp doivent être visibles dès le premier regard.',
  consent: true,
};

test('context submission requires a valid email and consent', () => {
  assert.throws(() => parseContextSubmission({ ...valid, email: '' }), /email/i);
  assert.throws(() => parseContextSubmission({ ...valid, email: 'pas-un-email' }), /email/i);
  assert.throws(() => parseContextSubmission({ ...valid, consent: false }), /consentement/i);
});

test('context submission normalizes email and strips the honeypot from the RPC payload', () => {
  const parsed = parseContextSubmission(valid);
  assert.equal(parsed.email, 'test@example.com');
  assert.equal(isHoneypotFilled(parsed), false);
  assert.equal('website' in contextSubmissionPayload(parsed), false);
  assert.equal(isHoneypotFilled(parseContextSubmission({ ...valid, website: 'spam' })), true);
});

test('context submission rejects unknown fields and unsafe example links', () => {
  assert.throws(() => parseContextSubmission({ ...valid, token: 'secret' }));
  assert.throws(() => parseContextSubmission({ ...valid, exampleUrl: 'javascript:alert(1)' }), /lien/i);
});
