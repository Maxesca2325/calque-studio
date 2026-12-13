// The finished templates shipped with the app: one per art style of every niche, plus the four showcases.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { parseStak, type StakFile } from '../core/stak';
import { ART_STYLES } from '../core/artStyles';
import { flattenLayers } from '../core/render';
import { Assets } from './assets';
import { LocalFiles } from './files';
import { useAssets, renderToBuffer, lint } from './renderer';
import { TEMPLATES_DIR } from './paths';
import { listTemplates } from './stak';
import { remapAssets } from '../core/stak';

const stakes = new Map<string, StakFile>();
let assets: Assets;

/** A stand-in photo at the real size: fine detail, so the sharpness checks see a real photo. Cut-outs get a silhouette. */
function standIn(w: number, h: number, cut: boolean) {
  const c = createCanvas(w, h);
  const x = c.getContext('2d');
  if (cut) {
    x.beginPath();
    x.ellipse(w / 2, h * 0.22, w * 0.18, h * 0.13, 0, 0, Math.PI * 2);
    x.rect(w * 0.15, h * 0.36, w * 0.7, h * 0.64);
    x.clip();
  }
  x.fillStyle = '#7d7468'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 1500; i++) {
    x.fillStyle = `hsl(${(i * 37) % 360},55%,${30 + (i % 5) * 10}%)`;
    x.fillRect((i * 97) % w, (i * 53) % h, 3 + (i % 9), 3 + ((i * 3) % 11));
  }
  return cut ? c.toBuffer('image/png') : c.toBuffer('image/jpeg');
}

before(async () => {
  for (const f of (await readdir(TEMPLATES_DIR)).filter((n) => n.endsWith('.stak'))) {
    stakes.set(f.slice(0, -5), parseStak(JSON.parse(await readFile(join(TEMPLATES_DIR, f), 'utf8'))));
  }
  const dir = await mkdtemp(join(tmpdir(), 'calque-tpl-'));
  const files = new LocalFiles({ asset: join(dir, 'assets'), export: join(dir, 'exports') });
  assets = new Assets(files);
  for (const s of stakes.values()) {
    for (const a of s.assets) {
      if (await assets.has(a.src)) continue;
      const name = a.src.slice('/assets/'.length);
      // An uncut original used as a plain photo carries no size: a full-size photo stands in.
      await files.put('asset', name, name.endsWith('.png') ? 'image/png' : 'image/jpeg', standIn(a.width ?? 1400, a.height ?? 2100, name.endsWith('.png')));
    }
  }
  useAssets(assets);
});

test('every art style of every niche has its finished template', async () => {
  for (const [niche, styles] of Object.entries(ART_STYLES)) {
    for (const st of styles) {
      const s = stakes.get(`${niche}--${st.id}`);
      assert.ok(s, `no template for ${niche}/${st.id}`);
      assert.equal(s.meta.niche, niche);
      assert.equal(s.meta.style, st.id);
    }
  }
  for (const id of ['01-youtube-miniature', '02-affiche-sport', '03-flyer-produit', '04-cover-tiktok']) assert.ok(stakes.has(id), id);
  const fast = await listTemplates({ niche: 'fast_food' });
  assert.deepEqual(fast.map((t) => t.style).sort(), ['appetite_hero', 'street_painted']);
  assert.ok(fast.every((t) => t.fillIn > 0));
  assert.equal((await listTemplates({ format: 'tiktok_cover' }))[0]?.id, '04-cover-tiktok');
});

test('templates are ready to fill: no invented details, no AI tics, photos marked to replace', () => {
  for (const [id, s] of stakes) {
    const layers = flattenLayers(s.document.layers);
    const texts = layers.filter((l) => l.type === 'text');
    for (const t of texts) {
      assert.doesNotMatch(t.text, /[—–•✦|]|\p{Extended_Pictographic}/u, `${id}/${t.id}: ${t.text}`);
      assert.ok((t.text.match(/!/g) ?? []).length <= 1, `${id}/${t.id}`);
      // A price, a phone number or a date is always a fill-in marker, never a made-up value.
      assert.doesNotMatch(t.text, /\d+\s?(€|\$|HTG|gdes?)|\+?\d{3}[ .]?\d{2,4}[ .]?\d{4}|\d{1,2}\/\d{1,2}/i, `${id}/${t.id}: ${t.text}`);
    }
    assert.ok(texts.some((t) => t.type === 'text' && t.fillIn), `${id}: no fill-in zone`);
    for (const l of layers) if (l.type === 'image') assert.ok(l.fillIn, `${id}/${l.id}: photo not marked to replace`);
    for (const a of s.assets) assert.ok(a.url?.startsWith('https://'), `${id}: ${a.src} has no download address`);
  }
});

test('templates render with no error once their photos are there', async () => {
  for (const [id, s] of stakes) {
    const d = remapAssets(s.document, new Map());
    const doc = {
      schemaVersion: 1, id: 't', name: s.meta.name, preset: d.preset, version: 0, createdAt: '', updatedAt: '',
      canvas: d.canvas, layers: d.layers, ...(s.meta.niche ? { art: { niche: s.meta.niche, style: s.meta.style } } : {}),
    } as Parameters<typeof lint>[0];
    const { result } = await renderToBuffer(doc, 0.25, 'png');
    const errors = lint(doc, result).filter((i) => i.severity === 'error');
    assert.deepEqual(errors.map((e) => `${e.code}${e.layerId ? `(${e.layerId})` : ''}`), [], id);
  }
});
