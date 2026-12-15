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

test('fill-in zones: [Prix] in a layer marked fillIn is allowed and listed, not slop', async () => {
  const doc = applyOps(blank('instagram_portrait', 1080, 1350, '#f4f7fb'), [
    text('title', 96, 120, 800, 160, 120, { text: 'Pwomosyon', align: 'left', fontFamily: 'Montserrat' }),
    text('price', 96, 400, 600, 100, 72, { text: '[Prix]', align: 'left', fontFamily: 'Montserrat', fillIn: true }),
    text('date', 96, 560, 600, 60, 36, { text: "Jusqu'au [date]", align: 'left', fontFamily: 'Montserrat', fontWeight: 400, fillIn: true }),
  ]).doc;
  const c = await codes(doc);
  assert.ok(!c.includes('error:slop_placeholder'), c.join());
  assert.ok(c.includes('hint:fill_in_zone'), c.join());
  const unmarked = applyOps(doc, [{ op: 'update', id: 'price', props: { fillIn: false } }]).doc;
  assert.ok((await codes(unmarked)).includes('error:slop_placeholder'));
});

test('a 28 px subtitle on a 1080 flyer follows the card (24-34 px) without text_too_small', async () => {
  for (const [preset, w, h] of [['instagram_portrait', 1080, 1350], ['poster', 1080, 1528]] as const) {
    const doc = applyOps(blank(preset, w, h, '#f4f7fb'), [
      text('title', 96, 120, 800, 160, 120, { text: 'Pwomosyon', align: 'left', fontFamily: 'Montserrat' }),
      text('sub', 96, 320, 800, 60, 28, { text: 'Achte. Peye. Resevwa.', align: 'left', fontWeight: 400, lineHeight: 1.35 }),
    ]).doc;
    const c = await codes(doc);
    assert.ok(!c.some((x) => x.endsWith(':text_too_small')), `${preset}: ${c.join()}`);
  }
  const tiny = applyOps(blank('instagram_portrait', 1080, 1350, '#f4f7fb'), [
    text('sub', 96, 320, 800, 60, 18, { text: 'Trop petit', align: 'left', fontWeight: 400, lineHeight: 1.35 }),
  ]).doc;
  assert.ok((await codes(tiny)).includes('warning:text_too_small'));
});

test('a date written over its clock icon is reported', async () => {
  const icon = (x: number) => ({ op: 'add' as const, layer: { type: 'icon' as const, id: 'clock', iconName: 'mdi:clock-outline', x, y: 600, width: 40, height: 40, color: '#1D4ED8' } });
  const date = text('date', 100, 590, 500, 60, 36, { text: 'Jusqu\'au 20 décembre', align: 'left', fontWeight: 700 });
  const over = applyOps(blank('instagram_portrait', 1080, 1350, '#f4f7fb'), [icon(100), date]).doc;
  assert.ok((await codes(over)).includes('warning:text_over_icon'));
  const apart = applyOps(blank('instagram_portrait', 1080, 1350, '#f4f7fb'), [icon(100),
    text('date', 156, 590, 500, 60, 36, { text: 'Jusqu\'au 20 décembre', align: 'left', fontWeight: 700 })]).doc;
  assert.ok(!(await codes(apart)).includes('warning:text_over_icon'));
});

test('near_alignment ignores soft glows and cut-out products, keeps real blocks', async () => {
  const doc = applyOps(blank('instagram_portrait', 1080, 1350, '#0b1340'), [
    { op: 'add', layer: { type: 'shape', id: 'halo', shape: 'ellipse', x: 99, y: 500, width: 600, height: 600, blendMode: 'screen',
      fill: { type: 'radial', stops: [{ offset: 0, color: '#3D63FF80' }, { offset: 1, color: '#3D63FF00' }] } } },
    text('title', 96, 120, 800, 160, 120, { text: 'Pwomosyon', align: 'left', fontFamily: 'Montserrat', fill: { type: 'solid', color: '#ffffff' } }),
  ]).doc;
  assert.ok(!(await codes(doc)).includes('warning:near_alignment'));
  const panel = applyOps(doc, [{ op: 'add', layer: { type: 'shape', id: 'panel', shape: 'rect', x: 101, y: 900, width: 500, height: 200, fill: { type: 'solid', color: '#1D4ED8' } } }]).doc;
  assert.ok((await codes(panel)).includes('warning:near_alignment'));
});

