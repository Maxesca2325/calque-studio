import { z } from 'zod';
import { isValidPath, PATH_CHARS } from './path';
import { Adjust, LOOKS } from './adjust';
import { Pattern } from './pattern';
import { Animation, Motion } from './animation';

export const SCHEMA_VERSION = 1;

const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const rgba = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/i;
export const Color = z
  .string()
  .refine((s) => hex.test(s) || rgba.test(s) || s === 'transparent', {
    message: 'Color must be #rgb, #rrggbb, #rrggbbaa, rgb(), rgba() or "transparent"',
  });

const Stop = z.object({ offset: z.number().min(0).max(1), color: Color });

export const Paint = z.discriminatedUnion('type', [
  z.object({ type: z.literal('solid'), color: Color }),
  z.object({
    type: z.literal('linear'),
    angle: z.number().describe('Degrees. 0 = left→right, 90 = top→bottom'),
    stops: z.array(Stop).min(2),
  }),
  z.object({ type: z.literal('radial'), stops: z.array(Stop).min(2) }),
]);
export type Paint = z.infer<typeof Paint>;

export const Shadow = z.object({
  color: Color,
  blur: z.number().min(0).max(200),
  x: z.number().min(-200).max(200),
  y: z.number().min(-200).max(200),
});
export type Shadow = z.infer<typeof Shadow>;

/** Extra stacked shadows (contact + ambient) for a realistic depth; drawn under the layer with its main shadow. */
const Shadows = z.array(Shadow).max(4).optional()
  .describe('Extra stacked shadows for realistic depth, e.g. contact [{color:"rgba(0,0,0,.28)",blur:6,x:0,y:3}] + ambient [{color:"rgba(0,0,0,.16)",blur:48,x:0,y:24}]. A single big soft shadow looks fake; two or three layered ones look photographed');

const LookId = z.string().refine((v) => v in LOOKS, { message: `look: one of ${Object.keys(LOOKS).join(', ')}` });

export const BLEND_MODES = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge',
  'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue',
  'saturation', 'color', 'luminosity',
] as const;

/** What a layer is in the design. Templates set it; apply_brand_kit and adapt_design read it. */
export const LAYER_ROLES = ['title', 'subtitle', 'kicker', 'body', 'cta', 'price', 'contact', 'logo', 'photo', 'background', 'panel', 'accent', 'decor'] as const;
export type LayerRole = typeof LAYER_ROLES[number];

const base = {
  id: z.string().min(1).max(64).regex(/^[\w-]+$/, 'id: letters, digits, _ and - only'),
  name: z.string().max(80).optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().min(1).max(20000),
  height: z.number().min(1).max(20000),
  rotation: z.number().min(-360).max(360).default(0),
  opacity: z.number().min(0).max(1).default(1),
  visible: z.boolean().default(true),
  locked: z.boolean().default(false),
  blendMode: z.enum(BLEND_MODES).default('normal'),
  blur: z.number().min(0).max(200).optional().describe('Gaussian blur of the whole layer, px'),
  backdropBlur: z.number().min(0).max(200).optional().describe('Frosted glass: blurs what is behind the layer, within its shape, px'),
  role: z.enum(LAYER_ROLES).optional().describe('What the layer is in the design (title, cta, logo, photo, background…): used by apply_brand_kit to give it the brand font/colour, and by adapt_design to recompose the layout in another format'),
  animation: Animation.optional(),
};

export const TextStroke = z.object({
  color: Color,
  width: z.number().min(0).max(80).describe('Visible outline thickness in px'),
});

