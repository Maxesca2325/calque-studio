import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../core/ops';
import { SCHEMA_VERSION, type Document } from '../core/schema';
import { analyze } from './renderer';

const blank = (preset: string, width: number, height: number, bg = '#ffffff'): Document => ({
  schemaVersion: SCHEMA_VERSION, id: 'p', name: 'p', preset,
  canvas: { width, height, background: { type: 'solid', color: bg } },
  layers: [], version: 0, createdAt: '', updatedAt: '',
});
const codes = async (doc: Document) => (await analyze(doc)).issues.map((i) => `${i.severity}:${i.code}`);
const text = (id: string, x: number, y: number, w: number, h: number, size: number, extra: Record<string, unknown> = {}) =>
  ({ op: 'add' as const, layer: { type: 'text' as const, id, text: id, x, y, width: w, height: h, fontSize: size, fontFamily: 'Inter', fontWeight: 800, fill: { type: 'solid', color: '#111111' }, ...extra } });

test('a clean poster raises none of the new design warnings', async () => {
  const doc = applyOps(blank('instagram_post', 1080, 1080), [
    text('title', 96, 120, 700, 160, 120, { text: 'Grande promo', align: 'left' }),
    text('sub', 96, 320, 700, 60, 44, { text: 'Tout le magasin', align: 'left', fontWeight: 400 }),
  ]).doc;
  const c = await codes(doc);
  for (const code of ['near_alignment', 'too_many_fonts', 'weak_type_scale', 'no_whitespace', 'too_many_colors', 'print_bleed']) {
    assert.ok(!c.some((x) => x.endsWith(':' + code)), `${code} in ${c.join()}`);
  }
});

test('near alignment, four font families and weak hierarchy are reported', async () => {
  const doc = applyOps(blank('instagram_post', 1080, 1080), [
    text('a', 96, 100, 600, 100, 60, { align: 'left', fontFamily: 'Inter' }),
    text('b', 101, 260, 600, 100, 56, { align: 'left', fontFamily: 'Montserrat', fontWeight: 700 }),
    text('c', 96, 420, 600, 100, 50, { align: 'left', fontFamily: 'Poppins', fontWeight: 600 }),
    text('d', 96, 580, 600, 100, 46, { align: 'left', fontFamily: 'Oswald', fontWeight: 700 }),
  ]).doc;
  const c = await codes(doc);
  assert.ok(c.includes('warning:near_alignment'), c.join());
  assert.ok(c.includes('error:too_many_fonts'), c.join());
  assert.ok(c.includes('warning:weak_hierarchy'), c.join());
  assert.ok(c.includes('warning:weak_type_scale'), c.join());
});

test('long caps body text and long lines are reported', async () => {
  const long = 'Livraison rapide partout dans le pays avec suivi en ligne et service client disponible tous les jours de la semaine pour vous';
  const doc = applyOps(blank('linkedin_post', 1200, 627), [
    text('title', 40, 40, 1100, 140, 96, { text: 'Titre', align: 'left' }),
    text('body', 40, 300, 1120, 200, 32, { text: long.toUpperCase(), align: 'left', fontWeight: 400, lineHeight: 1.4, letterSpacing: 0 }),
  ]).doc;
  const c = await codes(doc);
  assert.ok(c.includes('warning:caps_long'), c.join());
  assert.ok(c.includes('hint:caps_tracking'), c.join());
});

test('print flyer: a background that stops before the edge is an error', async () => {
  const doc = applyOps(blank('flyer_a5', 1748, 2480), [
    { op: 'add', layer: { type: 'shape', id: 'bg', shape: 'rect', x: 30, y: 30, width: 1688, height: 2420, fill: { type: 'solid', color: '#c0392b' } } },
    text('title', 160, 300, 1300, 300, 200, { text: 'Soldes', align: 'left', fill: { type: 'solid', color: '#ffffff' } }),
  ]).doc;
  const c = await codes(doc);
  assert.ok(c.includes('error:print_bleed'), c.join());

  const full = applyOps(doc, [{ op: 'update', id: 'bg', props: { x: 0, y: 0, width: 1748, height: 2480 } }]).doc;
  assert.ok(!(await codes(full)).includes('error:print_bleed'));
});