test('dark label colour on buttons is not counted as an overused accent', async () => {
  const btn = (id: string, y: number) => [
    { op: 'add' as const, layer: { type: 'shape' as const, id: `${id}_bg`, shape: 'rect', x: 96, y, width: 600, height: 100, radius: 50, fill: { type: 'solid', color: '#F2B705' } } },
    text(`${id}_txt`, 130, y + 20, 520, 60, 36, { text: id, align: 'left', fill: { type: 'solid', color: '#1D3A8A' } }),
  ];
  const doc = applyOps(blank('instagram_portrait', 1080, 1350, '#f4f7fb'), [
    text('title', 96, 100, 800, 160, 120, { text: 'Pwomosyon', align: 'left', fontFamily: 'Montserrat' }),
    ...btn('WhatsApp', 500), ...btn('Livraison', 700), ...btn('Boutique', 900),
  ]).doc;
  assert.ok(!(await codes(doc)).includes('warning:too_many_accents'), (await codes(doc)).join());
});

test('contrast of a tilted word on a round badge is measured under its letters', async () => {
  const doc = applyOps(blank('instagram_portrait', 1080, 1350, '#060B26'), [
    { op: 'add', layer: { type: 'shape', id: 'badge', shape: 'ellipse', x: 96, y: 400, width: 300, height: 300, fill: { type: 'solid', color: '#F2B705' } } },
    text('badge_txt', 86, 480, 320, 140, 72, { text: '-30 %', align: 'center', rotation: -12, fontWeight: 900, fill: { type: 'solid', color: '#060B26' } }),
  ]).doc;
  assert.ok(!(await codes(doc)).includes('error:low_contrast'));
  const offBadge = applyOps(doc, [{ op: 'update', id: 'badge_txt', props: { x: 600, y: 900 } }]).doc;
  assert.ok((await codes(offBadge)).includes('error:low_contrast'));
});

test('a text added without align is left-aligned', () => {
  const doc = applyOps(blank('instagram_post', 1080, 1080), [text('t', 96, 96, 600, 100, 60)]).doc;
  const t = doc.layers[0];
  assert.equal(t.type === 'text' && t.align, 'left');
});

test('two flush-left texts of different lengths are not "almost centred"', async () => {
  const doc = applyOps(blank('poster', 1080, 1528, '#f4f7fb'), [
    text('title', 72, 120, 936, 150, 124, { text: 'Pwomosyon', align: 'left', fontFamily: 'Montserrat' }),
    text('old', 72, 700, 520, 50, 36, { text: '[Ancien prix]', align: 'left', fontWeight: 400, fillIn: true }),
    text('new', 72, 760, 560, 90, 64, { text: '[Prix]', align: 'left', fillIn: true }),
  ]).doc;
  assert.ok(!(await codes(doc)).includes('warning:near_alignment'), (await codes(doc)).join());
});

test('RTL Arabic: cafe style accepts Cairo and caps checks ignore caseless script', async () => {
  const arabic = 'افتتاح مقهى جديد في المدينة مع قهوة مختصة وحلويات طازجة كل يوم مرحبا بكم جميعا';
  const doc = applyOps(blank('instagram_portrait', 1080, 1350, '#F4EDE3'), [
    text('title', 220, 140, 760, 220, 96, { text: 'افتتاح المقهى', align: 'right', fontFamily: 'Cairo', fontWeight: 800 }),
    text('body', 220, 420, 760, 260, 42, { text: arabic, align: 'right', fontFamily: 'Cairo', fontWeight: 400, lineHeight: 1.4 }),
  ]).doc;
  const c = (await analyze(doc, 'cafe_bakery', 'warm_editorial')).issues.map((i) => i.code);
  assert.ok(!c.includes('niche_title_font'), c.join());
  assert.ok(!c.includes('niche_title_case'), c.join());
  assert.ok(!c.includes('slop_caps_overuse'), c.join());
});

test('hidden text: later opaque shape or photo covering words is reported', async () => {
  const coveredByShape = applyOps(blank('instagram_post', 1080, 1080, '#f6f8fc'), [
    text('title', 96, 120, 700, 160, 120, { text: 'Grande promo', align: 'left', fontFamily: 'Montserrat' }),
    { op: 'add', layer: { type: 'shape', id: 'cover', shape: 'rect', x: 80, y: 100, width: 760, height: 220, fill: { type: 'solid', color: '#111111' } } },
  ]).doc;
  assert.ok((await codes(coveredByShape)).includes('error:text_covered'));

  // Keep the partial case well inside the warning band: font metrics differ across
  // environments and shrink/centre the title, so a cover at y=220 sat at ~38% locally
  // and fell below the 35% threshold in CI. At y=190 it covers roughly 55-65%.
  const partlyCovered = applyOps(blank('instagram_post', 1080, 1080, '#f6f8fc'), [
    text('title', 96, 120, 700, 160, 120, { text: 'Grande promo', align: 'left', fontFamily: 'Montserrat' }),
    { op: 'add', layer: { type: 'shape', id: 'dock', shape: 'rect', x: 80, y: 190, width: 760, height: 120, fill: { type: 'solid', color: '#111111' } } },
  ]).doc;
  const partlyCodes = await codes(partlyCovered);
  assert.ok(partlyCodes.includes('warning:text_covered'), partlyCodes.join());
});
