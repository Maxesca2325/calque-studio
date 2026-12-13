import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Document, SCHEMA_VERSION, type Background, type Layer } from '../core/schema';
import { applyOps, type ApplyResult, type Operation } from '../core/ops';
import { getCanvasPreset } from '../core/presets';
import type { Rest } from './supabase';

export type Origin = 'user' | 'agent';

export interface Commit {
  version: number;
  origin: Origin;
  summary: string[];
  changed: string[];
  at: string;
}

export interface DocEvent {
  doc: Document;
  commit: Commit | null;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ProjectSummary {
  id: string; name: string; preset: string | null; width: number; height: number;
  layers: number; version: number; updatedAt: string;
}

/** A page of the home screen: the summaries with their designs (to draw the thumbnails), newest first. */
export interface ProjectPage {
  items: (ProjectSummary & { doc: Document })[];
  total: number;
}
export interface PageQuery { offset: number; limit: number; q?: string }

/** The words of a name search (at most 5), without the characters a LIKE pattern would read as syntax. */
export const searchWords = (q?: string) => (q ?? '').replace(/[\\%_"*]/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 5);

export class ConflictError extends Error {}
export class NotFoundError extends Error {}

export interface CreateInput {
  name?: string;
  preset?: string;
  width?: number;
  height?: number;
  background?: Background;
  /** Initial layers (templates, .stak import, duplicate): validated with the rest of the document. */
  layers?: Layer[];
  /** Document settings carried over by duplicates and batch creation. */
  extra?: Partial<Pick<Document, 'art' | 'brand' | 'slides' | 'grid' | 'motion' | 'fonts'>>;
}

export type MutateResult = ApplyResult & { commit: Commit };

export interface Store {
  /** Live updates in-process (local server). Hosted stores notify through realtime broadcast instead. */
  readonly live: boolean;
  list(): Promise<ProjectSummary[]>;
  /** The home screen, a page at a time, optionally filtered by name. */
  page(query: PageQuery): Promise<ProjectPage>;
  create(input: CreateInput, origin: Origin): Promise<Document>;
  doc(id: string): Promise<Document>;
  /** Current document, undo/redo availability and the latest commit. */
  state(id: string): Promise<DocEvent>;
  log(id: string): Promise<Commit[]>;
  mutate(id: string, ops: Operation[], origin: Origin, baseVersion?: number): Promise<MutateResult>;
  undo(id: string, origin: Origin): Promise<{ doc: Document; undone: Commit } | null>;
  redo(id: string, origin: Origin): Promise<{ doc: Document; undone: Commit } | null>;
  remove(id: string): Promise<void>;
  subscribe?(id: string, fn: (e: DocEvent) => void): () => void;
  flush?(): Promise<void>;
}

// ------------------------------------------------------------------ shared record logic

interface Step { doc: Document; commit: Commit }
interface Rec { doc: Document; history: { past: Step[]; future: Step[] }; log: Commit[] }

const HISTORY = 40;
const LOG = 200;

function newDoc(input: CreateInput): Document {
  const preset = getCanvasPreset(input.preset);
  if (input.preset && !preset) throw new Error(`Unknown format "${input.preset}". Use list_formats.`);
  const width = input.width ?? preset?.width;
  const height = input.height ?? preset?.height;
  if (!width || !height) throw new Error('Give a format preset or width + height');
  const now = new Date().toISOString();
  return Document.parse({
    schemaVersion: SCHEMA_VERSION,
    id: 'p_' + randomBytes(5).toString('hex'),
    name: input.name?.trim() || preset?.label || 'Sans titre',
    preset: preset?.id ?? null,
    canvas: { width, height, background: input.background ?? { type: 'solid', color: '#ffffff' } },
    layers: input.layers ?? [],
    ...(input.extra ?? {}),
    version: 0,
    createdAt: now,
    updatedAt: now,
  });
}

function commitOps(rec: Rec, ops: Operation[], origin: Origin, baseVersion?: number): { rec: Rec; res: MutateResult } {
  if (baseVersion !== undefined && baseVersion !== rec.doc.version) {
    throw new ConflictError(`Version conflict: project is at version ${rec.doc.version}, you sent base_version ${baseVersion}. Re-read it with get_project.`);
  }
  const res = applyOps(rec.doc, ops);
  const now = new Date().toISOString();
  const commit: Commit = { version: rec.doc.version + 1, origin, summary: res.summary, changed: [...res.created, ...res.changed], at: now };
  const doc = { ...res.doc, version: commit.version, updatedAt: now };
  return {
    rec: {
      doc,
      history: { past: [...rec.history.past, { doc: rec.doc, commit }].slice(-HISTORY), future: [] },
      log: [...rec.log, commit].slice(-LOG),
    },
    res: { ...res, doc, commit },
  };
}

function travel(rec: Rec, dir: 'undo' | 'redo', origin: Origin) {
  const from = dir === 'undo' ? rec.history.past : rec.history.future;
  const step = from[from.length - 1];
  if (!step) return null;
  const now = new Date().toISOString();
  const commit: Commit = {
    version: rec.doc.version + 1, origin,
    summary: [`${dir === 'undo' ? 'annulé' : 'rétabli'} : ${step.commit.summary.join(', ')}`],
    changed: step.commit.changed, at: now,
  };
  // Version keeps increasing so clients never mistake an undo for a stale update.
  const doc = { ...step.doc, version: commit.version, updatedAt: now };
  const moved = { doc: rec.doc, commit: step.commit };
  const history = dir === 'undo'
    ? { past: rec.history.past.slice(0, -1), future: [...rec.history.future, moved] }
    : { past: [...rec.history.past, moved], future: rec.history.future.slice(0, -1) };
  return { rec: { doc, history, log: [...rec.log, commit].slice(-LOG) }, doc, undone: step.commit, commit };
}

const summarize = (doc: Document): ProjectSummary => ({
  id: doc.id, name: doc.name, preset: doc.preset, width: doc.canvas.width, height: doc.canvas.height,
  layers: doc.layers.length, version: doc.version, updatedAt: doc.updatedAt,
});

const eventOf = (rec: Rec, commit: Commit | null): DocEvent => ({
  doc: rec.doc, commit, canUndo: rec.history.past.length > 0, canRedo: rec.history.future.length > 0,
});

// ------------------------------------------------------------------ local files (PC)

interface Entry { rec: Rec; listeners: Set<(e: DocEvent) => void>; saving: Promise<void> }

export class FileStore implements Store {
  readonly live = true;
  private entries = new Map<string, Entry>();
  private loaded: Promise<void> | null = null;

  constructor(private dir: string) {}

  private load() {
    this.loaded ??= (async () => {
      await mkdir(this.dir, { recursive: true });
      for (const f of await readdir(this.dir)) {
        if (!f.endsWith('.json')) continue;
        try {
          const raw = JSON.parse(await readFile(join(this.dir, f), 'utf8'));
          const doc = Document.parse(raw.doc);
          this.entries.set(doc.id, { rec: { doc, history: { past: [], future: [] }, log: raw.log ?? [] }, listeners: new Set(), saving: Promise.resolve() });
        } catch (e) {
          console.warn(`Skipping unreadable project ${f}: ${(e as Error).message}`);
        }
      }
    })();
    return this.loaded;
  }

  private async get(id: string) {
    await this.load();
    const e = this.entries.get(id);
    if (!e) throw new NotFoundError(`Project "${id}" not found. Use list_projects.`);
    return e;
  }

  private save(e: Entry, commit: Commit | null) {
    const body = JSON.stringify({ doc: e.rec.doc, log: e.rec.log.slice(-50) });
    e.saving = e.saving.then(() => writeFile(join(this.dir, `${e.rec.doc.id}.json`), body)).catch((err) => console.error('Save failed', err));
    const ev = eventOf(e.rec, commit);
    for (const fn of e.listeners) fn(ev);
  }

  async list() {
    await this.load();
    return [...this.entries.values()].map((e) => summarize(e.rec.doc)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async page({ offset, limit, q }: PageQuery) {
    await this.load();
    const words = searchWords(q).map((w) => w.toLowerCase());
    const all = [...this.entries.values()].map((e) => e.rec.doc)
      .filter((d) => words.every((w) => d.name.toLowerCase().includes(w)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { items: all.slice(offset, offset + limit).map((doc) => ({ ...summarize(doc), doc })), total: all.length };
  }

  async create(input: CreateInput, origin: Origin) {
    await this.load();
    const doc = newDoc(input);
    const e: Entry = {
      rec: { doc, history: { past: [], future: [] }, log: [{ version: 0, origin, summary: ['création'], changed: [], at: doc.createdAt }] },
      listeners: new Set(), saving: Promise.resolve(),
    };
    this.entries.set(doc.id, e);
    this.save(e, null);
    return doc;
  }

  async doc(id: string) { return (await this.get(id)).rec.doc; }
  async log(id: string) { return (await this.get(id)).rec.log; }
  async state(id: string) { const e = await this.get(id); return eventOf(e.rec, e.rec.log[e.rec.log.length - 1] ?? null); }

  async mutate(id: string, ops: Operation[], origin: Origin, baseVersion?: number) {
    const e = await this.get(id);
    const { rec, res } = commitOps(e.rec, ops, origin, baseVersion);
    e.rec = rec;
    this.save(e, res.commit);
    return res;
  }

  private async move(id: string, dir: 'undo' | 'redo', origin: Origin) {
    const e = await this.get(id);
    const t = travel(e.rec, dir, origin);
    if (!t) return null;
    e.rec = t.rec;
    this.save(e, t.commit);
    return { doc: t.doc, undone: t.undone };
  }
  undo(id: string, origin: Origin) { return this.move(id, 'undo', origin); }
  redo(id: string, origin: Origin) { return this.move(id, 'redo', origin); }

  async remove(id: string) {
    const e = await this.get(id);
    this.entries.delete(id);
    await e.saving;
    await rm(join(this.dir, `${id}.json`), { force: true });
  }

  subscribe(id: string, fn: (e: DocEvent) => void) {
    const e = this.entries.get(id);
    if (!e) throw new NotFoundError(`Project "${id}" not found.`);
    e.listeners.add(fn);
    return () => { e.listeners.delete(fn); };
  }

  async flush() {
    await Promise.all([...this.entries.values()].map((e) => e.saving));
  }
}

// ------------------------------------------------------------------ Supabase (online)

interface Row { id: string; doc: Document; version: number; history: Rec['history']; log: Commit[] }

export class SupabaseStore implements Store {
  readonly live = false;
  constructor(private db: Rest) {}

  static topic = (id: string) => `calque:${id}`;

  private async row(id: string): Promise<Row> {
    const [r] = await this.db.select<Row>('projects', `id=eq.${encodeURIComponent(id)}&select=id,doc,version,history,log`);
    if (!r) throw new NotFoundError(`Project "${id}" not found. Use list_projects.`);
    return r;
  }

  /** Compare-and-swap on version: concurrent writers (user + agent) replay on the newest state. */
  private async write<T>(id: string, change: (rec: Rec) => { rec: Rec; out: T } | null): Promise<T | null> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const r = await this.row(id);
      const next = change({ doc: r.doc, history: r.history ?? { past: [], future: [] }, log: r.log ?? [] });
      if (!next) return null;
      const saved = await this.db.update<Row>('projects', `id=eq.${encodeURIComponent(id)}&version=eq.${r.version}`, {
        doc: next.rec.doc, version: next.rec.doc.version, name: next.rec.doc.name, preset: next.rec.doc.preset,
        history: next.rec.history, log: next.rec.log, updated_at: next.rec.doc.updatedAt,
      });
      if (saved.length) {
        await this.db.broadcast(SupabaseStore.topic(id), 'commit', { version: next.rec.doc.version });
        return next.out;
      }
    }
    throw new ConflictError('The project is being edited too fast by several clients; retry.');
  }

  async list() {
    const rows = await this.db.select<{ doc: Document }>('projects', 'select=doc&order=updated_at.desc&limit=200');
    return rows.map((r) => summarize(r.doc));
  }

  /**
   * One page of designs: only the current design of each row is read (never its undo history), and the
   * database counts the rest. The name filter runs in the database (ilike), so 300 designs cost one page.
   */
  async page({ offset, limit, q }: PageQuery) {
    // Every word must appear in the name. PostgREST: "*" is the wildcard and the quoted value may hold commas
    // or brackets; the characters that LIKE or the quoting would read as syntax are dropped from the search.
    const filters = searchWords(q).map((w) => `&name=ilike.${encodeURIComponent(`"*${w}*"`)}`).join('');
    const { rows, total } = await this.db.selectPage<{ doc: Document }>('projects',
      `select=doc&order=updated_at.desc,id.desc&offset=${offset}&limit=${limit}${filters}`);
    return { items: rows.map((r) => ({ ...summarize(r.doc), doc: r.doc })), total };
  }

  async create(input: CreateInput, origin: Origin) {
    const doc = newDoc(input);
    await this.db.insert('projects', {
      id: doc.id, name: doc.name, preset: doc.preset, doc, version: 0,
      history: { past: [], future: [] }, log: [{ version: 0, origin, summary: ['création'], changed: [], at: doc.createdAt }],
      updated_at: doc.updatedAt,
    });
    return doc;
  }

  async doc(id: string) { return (await this.row(id)).doc; }
  async log(id: string) { return (await this.row(id)).log ?? []; }
  async state(id: string) {
    const r = await this.row(id);
    const rec: Rec = { doc: r.doc, history: r.history ?? { past: [], future: [] }, log: r.log ?? [] };
    return eventOf(rec, rec.log[rec.log.length - 1] ?? null);
  }

  async mutate(id: string, ops: Operation[], origin: Origin, baseVersion?: number) {
    const out = await this.write(id, (rec) => {
      const { rec: next, res } = commitOps(rec, ops, origin, baseVersion);
      return { rec: next, out: res };
    });
    return out!;
  }

  private move(id: string, dir: 'undo' | 'redo', origin: Origin) {
    return this.write(id, (rec) => {
      const t = travel(rec, dir, origin);
      return t && { rec: t.rec, out: { doc: t.doc, undone: t.undone } };
    });
  }
  undo(id: string, origin: Origin) { return this.move(id, 'undo', origin); }
  redo(id: string, origin: Origin) { return this.move(id, 'redo', origin); }

  async remove(id: string) {
    await this.row(id);
    await this.db.remove('projects', `id=eq.${encodeURIComponent(id)}`);
  }
}
