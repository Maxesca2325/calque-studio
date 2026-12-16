import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDesignPrompt, STAK_MANDATORY_WORKFLOW } from './designPrompt';

test('design prompt asks for critical facts instead of inventing real client details', () => {
  const r = buildDesignPrompt({ kind: 'flyer' });
  assert.equal(r.status, 'needs_information');
  assert.ok(r.missingCritical.length >= 3);
  assert.match(r.prompt, /À CONFIRMER/);
  assert.match(r.prompt, /jamais inventé/);
});

test('carte blanche design prompt invents only clearly fictional details', () => {
  const r = buildDesignPrompt({ mode: 'carte_blanche', kind: 'carousel', niche: 'salon de coiffure' });
  assert.equal(r.status, 'ready');
  assert.match(r.prompt, /\[FICTIF\]/);
  assert.match(r.prompt, /signalés comme fictifs/);
});

test('mandatory workflow requires Stak context, preview corrections and export after zero errors', () => {
  for (const needle of ['build_design_prompt', 'get_design_guidelines', 'get_skill_rules', 'list_templates', 'render_preview', '0 errors', 'Never force export']) {
    assert.ok(STAK_MANDATORY_WORKFLOW.includes(needle), needle);
  }
});
