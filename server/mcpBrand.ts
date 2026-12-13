import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Color, type Document } from '../core/schema';
import { applyBrand, brandBrief, brandIssues, tone, type BrandKit } from '../core/brand';
import { parseColor, toHex } from '../core/color';
import type { Issue } from '../core/lint';
import type { Runtime } from './runtime';
import { brandId } from './brands';
import { extractPalette } from './imageanalysis';
import { analyze, imageSize } from './renderer';
import { FONT_CATALOGUE, KNOWN_FONTS } from './fonts';

type Json = (data: unknown) => { content: { type: 'text'; text: string }[] };
type Guard = <T>(fn: () => Promise<T>) => Promise<T | { isError: boolean; content: { type: 'text'; text: string }[] }>;

const FontInput = z.object({ family: z.string(), weight: z.number().int().min(100).max(900).optional() });

/** The kit's issues for a project attached to one (or a warning when the kit was deleted). */
export async function brandCheck(rt: Runtime, doc: Document): Promise<Issue[]> {
  if (!doc.brand) return [];
  const kit = await rt.brands.find(doc.brand);
  if (!kit) return [{ severity: 'warning', code: 'brand_unknown', message: `Le projet est rattaché au kit de marque « ${doc.brand} », introuvable (supprimé ?). list_brand_kits, puis set_canvas brand.` }];
  return brandIssues(doc, kit);
}

function checkFont(f: { family: string; weight?: number }, fallbackWeight: number) {
  const weights = KNOWN_FONTS.get(f.family);
  if (!weights) throw new Error(`Unknown font "${f.family}". Fonts: ${FONT_CATALOGUE.map((x) => x.family).join(', ')}.`);
  const want = f.weight ?? fallbackWeight;
  const weight = weights.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), weights[0]);
  return { family: f.family, weight };
}

/** Primary / secondary / accent from a logo palette: the chromatic colours by coverage. */
function colorsFromPalette(colors: string[]) {
  const chroma = colors.filter((c) => tone(c) === 'chroma');
  const dark = colors.find((c) => tone(c) === 'dark');
  const out: Record<string, string> = {};
  if (chroma[0]) out.primary = chroma[0];
  if (chroma[1]) out.secondary = chroma[1];
  if (chroma[2]) out.accent = chroma[2];
  if (!out.primary && dark) out.primary = dark;
  if (dark) out.dark = toHex(parseColor(dark));
  return out;
}

