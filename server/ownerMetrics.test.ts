import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { isAdminProbe, sanitizeOwnerMetrics } from './ownerMetrics';

test('guessable admin paths are probes, never dashboard routes', () => {
  for (const path of ['/admin', '/admin/', '/admin/users', '/api/admin', '/api/admin/metrics', '/dashboard', '/dashboard/stats']) {
    assert.equal(isAdminProbe(path), true, path);
  }
  for (const path of ['/', '/api/owner/metrics', '/api/projects', '/administrator-guide']) {
    assert.equal(isAdminProbe(path), false, path);
  }
});

test('owner metrics whitelist drops personal and unknown fields', () => {
  const clean = sanitizeOwnerMetrics({
    generatedAt: '2026-12-15T21:42:00.000Z',
    visitors: { totalWorkspaces: 12, active24h: 3, email: 'person@example.com' },
    usage: { projects: 9, storageBytes: 1234, projectName: 'Secret' },
    ai: { keys: 2, token: 'secret' },
    context: {
      available: true,
      total: 4,
      pending: 2,
      email: 'person@example.com',
      context: 'private text',
      formats: { flyer: 3, affiche: 1, carrousel: 0, autre: 0 },
    },
    series: [{ day: '2026-12-15', newWorkspaces: 2, projectsUpdated: 5, workspace: 'uuid' }],
    ownerEmail: 'owner@example.com',
  });

  assert.equal(clean.visitors.totalWorkspaces, 12);
  assert.equal(clean.usage.projects, 9);
  assert.equal(clean.context.total, 4);
  const serialized = JSON.stringify(clean);
  assert.doesNotMatch(serialized, /person@example|owner@example|Secret|private text|uuid|token/);
});

test('migration is owner-only, server-only and aggregate-only', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261216040000_owner_metrics.sql', import.meta.url), 'utf8');
  assert.match(sql, /perform private\.require_server\(\)/);
  assert.match(sql, /v_caller is distinct from v_owner/);
  assert.match(sql, /raise exception 'forbidden'/);
  assert.doesNotMatch(sql, /select\s+email|google_email|context\s+from|doc\s+from|name\s+from/i);
  assert.match(sql, /count\(\*\)/);
});

test('dashboard is a separate unlisted owner page, never home or PIN protected', async () => {
  const home = await readFile(new URL('../web/src/Home.tsx', import.meta.url), 'utf8');
  const main = await readFile(new URL('../web/src/main.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /<OwnerDashboard(?:Page)?\s*\/>/);
  assert.match(home, /export function OwnerDashboardPage/);
  assert.match(home, /if \(!me\.owner\)/);
  assert.doesNotMatch(home, /Code propriétaire|STAK_OWNER_DASHBOARD_CODE|ownerDashboardUnlock/);
  assert.match(main, /#\/espace-proprietaire/);
  assert.doesNotMatch(main, /\/admin/);
});
