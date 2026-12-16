import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './paths';

const pub = join(ROOT, 'web', 'public');

// Width, height and colour type straight from a PNG's IHDR chunk.
const png = (file: string) => {
  const b = readFileSync(join(pub, file));
  assert.equal(b.subarray(1, 4).toString('latin1'), 'PNG', `${file} is not a PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25] };
};

test('the installed app is named Stak and uses its logo icons', () => {
  const manifest = JSON.parse(readFileSync(join(pub, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'Stak');
  assert.equal(manifest.display, 'standalone');
  const purposes = new Set<string>();
  for (const icon of manifest.icons) {
    const file = icon.src.replace(/^\//, '');
    // "/icons/" is the Iconify route of the server: app icons must not live there.
    assert.ok(!icon.src.startsWith('/icons/'), icon.src);
    const { width, height } = png(file);
    assert.equal(`${width}x${height}`, icon.sizes, file);
    purposes.add(icon.purpose);
  }
  assert.ok(purposes.has('any') && purposes.has('maskable'));
  assert.ok(manifest.icons.some((i: { sizes: string }) => i.sizes === '512x512'));
  assert.ok(manifest.icons.some((i: { sizes: string }) => i.sizes === '192x192'));

  // iOS draws the apple-touch-icon itself: 180 px, no transparency.
  const apple = png('apple-touch-icon.png');
  assert.deepEqual([apple.width, apple.height], [180, 180]);
  assert.equal(apple.colorType, 2, 'apple-touch-icon must be RGB without alpha');
  assert.ok(existsSync(join(pub, 'favicon.ico')));

  const html = readFileSync(join(ROOT, 'web', 'index.html'), 'utf8');
  for (const tag of ['rel="manifest" href="/manifest.webmanifest"', 'rel="apple-touch-icon" href="/apple-touch-icon.png"', 'href="/favicon.ico"'])
    assert.ok(html.includes(tag), tag);
});


test('installed-app transfer copy is generic for Android and iOS browsers', () => {
  const home = readFileSync(join(ROOT, 'web', 'src', 'Home.tsx'), 'utf8');
  assert.ok(home.includes('sur Android ou iOS'));
  assert.ok(home.includes('stockage séparé de ton navigateur'));
  assert.ok(home.includes('Tes projets du navigateur'));
  assert.ok(!home.includes('Safari'));
  assert.ok(!home.includes('écran d’accueil iPhone'));
});
