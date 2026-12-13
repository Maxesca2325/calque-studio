import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { applyOps, type Operation } from '../core/ops';
import { SCHEMA_VERSION, type Document } from '../core/schema';
import { NICHES, resolveNiche, nicheCard } from '../core/niches';
import { endsWithPeriod } from '../core/antislop';
import { Assets } from './assets';
import { LocalFiles } from './files';
import { analyze, useAssets } from './renderer';

let person = '';
let photo = '';

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'calque-art-'));
  const assets = new Assets(new LocalFiles({ asset: join(dir, 'a'), export: join(dir, 'e') }));
  useAssets(assets);
  // A cut-out portrait: round head on top, shoulders, and a torso cut straight at the bottom of the photo.
  const c = createCanvas(640, 900);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b2a3a';
  ctx.beginPath(); ctx.ellipse(320, 210, 120, 150, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(250, 340); ctx.lineTo(390, 340); ctx.lineTo(600, 520); ctx.lineTo(640, 900); ctx.lineTo(40, 900); ctx.lineTo(60, 520); ctx.closePath(); ctx.fill();
  person = (await assets.save(await c.encode('png'))).src;
  // A plain photo (no cut-out) for framed and full-bleed treatments.
  const p = createCanvas(600, 800);
  const pc = p.getContext('2d');
  pc.fillStyle = '#9aa7b4'; pc.fillRect(0, 0, 600, 800);
  pc.fillStyle = '#2c3e50'; pc.fillRect(150, 200, 300, 600);
  photo = (await assets.save(await p.encode('png'))).src;
});

const blank = (bg = '#F4F6F8'): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 'p', name: 'p', preset: 'poster',
  canvas: { width: 1080, height: 1528, background: { type: 'solid', color: bg } },
  layers: [], version: 0, createdAt: '', updatedAt: '',
});
const t = (id: string, text: string, x: number, y: number, w: number, h: number, size: number, extra: Record<string, unknown> = {}): Operation =>
  ({ op: 'add', layer: { type: 'text', id, text, x, y, width: w, height: h, fontSize: size, fontFamily: 'Montserrat', fontWeight: 700, align: 'left', fill: { type: 'solid', color: '#0F233C' }, ...extra } });

/** The Meridian Advisory poster as Calque produced it (13 Dec 2026), with a synthetic cut-out in place of the photo. */
function meridian(fix: { title?: string; cities?: string; subject?: Record<string, unknown>; extra?: Operation[] } = {}) {
  return applyOps(blank(), [
    { op: 'add', layer: { type: 'shape', id: 'panel', shape: 'rect', x: 560, y: 200, width: 448, height: 1080, fill: { type: 'solid', color: '#E8EDF2' } } },
    t('brand', 'MERIDIAN ADVISORY', 132, 84, 380, 36, 24, { fontWeight: 800, letterSpacing: 0.1 }),
    t('cities', fix.cities ?? 'NEW YORK  •  CHICAGO', 628, 84, 380, 36, 24, { align: 'right', fill: { type: 'solid', color: '#475569' } }),
    t('kicker', 'CORPORATE STRATEGY', 72, 210, 420, 36, 24, { fill: { type: 'solid', color: '#0D7C72' } }),
    t('title', 'Capital\nFor Scale', 72, 266, 476, 220, 96, { fontFamily: 'DM Serif Display', fontWeight: 400, lineHeight: 0.98,
      spans: [{ text: 'Capital\n' }, { text: fix.title ?? 'For Scale.', color: '#0D7C72' }] }),
    t('lead', 'M&A and capital advisory for U.S. leaders.', 72, 504, 456, 100, 26, { fontWeight: 400, lineHeight: 1.4 }),
    t('cta', 'Schedule a Briefing', 72, 934, 340, 40, 24, { align: 'center', fill: { type: 'solid', color: '#FFFFFF' } }),
    { op: 'add', layer: { type: 'image', id: 'subject', src: person, originalSrc: photo, fit: 'fill', x: 440, y: 379, width: 640, height: 901,
      shadow: { x: -8, y: 12, blur: 28, color: 'rgba(15,35,60,0.14)' }, ...fix.subject } },
    t('footer', '350 Madison Ave, NYC', 72, 1387, 300, 34, 24, { fontWeight: 400 }),
    ...(fix.extra ?? []),
  ]).doc;
}
const codes = async (doc: Document, niche?: string, style?: string) => (await analyze(doc, niche, style)).issues.map((i) => i.code);

test('the Meridian poster: headline full stop, separator dot and hard cut-out edge are reported', async () => {
  const c = await codes(meridian());
  assert.ok(c.includes('slop_headline_period'), c.join());
  assert.ok(c.includes('slop_separator'), c.join());
  assert.ok(c.includes('cutout_hard_edge'), c.join());
});

test('the fixed Meridian poster raises none of them', async () => {
  const doc = meridian({ title: 'For Scale', cities: 'NEW YORK & CHICAGO', subject: { y: 1528 - 901 } });
  const c = await codes(doc);
  for (const code of ['slop_headline_period', 'slop_separator', 'cutout_hard_edge']) assert.ok(!c.includes(code), `${code} in ${c.join()}`);
});

