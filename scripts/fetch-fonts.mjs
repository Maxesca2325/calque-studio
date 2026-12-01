// Downloads the bundled font catalogue as TTF (old User-Agent makes Google Fonts serve TTF)
// so the editor (@font-face) and the server renderer (Skia) use the exact same files.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'fonts');

const CATALOGUE = [
  ['Anton', 'display', [400]],
  ['Bebas Neue', 'display', [400]],
  ['Montserrat', 'sans', [400, 700, 800, 900]],
  ['Poppins', 'sans', [400, 600, 800]],
  ['Inter', 'sans', [400, 600, 800]],
  ['Oswald', 'condensed', [500, 700]],
  ['Teko', 'condensed', [500, 700]],
  ['Barlow Condensed', 'condensed', [700, 900]],
  ['Archivo Black', 'display', [400]],
  ['Rubik', 'sans', [500, 800]],
  ['Bangers', 'comic', [400]],
  ['Luckiest Guy', 'comic', [400]],
  ['Lilita One', 'display', [400]],
  ['Bungee', 'display', [400]],
  ['Russo One', 'display', [400]],
  ['Righteous', 'display', [400]],
  ['Black Ops One', 'display', [400]],
  ['Bowlby One', 'streetwear', [400]],
  ['Sedgwick Ave Display', 'streetwear', [400]],
  ['Playfair Display', 'serif', [700, 900]],
  ['DM Serif Display', 'serif', [400]],
  ['Cinzel', 'serif', [700]],
  ['Lobster', 'script', [400]],
  ['Pacifico', 'script', [400]],
  ['Caveat', 'handwriting', [700]],
  ['Permanent Marker', 'handwriting', [400]],
  ['Special Elite', 'typewriter', [400]],
  ['Creepster', 'horror', [400]],
  ['Nosifer', 'horror', [400]],
  ['Cairo', 'arabic', [400, 800]],
];

const slug = (s) => s.toLowerCase().replace(/\s+/g, '-');

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

const manifest = [];
await mkdir(root, { recursive: true });

for (const [family, category, weights] of CATALOGUE) {
  const query = `family=${family.replace(/ /g, '+')}:wght@${weights.join(';')}`;
  const css = await (await fetch(`https://fonts.googleapis.com/css2?${query}`, {
    headers: { 'User-Agent': 'Mozilla/4.0' },
  })).text();
  const faces = [...css.matchAll(/font-weight:\s*(\d+);[\s\S]*?src:\s*url\(([^)]+\.ttf)\)/g)];
  if (!faces.length) throw new Error(`No TTF for ${family}`);
  const entry = { family, category, weights: [] };
  for (const [, weight, url] of faces) {
    const file = `${slug(family)}-${weight}.ttf`;
    const dest = join(root, file);
    if (!(await exists(dest))) {
      const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
      await writeFile(dest, buf);
    }
    entry.weights.push({ weight: Number(weight), file });
  }
  manifest.push(entry);
  console.log(`${family}: ${entry.weights.map((w) => w.weight).join(', ')}`);
}

await writeFile(join(root, 'fonts.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`${manifest.length} families written to fonts/fonts.json`);