export const TextLayer = z.object({
  ...base,
  type: z.literal('text'),
  text: z.string().max(2000),
  fontFamily: z.string(),
  fontWeight: z.number().int().min(100).max(900).default(400),
  fontSize: z.number().min(4).max(2000),
  lineHeight: z.number().min(0.6).max(3).default(1.1),
  letterSpacing: z.number().min(-0.2).max(1).default(0).describe('In em'),
  align: z.enum(['left', 'center', 'right']).default('center'),
  verticalAlign: z.enum(['top', 'middle', 'bottom']).default('middle'),
  textTransform: z.enum(['none', 'uppercase', 'lowercase']).default('none'),
  fit: z
    .enum(['none', 'shrink'])
    .default('shrink')
    .describe('shrink: font size is reduced until the text fits its box'),
  minFontSize: z.number().min(4).default(12),
  fill: Paint.default({ type: 'solid', color: '#ffffff' }),
  strokes: z.array(TextStroke).max(4).default([]).describe('Inner → outer outlines'),
  shadow: Shadow.nullable().default(null),
  glow: z.object({ color: Color, blur: z.number().min(1).max(200), strength: z.number().int().min(1).max(5) })
    .nullable().default(null),
  extrude: z.object({
    depth: z.number().min(1).max(80),
    angle: z.number().describe('Degrees, direction the 3D depth goes. 45 = down-right'),
    color: Color,
    gradient: z.object({ startColor: Color, endColor: Color }).nullable().optional()
      .describe('Shade the 3D depth from startColor (front, nearest the face) to endColor (back) instead of a flat colour'),
    shading: z.number().min(0).max(1).optional()
      .describe('Extra darkening of the extrusion from front (0) to back (this amount), for a rounder metallic/arcade 3D'),
  }).nullable().default(null),
  curve: z.number().min(-100).max(100).default(0).describe('Arc bend. >0 arches up, <0 down'),
  warp: z.object({
    type: z.enum(['wave', 'rise', 'flag', 'circle', 'bulge']).describe('wave: letters ride a sine wave · rise: baseline climbs left→right · flag: waving flag (wave + letters tilt) · circle: text around a full circle (badge, stamp, seal) · bulge: middle letters taller'),
    amount: z.number().min(-100).max(100).default(50).describe('Strength; negative flips the direction (circle: <0 reads inside the bottom of the ring)'),
  }).nullable().optional().describe('Text transform (Kittl-style). Replaces curve when set; no effect with spans'),
  fillIn: z.boolean().optional().describe('Fill-in zone: a field the client writes later (price, date, phone). Its text may keep a visible marker like [Prix] or "Jusqu\'au [date]"; render_preview lists it as fill_in_zone instead of reporting slop_placeholder'),
  background: z.object({
    color: Color,
    paddingX: z.number().min(0).max(400),
    paddingY: z.number().min(0).max(400),
    radius: z.number().min(0).max(400),
  }).nullable().default(null).describe('Box/pill drawn behind the text lines'),
  gradientFill: z.object({
    type: z.enum(['linear', 'radial']),
    angle: z.number().min(0).max(360).default(90),
    stops: z.array(Stop).min(2),
  }).nullable().default(null).describe('Gradient applied as a clip mask on the text glyphs, overrides fill visually'),
  spans: z.array(z.object({
    text: z.string(),
    color: Color.optional(),
    fontWeight: z.number().int().min(100).max(900).optional(),
    fontSize: z.number().min(4).max(2000).optional(),
    fontFamily: z.string().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
  })).max(100).optional().describe('Rich text: several styles in one block. When set, the layer text is the spans joined; each span overrides color/weight/size/family/italic/underline. No effect with curve/extrude'),
  textureFill: z.object({
    src: z.string().min(1).describe('Asset path (/assets/...) of the texture image'),
    scale: z.number().min(0.1).max(5).default(1).describe('Zoom of the texture tile (1 = cover the text)'),
    offsetX: z.number().default(0),
    offsetY: z.number().default(0),
    opacity: z.number().min(0).max(1).default(1),
    blendMode: z.enum(BLEND_MODES).optional().describe('How the texture blends over fill/gradientFill (e.g. "overlay", "screen")'),
  }).nullable().default(null).describe('Image texture clipped inside the glyphs (brushed metal, marble, foil, carbon), painted over fill/gradientFill. Keeps strokes, shadow, glow, extrude and curve'),
  bevel: z.object({
    depth: z.number().min(1).max(30),
    angle: z.number().min(0).max(360).default(135).describe('Light direction in degrees (135 = top-left)'),
    highlightColor: Color.default('rgba(255,255,255,0.75)'),
    shadowColor: Color.default('rgba(0,0,0,0.65)'),
    softness: z.number().min(0).max(20).default(4),
    style: z.enum(['inner', 'emboss']).default('inner').describe('inner: bevel the inside edges; emboss: raise the whole glyph'),
  }).nullable().default(null).describe('Bevel & emboss inside the glyphs: a lit rim on the light edge and an inner shadow opposite (chrome, metal, bombed leather)'),
  innerStroke: z.object({
    color: Color,
    width: z.number().min(0.5).max(20),
    inset: z.number().min(0).max(40).default(4).describe('How far inside the glyph edge the line sits, px'),
    dash: z.array(z.number().min(0).max(200)).max(8).optional().describe('Dash pattern, e.g. [8,5] for a stitched/leather seam'),
    opacity: z.number().min(0).max(1).default(1),
  }).nullable().default(null).describe('A contour drawn inside the glyphs, inset from the edge; dash makes stitched/patch seams'),
  material3d: z.object({
    type: z.enum(['balloon', 'chrome', 'leather']).describe('balloon: inflated glossy plastic; chrome: curved metallic reflection; leather: bumped grain'),
    depth: z.number().min(0.2).max(2).default(1).optional().describe('Relief strength (1 = default)'),
    gloss: z.number().min(0).max(1).default(0.6).optional().describe('Specular highlight strength'),
    lightAngle: z.number().min(0).max(360).default(135).optional().describe('Light direction in degrees (135 = top-left)'),
  }).nullable().default(null).describe('Distance-field 3D relief shading inside the glyphs (SDF height + normals), over fill/gradientFill. Pure Canvas 2D, identical in browser and export'),
});
export type TextLayer = z.infer<typeof TextLayer>;
export type TextSpan = NonNullable<TextLayer['spans']>[number];

