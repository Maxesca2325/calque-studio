import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GlobalFonts } from '@napi-rs/canvas';
import { FONTS_DIR } from './paths';

export interface FontFamily {
  family: string;
  category: string;
  weights: { weight: number; file: string }[];
}

export const FONT_CATALOGUE: FontFamily[] = JSON.parse(readFileSync(join(FONTS_DIR, 'fonts.json'), 'utf8'));

export const KNOWN_FONTS = new Map(FONT_CATALOGUE.map((f) => [f.family, f.weights.map((w) => w.weight)]));

let registered = false;
export function registerFonts() {
  if (registered) return;
  for (const f of FONT_CATALOGUE) {
    for (const w of f.weights) GlobalFonts.registerFromPath(join(FONTS_DIR, w.file), f.family);
  }
  registered = true;
}