test('too many words on a TikTok cover', async () => {
  const words = Array.from({ length: 25 }, (_, i) => `mot${i}`).join(' ');
  const doc = applyOps(blank('tiktok_cover', 1080, 1920), [
    text('t', 96, 400, 800, 900, 60, { text: words, align: 'left', lineHeight: 1.1 }),
  ]).doc;
  assert.ok((await codes(doc)).includes('warning:too_many_words_total'));
});

test('agency rules: AI tics, fake shadow, wrapped contact pill and thumbnail photo lock', async () => {
  const doc = applyOps(blank('instagram_post', 1080, 1080), [
    text('title', 96, 100, 800, 200, 120, { text: 'Promo ✦', align: 'left' }),
    text('info', 96, 400, 600, 100, 40, { text: 'Livraison • Retrait • Paiement', align: 'left', fontWeight: 400 }),
    text('tel', 96, 700, 300, 140, 40, { text: 'WhatsApp +509 3712 4567', align: 'left', fontWeight: 600, background: { color: '#1D4ED8', paddingX: 16, paddingY: 8, radius: 30 }, fill: { type: 'solid', color: '#ffffff' } }),
  ]).doc;
  const c = await codes(doc);
  assert.ok(c.includes('warning:ai_tics'), c.join());
  assert.ok(c.includes('warning:pill_wrapped'), c.join());

  const thumb = applyOps(blank('youtube_thumbnail', 1280, 720, '#111111'), [
    text('t', 80, 80, 700, 300, 160, { text: 'TOP 5', fill: { type: 'solid', color: '#ffffff' } }),
  ]).doc;
  assert.ok((await codes(thumb)).includes('warning:thumb_no_photo'));
});

test('get_design_guidelines kinds carry the skill playbooks', async () => {
  const { guidelinesFor } = await import('../core/guidelines');
  assert.match(guidelinesFor('youtube_thumbnail'), /YT-1/);
  assert.match(guidelinesFor(undefined, 'ad'), /AD-1/);
  assert.match(guidelinesFor('flyer_a5'), /Sub-niche matrix/);
  assert.match(guidelinesFor('carousel'), /01 of 06/);
  assert.doesNotMatch(guidelinesFor('logo'), /Sub-niche matrix/);
});

test('niche checks: wellness on a dark neon design, tech on warm beige', async () => {
  const dark = applyOps(blank('instagram_post', 1080, 1080, '#0E1012'), [
    text('title', 96, 120, 800, 200, 120, { text: 'Pilates', align: 'left', fontFamily: 'Bangers', fontWeight: 400, fill: { type: 'solid', color: '#ffffff' }, glow: { color: '#ff00ff', blur: 20, strength: 2 } }),
  ]).doc;
  const c = (await analyze(dark, 'wellness')).issues.map((i) => i.code);
  for (const code of ['niche_title_font', 'niche_effects', 'niche_background']) assert.ok(c.includes(code), `${code} in ${c.join()}`);
  assert.ok(!(await analyze(dark)).issues.some((i) => i.code.startsWith('niche_')), 'no niche checks without a niche');

  const beige = applyOps(blank('instagram_post', 1080, 1080, '#F4F1EA'), [
    text('title', 96, 120, 800, 200, 120, { text: 'iPhone 15', align: 'left', fontFamily: 'Montserrat' }),
  ]).doc;
  assert.ok((await analyze(beige, 'tech_showroom')).issues.some((i) => i.code === 'niche_warm_beige'));
});

test('get_design_guidelines niche card carries world references with sources', async () => {
  const { guidelinesFor } = await import('../core/guidelines');
  const g = guidelinesFor('flyer_a5', undefined, 'haitian_culture');
  assert.match(g, /Haitian Vodou flags/);
  assert.match(g, /https:\/\/en\.wikipedia\.org\/wiki\/Haitian_Vodou_art/);
  assert.doesNotMatch(g, /Sub-niche matrix/);
  assert.match(guidelinesFor(), /Niche cards/);
});