export const ShapeLayer = z.object({
  ...base,
  type: z.literal('shape'),
  shape: z.enum(['rect', 'ellipse', 'triangle', 'star', 'line', 'path']).default('rect'),
  d: z.string().max(20000).regex(PATH_CHARS, 'd: only SVG path commands (MLHVCSQTAZ, lower or upper case) and numbers')
    .refine(isValidPath, 'd: not a valid SVG path (must start with M, each command needs its numbers)').optional()
    .describe('SVG path data, required when shape is "path". Drawn stretched so its real bounds fill the layer box'),
  fillRule: z.enum(['nonzero', 'evenodd']).default('nonzero').describe('evenodd makes inner sub-paths holes'),
  fill: Paint.nullable().default({ type: 'solid', color: '#ffffff' }),
  stroke: z.object({
    color: Color,
    width: z.number().min(0).max(200),
    lineCap: z.enum(['butt', 'round', 'square']).optional()
      .describe('Ends of open paths and lines. Absent = "butt" (a "line" shape keeps its round ends)'),
    lineJoin: z.enum(['miter', 'round', 'bevel']).optional()
      .describe('Corners. Absent = "round", the look of strokes made before this option existed'),
  }).nullable().default(null),
  radius: z.number().min(0).max(5000).default(0).describe('Corner radius for rect'),
  shadow: Shadow.nullable().default(null),
  shadows: Shadows,
  pattern: Pattern.nullable().optional(),
});
export type ShapeLayer = z.infer<typeof ShapeLayer>;