export function registerBrandTools(server: McpServer, rt: Runtime, json: Json, guard: Guard, editorUrl: (id: string) => Promise<string>) {
  const { brands, assets, store } = rt;

  const toAsset = async (src: string) => (src.startsWith('/assets/') ? { src, ...(imageSize(src) ?? {}) } : await assets.importFromUrl(src));

  server.registerTool('save_brand_kit', {
    title: 'Save brand kit',
    description: `Saves a client's brand once (logo, colours, fonts, real contact details) so every new design reuses it: create_project(brand), create_from_template(brand), adapt_design and apply_brand_kit put it in place, and render_preview reports off-brand fonts and colours (brand_font, brand_color, brand_logo_missing). Give the logo (an /assets/ src or an image URL): when colours are not given they are taken from the logo. Calling it again with the same id updates the kit (fields not given are kept). Contact details and tagline only as the client gave them, never invented.`,
    inputSchema: {
      name: z.string().min(1).max(80).describe('Client or brand name, e.g. "Nobody Corp"'),
      id: z.string().max(40).optional().describe('Kit id; default from the name ("nobody-corp")'),
      logo: z.string().optional().describe('Logo for light backgrounds: /assets/... or an http(s) image URL'),
      logo_dark: z.string().optional().describe('Logo version for dark backgrounds, if the client has one'),
      colors: z.object({ primary: Color.optional(), secondary: Color.optional(), accent: Color.optional(), dark: Color.optional(), light: Color.optional() }).optional(),
      title_font: FontInput.optional().describe('Default: Montserrat 800'),
      body_font: FontInput.optional().describe('Default: Inter 400'),
      niche: z.string().max(40).optional(),
      style: z.string().max(40).optional(),
      tagline: z.string().max(140).optional(),
      contact: z.object({ phone: z.string().max(40).optional(), whatsapp: z.string().max(40).optional(), instagram: z.string().max(60).optional(), website: z.string().max(80).optional(), address: z.string().max(140).optional() }).optional(),
      notes: z.string().max(500).optional().describe("Brand rules in the client's words"),
    },
  }, async (a) => guard(async () => {
    const id = a.id ?? brandId(a.name);
    const prev = await brands.find(id);
    const derived: string[] = [];
    let logo = prev?.logo ?? null;
    if (a.logo) {
      const l = await toAsset(a.logo);
      logo = { src: l.src, ...(l.width && l.height ? { width: l.width, height: l.height } : {}) };
    }
    if (a.logo_dark && logo) logo = { ...logo, darkSrc: (await toAsset(a.logo_dark)).src };
    let colors: Record<string, string | undefined> = { ...(prev?.colors ?? {}), ...(a.colors ?? {}) };
    if (!colors.primary && logo) {
      const buf = await assets.getBuffer(logo.src);
      if (buf) {
        const fromLogo = colorsFromPalette((await extractPalette(buf)).colors);
        colors = { ...fromLogo, ...colors };
        derived.push(`couleurs tirées du logo : ${Object.entries(fromLogo).map(([k, v]) => `${k} ${v}`).join(', ')}`);
      }
    }
    if (!colors.primary) throw new Error('Give at least colors.primary or a logo to read the colours from.');
    const kit = await brands.save({
      ...(prev ?? {}), id, name: a.name, logo,
      colors: Object.fromEntries(Object.entries(colors).filter(([, v]) => v)),
      fonts: {
        title: a.title_font ? checkFont(a.title_font, 800) : prev?.fonts.title ?? { family: 'Montserrat', weight: 800 },
        body: a.body_font ? checkFont(a.body_font, 400) : prev?.fonts.body ?? { family: 'Inter', weight: 400 },
      },
      ...(a.niche ? { niche: a.niche } : {}), ...(a.style ? { style: a.style } : {}),
      ...(a.tagline ? { tagline: a.tagline } : {}), ...(a.notes ? { notes: a.notes } : {}),
      contact: { ...(prev?.contact ?? {}), ...(a.contact ?? {}) },
    });
    return json({ saved: kit.id, updated: !!prev, derived, kit, brief: brandBrief(kit),
      next: 'create_project(brand) or create_from_template(brand) for a new design; apply_brand_kit(project_id) for an existing one.' });
  }));

  server.registerTool('list_brand_kits', {
    title: 'List brand kits',
    description: 'Brand kits saved with save_brand_kit (one per client): id, name, colours, fonts, logo.',
    annotations: { readOnlyHint: true },
  }, async () => guard(async () => json((await brands.list()).map((k) => ({ id: k.id, name: k.name, colors: k.colors, fonts: k.fonts, logo: k.logo?.src ?? null, niche: k.niche ?? null, style: k.style ?? null })))));

  server.registerTool('get_brand_kit', {
    title: 'Get brand kit',
    description: 'One brand kit in full, with a short brief to read before designing for that client.',
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => guard(async () => { const kit = await brands.get(id); return json({ kit, brief: brandBrief(kit) }); }));

  server.registerTool('delete_brand_kit', {
    title: 'Delete brand kit',
    description: 'Deletes a brand kit. Only when the user clearly asked to delete that kit. Projects keep their colours and fonts.',
    inputSchema: { id: z.string() },
  }, async ({ id }) => guard(async () => { await brands.remove(id); return json({ deleted: id }); }));

  server.registerTool('apply_brand_kit', {
    title: 'Apply brand kit',
    description: 'Puts an existing design (a template, an old visual) in a client\'s brand in one step: title and text fonts, colours mapped by role (main colour → primary, second → secondary, small accent → accent, darks and lights → the brand neutrals), text ink re-chosen where the new colours would hurt contrast, and the logo swapped or placed in a free corner. The project is attached to the kit, so render_preview keeps checking it. Then render_preview and fix what remains.',
    inputSchema: {
      project_id: z.string(),
      brand: z.string().optional().describe('Brand kit id; default: the kit already attached to the project'),
      add_logo: z.boolean().default(true).describe('Place the logo when the design has none'),
    },
  }, async ({ project_id, brand, add_logo }) => guard(async () => {
    const doc = await store.doc(project_id);
    const id = brand ?? doc.brand;
    if (!id) throw new Error('Give brand (list_brand_kits): this project has no brand kit attached.');
    const kit = await brands.get(id);
    if (kit.logo) await assets.preload([kit.logo.src, ...(kit.logo.darkSrc ? [kit.logo.darkSrc] : [])]);
    const res = await applyKit(rt, doc, kit, add_logo);
    return json({ projectId: project_id, editorUrl: await editorUrl(project_id), ...res });
  }));
}

/** Applies a kit to a project and attaches it; returns what changed and the remaining issues. */
export async function applyKit(rt: Runtime, doc: Document, kit: BrandKit, addLogo = true) {
  const { ops, changes } = applyBrand(doc, kit, { fontWeights: KNOWN_FONTS, addLogo, imageSize });
  const r = await rt.store.mutate(doc.id, [...ops, { op: 'set_canvas', brand: kit.id }], 'agent');
  const { issues: found } = await analyze(r.doc);
  const issues = [...found, ...brandIssues(r.doc, kit)];
  return {
    version: r.doc.version, brand: kit.id, changes,
    errors: issues.filter((i) => i.severity === 'error').length, warnings: issues.filter((i) => i.severity === 'warning').length, issues,
  };
}