test('anti-slop: a typical AI template raises the slop codes and a score', async () => {
  const card = (id: string, x: number) => ({ op: 'add' as const, layer: { type: 'shape' as const, id, shape: 'rect' as const, x, y: 600, width: 280, height: 300, radius: 16,
    fill: { type: 'solid' as const, color: '#1b1f3a' }, shadow: { color: 'rgba(0,0,0,0.3)', blur: 20, x: 0, y: 8 } } });
  const doc = applyOps(blank('instagram_post', 1080, 1080, '#0b1020'), [
    { op: 'add', layer: { type: 'shape', id: 'grad', shape: 'rect', x: 100, y: 80, width: 880, height: 200, radius: 24,
      fill: { type: 'linear', angle: 0, stops: [{ offset: 0, color: '#7c3aed' }, { offset: 1, color: '#2563eb' }] } } },
    text('title', 140, 110, 800, 140, 90, { text: 'Révolutionnez votre business — boostez tout!!', fill: { type: 'solid', color: '#22d3ee' }, glow: { color: '#22d3ee', blur: 20, strength: 2 } }),
    text('sub', 140, 300, 800, 60, 36, { text: 'La solution tout-en-un de pointe', fontWeight: 400, fill: { type: 'solid', color: '#e879f9' }, glow: { color: '#e879f9', blur: 12, strength: 1 } }),
    card('c1', 80), card('c2', 400), card('c3', 720), card('c4', 80), card('c5', 400),
    { op: 'add', layer: { type: 'icon', id: 'ic', iconName: 'mdi:rocket-launch', x: 500, y: 960, width: 60, height: 60, color: '#ffffff' } },
  ]).doc;
  const c = await codes(doc);
  for (const code of ['warning:slop_ai_gradient', 'warning:slop_dark_neon', 'warning:slop_glow_overuse', 'warning:slop_rounded_cards',
    'warning:slop_exclamation', 'warning:slop_long_dash', 'warning:slop_hollow_copy', 'warning:slop_cliche_icon']) {
    assert.ok(c.includes(code), `${code} missing in ${c.join()}`);
  }
  assert.ok(c.some((x) => x.endsWith(':slop_score')), c.join());
});

test('anti-slop: a clean poster raises no slop code', async () => {
  const doc = applyOps(blank('instagram_post', 1080, 1080, '#f6f8fc'), [
    text('title', 96, 120, 700, 160, 120, { text: 'Grande promo', align: 'left', fontFamily: 'Montserrat' }),
    text('sub', 96, 320, 700, 60, 44, { text: 'Tout le magasin à -30 % jusqu\'au 20 décembre', align: 'left', fontWeight: 400 }),
  ]).doc;
  const c = await codes(doc);
  assert.deepEqual(c.filter((x) => x.includes(':slop_')), []);
});

test('anti-slop: placeholder text is an error', async () => {
  const doc = applyOps(blank('instagram_post', 1080, 1080, '#f6f8fc'), [
    text('title', 96, 120, 700, 160, 120, { text: 'Votre titre ici', align: 'left', fontFamily: 'Montserrat' }),
  ]).doc;
  assert.ok((await codes(doc)).includes('error:slop_placeholder'));
});

test('get_skill_rules text covers every skill and keeps the full matrix', async () => {
  const { SKILL_RULES, skillRulesPart } = await import('../core/skillRules');
  assert.deepEqual(Object.keys(SKILL_RULES), ['art_director', 'flyer', 'ad', 'thumbnail', 'story', 'carousel', 'editorial', 'logo']);
  const flyer = SKILL_RULES.flyer;
  for (const s of ['Pilates, Yoga', 'Musculation', 'Clinique, Dentiste', '#F7F4EF', '#6B1118', 'LES 12 BLUEPRINTS', 'Audit binaire strict (15 points']) assert.ok(flyer.includes(s), s);
  for (const v of Object.values(SKILL_RULES)) { assert.ok(!v.includes('~/workspace')); assert.ok(!v.includes('—')); }
  const p1 = skillRulesPart('flyer', 1);
  assert.ok(p1.parts >= 2);
  let joined = '';
  for (let i = 1; i <= p1.parts; i++) joined += skillRulesPart('flyer', i).text;
  assert.equal(joined.trimEnd(), flyer.trimEnd());
});