export const ImageLayer = z.object({
  ...base,
  type: z.literal('image'),
  src: z.string().min(1).describe('Asset path returned by import_image (/assets/...)'),
  fit: z.enum(['cover', 'contain', 'fill']).default('cover'),
  radius: z.number().min(0).max(5000).default(0),
  flipX: z.boolean().default(false),
  flipY: z.boolean().optional(),
  stroke: z.object({ color: Color, width: z.number().min(0).max(200) }).nullable().default(null),
  shadow: Shadow.nullable().default(null),
  shadows: Shadows,
  look: LookId.nullable().optional().describe('Finished photo look (list_photo_looks): natural_pop, warm_film, cinematic, moody_dark, bright_airy, clean_clinical, food_warm, sport_punch, luxury_muted, bw_classic, bw_contrast, vintage_fade. adjust values override it'),
  adjust: Adjust.nullable().optional(),
  overlay: z.object({
    fill: Paint,
    blendMode: z.enum(BLEND_MODES).default('multiply'),
    opacity: z.number().min(0).max(1).default(0.5),
  }).nullable().optional().describe('Colour or gradient laid over the photo, inside its silhouette: brand colour wash (multiply/color), gradient to dark for text (normal), light leak (screen)'),
  filters: z.object({
    brightness: z.number().min(0).max(3).default(1),
    contrast: z.number().min(0).max(3).default(1),
    saturation: z.number().min(0).max(3).default(1),
    blur: z.number().min(0).max(100).default(0),
    grayscale: z.number().min(0).max(1).default(0),
    sepia: z.number().min(0).max(1).default(0),
    hueRotate: z.number().min(0).max(360).default(0),
  }).default({}),
  mask: z.enum(['none', 'circle', 'rounded', 'diamond', 'hexagon', 'star']).default('none').describe('Clipping mask shape'),
  paintMask: z.string().nullable().default(null).describe('Asset path of a mask image (its alpha keeps the pixels): hand-painted eraser, or set by mask_image. Scaled to the layer box'),
  crop: z.object({
    x: z.number().min(0).max(1), y: z.number().min(0).max(1),
    width: z.number().min(0.01).max(1), height: z.number().min(0.01).max(1),
  }).nullable().default(null).describe('Part of the source image kept, as fractions of its size (0-1). Applied before fit'),
  gradientFade: z.object({
    direction: z.enum(['bottom', 'top', 'left', 'right']).describe('Edge that fades out'),
    start: z.number().min(0).max(100).default(60).describe('Where the fade begins, in % of the layer measured from the opposite edge'),
    intensity: z.number().min(0).max(100).default(100).describe('Transparency reached at the faded edge, %'),
  }).nullable().default(null).describe('Progressive transparency towards one edge, to melt a cut-out into the background'),
  originalSrc: z.string().nullable().default(null).describe('Image before remove_background; set src back to it to undo the cut-out'),
  fillIn: z.boolean().optional().describe('Photo to replace: a placeholder from a template ("[Ta photo]"). render_preview lists it as fill_in_photo; replace src with the client\'s photo (import_image) and drop fillIn'),
  subjectEdges: z.object({ top: z.boolean(), bottom: z.boolean(), left: z.boolean(), right: z.boolean() }).nullable().default(null)
    .describe('Set by remove_background: sides of the original photo frame that the cut-out subject touches (where the photo sliced it)'),
});
export type ImageLayer = z.infer<typeof ImageLayer>;

export const ICON_NAME = /^[a-z0-9]+(-[a-z0-9]+)*:[a-z0-9]+(-[a-z0-9]+)*$/;
export const IconLayer = z.object({
  ...base,
  type: z.literal('icon'),
  iconName: z.string().max(120).regex(ICON_NAME, 'iconName: Iconify id "prefix:name", e.g. "mdi:whatsapp" (search_icons)'),
  color: z.string().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, 'color: #rgb or #rrggbb').default('#111111')
    .describe('Replaces the icon\'s single color (multicolor logos keep theirs)'),
  shadow: Shadow.nullable().default(null),
  shadows: Shadows,
});
export type IconLayer = z.infer<typeof IconLayer>;

/** shape "path" needs its d (zod can't refine inside a discriminated union member). */
const pathNeedsD = (l: { type: string; shape?: string; d?: string }, ctx: z.RefinementCtx) => {
  if (l.type === 'shape' && l.shape === 'path' && !l.d) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['d'], message: 'd is required when shape is "path" (SVG path data, e.g. "M0 0 L100 0 L50 100 Z")' });
  }
};

