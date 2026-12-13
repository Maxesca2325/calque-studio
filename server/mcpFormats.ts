import { z } from 'zod';
import { createCanvas } from '@napi-rs/canvas';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Document, TextLayer } from '../core/schema';
import { CANVAS_PRESETS, getCanvasPreset } from '../core/presets';
import { recompose } from '../core/recompose';
import { layoutText, type Ctx } from '../core/text';
import type { Issue } from '../core/lint';
import type { Runtime } from './runtime';
import { analyze, renderToBuffer } from './renderer';
import { brandCheck } from './mcpBrand';

type Json = (data: unknown) => { content: { type: 'text'; text: string }[] };
type Guard = <T>(fn: () => Promise<T>) => Promise<T | { isError: boolean; content: { type: 'text'; text: string }[] }>;

const measureCtx = createCanvas(1, 1).getContext('2d') as unknown as Ctx;
export const measureText = (t: TextLayer) => layoutText(measureCtx, { ...t, fit: 'none' }).contentHeight;
export const fittedSize = (t: TextLayer) => layoutText(measureCtx, t).fontSize;

/** A new project with the design recomposed for another format (same art direction and brand kit). */
export async function adaptProject(rt: Runtime, doc: Document, format: string, name?: string) {
  const p = getCanvasPreset(format);
  if (!p) throw new Error(`Unknown format "${format}". Use list_formats.`);
  const r = recompose(doc, { preset: format }, { measure: measureText, fitted: fittedSize });
  const created = await rt.store.create({
    name: (name ?? `${doc.name} (${p.label})`).slice(0, 120), preset: format, width: r.canvas.width, height: r.canvas.height,
    background: r.canvas.background, layers: r.layers,
    extra: { ...(doc.art ? { art: doc.art } : {}), ...(doc.brand ? { brand: doc.brand } : {}) },
  }, 'agent');
  const { issues: found } = await analyze(created);
  const issues: Issue[] = [...found, ...await brandCheck(rt, created)];
  return { doc: created, mode: r.mode, notes: r.notes, issues };
}

export function registerFormatTools(server: McpServer, rt: Runtime, json: Json, guard: Guard, editorUrl: (id: string) => Promise<string>) {
  server.registerTool('adapt_design', {
    title: 'Adapt design to other formats',
    description: `One design, every format: from a finished design, creates one new project per format with the layout RECOMPOSED for that frame, never stretched. Background re-cut to cover, header/footer bands kept on their edge with what sits on them, logo and corner badges kept in their corner, the main photo or cut-out kept on its edge (a cut-out bleeding off the bottom still does), texts and their buttons kept together and laid out again in reading order: same layout re-spaced for a close ratio, photo and text stacked for a taller format (post → story, WhatsApp status), photo on one side and a text column on the other for a wider one (post → YouTube, LinkedIn, Facebook). Type is scaled to the new canvas, never under the format's readable size, and kept out of the platform UI zones. The source is not changed. Art direction and brand kit carry over. Each new project comes back with its issues and a small preview: fix them with batch_mutate_layers, then render_preview as usual. Formats: ${CANVAS_PRESETS.map((p) => p.id).join(', ')}.`,
    inputSchema: {
      project_id: z.string().describe('Finished source design'),
      formats: z.array(z.string()).min(1).max(8).describe('Format preset ids, e.g. ["story", "whatsapp_status", "flyer_a5", "youtube_thumbnail"]'),
      preview_size: z.number().int().min(0).max(1024).default(384).describe('Longest side of the preview of each new format (0 = no image)'),
    },
  }, async ({ project_id, formats, preview_size }) => guard(async () => {
    const doc = await rt.store.doc(project_id);
    const results: unknown[] = [];
    const images: { type: 'image'; data: string; mimeType: string }[] = [];
    for (const f of formats) {
      const a = await adaptProject(rt, doc, f);
      const errs = a.issues.filter((i) => i.severity === 'error'), warns = a.issues.filter((i) => i.severity === 'warning');
      results.push({ format: f, projectId: a.doc.id, editorUrl: await editorUrl(a.doc.id), canvas: { width: a.doc.canvas.width, height: a.doc.canvas.height },
        layout: a.mode, notes: a.notes, errors: errs.length, warnings: warns.length, issues: [...errs, ...warns] });
      if (preview_size) {
        const { buffer } = await renderToBuffer(a.doc, preview_size / Math.max(a.doc.canvas.width, a.doc.canvas.height), 'png');
        images.push({ type: 'image', data: buffer.toString('base64'), mimeType: 'image/png' });
      }
    }
    const text = json({ source: project_id, created: results,
      next: 'Look at each preview, fix the errors and warnings of each new project (batch_mutate_layers), then render_preview until clean.' });
    return { content: [...text.content, ...images] };
  }));
}