test('a hard cut hidden behind an opaque band, or melted with gradientFade, is fine', async () => {
  const band = meridian({ extra: [{ op: 'add', layer: { type: 'shape', id: 'band', shape: 'rect', x: 0, y: 1240, width: 1080, height: 288, fill: { type: 'solid', color: '#0F233C' } } }] });
  assert.ok(!(await codes(band)).includes('cutout_hard_edge'));
  const fade = meridian({ subject: { gradientFade: { direction: 'bottom', start: 70, intensity: 100 } } });
  assert.ok(!(await codes(fade)).includes('cutout_hard_edge'));
});

test('periods in running text, abbreviations and 24/7 are not tics', () => {
  assert.equal(endsWithPeriod('For Scale.'), true);
  assert.equal(endsWithPeriod('Capital.'), true);
  assert.equal(endsWithPeriod('U.S.'), false);
  assert.equal(endsWithPeriod('Paris, etc.'), false);
  assert.equal(endsWithPeriod('Bientôt...'), false);
  assert.equal(endsWithPeriod('For Scale'), false);
});

test('a running sentence keeps its period, a button does not', async () => {
  const doc = applyOps(blank(), [
    t('title', 'Grande ouverture', 72, 200, 900, 140, 110),
    t('body', 'Venez découvrir notre nouvelle boutique au centre-ville, ouverte tous les jours de 8 h à 20 h.', 72, 400, 800, 120, 30, { fontWeight: 400 }),
    t('info', 'Ouvert 24/7', 72, 600, 400, 40, 28, { fontWeight: 400 }),
  ]).doc;
  const c = await codes(doc);
  assert.ok(!c.includes('slop_headline_period'), c.join());
  assert.ok(!c.includes('slop_separator'), c.join());
  const btn = applyOps(doc, [t('btn', 'Réserver.', 72, 800, 300, 50, 28)]).doc;
  assert.ok((await codes(btn)).includes('slop_headline_period'));
});

test('every niche has 2 or 3 art styles, each with sources and checks', () => {
  assert.ok(NICHES.some((n) => n.id === 'retail_promo'));
  for (const n of NICHES) {
    assert.ok((n.styles?.length ?? 0) >= 2 && (n.styles?.length ?? 0) <= 3, n.id);
    const ids = new Set(n.styles!.map((s) => s.id));
    assert.equal(ids.size, n.styles!.length, n.id);
    for (const s of n.styles!) {
      assert.ok(s.sources.length && s.sources.every((r) => r.url.startsWith('https://')), `${n.id}/${s.id}`);
      assert.ok(Object.keys(s.expect).length, `${n.id}/${s.id}`);
      assert.ok(!/—/.test(JSON.stringify(s)), `long dash in ${n.id}/${s.id}`);
    }
    assert.match(nicheCard(n), /Art styles of this niche/);
  }
  const r = resolveNiche('finance_b2b', 'swiss_corporate');
  assert.equal(r?.activeStyle?.id, 'swiss_corporate');
  assert.equal(r?.expect.photo, 'framed');
});

test('the declared art style checks the photo treatment and title case', async () => {
  const doc = meridian({ title: 'For Scale', cities: 'NEW YORK & CHICAGO', subject: { y: 1528 - 901 } });
  assert.ok((await codes(doc, 'finance_b2b', 'swiss_corporate')).includes('niche_photo'), 'a cut-out is not a framed photo');
  const framed = meridian({ title: 'For Scale', cities: 'NEW YORK & CHICAGO',
    subject: { src: photo, originalSrc: null, fit: 'cover', x: 560, y: 200, width: 448, height: 1080, shadow: null } });
  const c = await codes(framed, 'finance_b2b', 'swiss_corporate');
  for (const code of ['niche_photo', 'niche_title_case', 'cutout_hard_edge', 'slop_headline_period']) assert.ok(!c.includes(code), `${code} in ${c.join()}`);

  const fight = applyOps(blank('#0E1012'), [
    t('title', 'Grande soirée de boxe', 72, 160, 936, 300, 120, { fontFamily: 'Anton', fontWeight: 400, fill: { type: 'solid', color: '#F2F2F0' } }),
  ]).doc;
  const f = await codes(fight, 'combat_sport', 'fight_night');
  assert.ok(f.includes('niche_title_case'), f.join());
  assert.ok(f.includes('niche_photo'), f.join());
  assert.ok(f.includes('niche_image_share'), f.join());
});

test('the art direction stored on the project drives the checks without passing it again', async () => {
  const doc = applyOps(meridian({ title: 'For Scale', cities: 'NEW YORK & CHICAGO', subject: { y: 1528 - 901 } }),
    [{ op: 'set_canvas', art: { niche: 'finance_b2b', style: 'swiss_corporate' } }]).doc;
  assert.deepEqual(doc.art, { niche: 'finance_b2b', style: 'swiss_corporate' });
  assert.ok((await codes(doc)).includes('niche_photo'));
});