const ChildLayer = z.discriminatedUnion('type', [TextLayer, ShapeLayer, ImageLayer, IconLayer]).superRefine(pathNeedsD);
export type ChildLayer = z.infer<typeof ChildLayer>;

export const GroupLayer = z.object({
  ...base,
  type: z.literal('group'),
  children: z.array(ChildLayer).min(1).max(50).describe('Child layers with positions relative to the group top-left'),
  clip: z.boolean().optional().describe('true: the first child (bottom-most, a shape other than "line") clips the other children to its silhouette'),
  layout: z.enum(['none', 'row', 'column']).optional().describe('Auto-layout: "row"/"column" place the children in order; their x/y are computed from gap/padding/align/justify (no manual X/Y)'),
  gap: z.number().min(0).max(2000).optional().describe('Auto-layout: space between children, px'),
  padding: z.number().min(0).max(2000).optional().describe('Auto-layout: inner padding of the group box, px'),
  align: z.enum(['start', 'center', 'end', 'stretch']).optional().describe('Auto-layout: cross-axis alignment of the children'),
  justify: z.enum(['start', 'center', 'end', 'space-between']).optional().describe('Auto-layout: main-axis distribution of the children'),
});
export type GroupLayer = z.infer<typeof GroupLayer>;

export const Layer = z.discriminatedUnion('type', [TextLayer, ShapeLayer, ImageLayer, IconLayer, GroupLayer]).superRefine(pathNeedsD);
export type Layer = z.infer<typeof Layer>;
export type LayerType = Layer['type'];

export const Background = z.union([
  Paint,
  z.object({ type: z.literal('image'), src: z.string().min(1), dim: z.number().min(0).max(1).default(0), blur: z.number().min(0).max(200).default(0),
    look: LookId.nullable().optional(), adjust: Adjust.nullable().optional() }),
]);
export type Background = z.infer<typeof Background>;

export const Canvas = z.object({
  width: z.number().int().min(16).max(10800).describe('Max 8000, or 10800 for a carousel strip (slides × slide width)'),
  height: z.number().int().min(16).max(8000),
  background: Background,
});

export const Document = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.string(),
  name: z.string().max(120),
  preset: z.string().nullable(),
  canvas: Canvas,
  layers: z.array(Layer).max(200),
  version: z.number().int().min(0),
  /** Art direction declared by the agent: niche and art style (niches.ts, artStyles.ts). Drives the niche checks. */
  art: z.object({ niche: z.string().max(40).optional(), style: z.string().max(40).optional() }).optional(),
  /** Brand kit of the client (save_brand_kit): its fonts, colours and logo are checked on every preview. */
  brand: z.string().max(40).optional(),
  /** Carousel: the canvas is a strip of N equal slides side by side (seamless carousel); export cuts it into N files. */
  slides: z.number().int().min(1).max(10).optional(),
  /** Layout grid shown by render_preview guides and used by the "snap" option of batch_mutate_layers. */
  grid: z.object({
    columns: z.number().int().min(1).max(24),
    gutter: z.number().min(0).max(400),
    margin: z.number().min(0).max(800),
    baseline: z.number().min(0).max(200).optional(),
  }).optional(),
  /** Fonts uploaded by the user (import_font): family → asset path per weight. */
  fonts: z.array(z.object({ family: z.string().max(60), weight: z.number().int().min(100).max(900), src: z.string() })).max(20).optional(),
  motion: Motion.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Document = z.infer<typeof Document>;

export const MAX_LAYERS = 200;

/** Sides of the photo frame a cut-out touches, from its opaque bounds as fractions of the untrimmed image. */
export function subjectEdgesFromFrac(f: { x: number; y: number; width: number; height: number }) {
  const e = 0.004;
  return { top: f.y <= e, left: f.x <= e, right: f.x + f.width >= 1 - e, bottom: f.y + f.height >= 1 - e };
}
