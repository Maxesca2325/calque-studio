import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { buildField, applyMaterial, renderSdfInnerStroke } from './sdf';

const W = 60, H = 60; // a 40×40 opaque square centred in [10,50): centre→edge distance = 20px

function square(color = '#646464') {
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(10, 10, 40, 40);
  return { ctx, img: ctx.getImageData(0, 0, W, H) as unknown as ImageData };
}

const px = (img: ImageData, x: number, y: number) => {
  const p = (y * W + x) * 4;
  return [img.data[p], img.data[p + 1], img.data[p + 2], img.data[p + 3]];
};

test('buildField gives the distance to the nearest glyph edge, largest at the centre', () => {
  const { img } = square();
  const f = buildField(img.data, W, H);
  assert.ok(f.max > 18 && f.max <= 21, `centre distance ≈20, got ${f.max}`);
  const dc = f.dist[30 * W + 30];
  const de = f.dist[30 * W + 12]; // 2px inside the left edge
  assert.ok(dc > 18, `centre dist large, got ${dc}`);
  assert.ok(de > 0 && de < 4, `near-edge dist small, got ${de}`);
  assert.equal(f.dist[2 * W + 2], 0, 'outside the glyph is 0');
});

test('applyMaterial relights the face inside the glyph and leaves the outside transparent', () => {
  const { img } = square();
  const f = buildField(img.data, W, H);
  const before = px(img, 30, 30);
  applyMaterial(img, f, { type: 'balloon', gloss: 0.9, lightAngle: 135 });
  const after = px(img, 30, 30);
  assert.notDeepEqual(after.slice(0, 3), before.slice(0, 3), 'centre pixel was shaded');
  const sum = (c: number[]) => c[0] + c[1] + c[2];
  const lit = sum(px(img, 16, 16));   // top-left rim, facing the 135° light
  const dark = sum(px(img, 44, 44));  // bottom-right rim, away from the light
  assert.ok(lit > dark, `dome lit toward the light: lit ${lit} > dark ${dark}`);
  assert.equal(px(img, 2, 2)[3], 0, 'pixels outside the glyph stay transparent');
});

test('renderSdfInnerStroke paints a contour parallel to the edge at the given inset', () => {
  const { img } = square();
  const f = buildField(img.data, W, H);
  renderSdfInnerStroke(img, f, { r: 255, g: 0, b: 0, a: 1 }, 4, 10, null, 1);
  const ring = px(img, 20, 30); // 10px inside the left edge → on the contour
  assert.ok(ring[0] > 180 && ring[1] < 90, `contour pixel is red, got ${ring}`);
  const centre = px(img, 30, 30); // 20px in → well past the contour
  assert.ok(centre[0] < 140, `centre is untouched by the inset contour, got ${centre}`);
});
