import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Document, SCHEMA_VERSION, type Background } from '../core/schema';
import { applyOps, type ApplyResult, type Operation } from '../core/ops';
import { getCanvasPreset } from '../core/presets';
import { PROJECTS_DIR } from './paths';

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

interface Entry {
  doc: Document;
  past: { doc: Document; commit: Commit }[];
  future: { doc: Document; commit: Commit }[];
  log: Commit[];
  listeners: Set<(e: DocEvent) => void>;
  saving: Promise<void>;
}

export class ConflictError extends Error {}
export class NotFoundError extends Error {}

const HISTORY = 100;

export interface CreateInput {
  name?: string;
  preset?: string;
  width?: number;
  height?: number;
  background?: Background;
}

export class Store {
  private entries = new Map<string, Entry>();
  private loaded = false;

  async load() {
    if (this.loaded) return;
    await mkdir(PROJECTS_DIR, { recursive: true });
    for (const f of await readdir(PROJECTS_DIR)) {
      if (!f.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(await readFile(join(PROJECTS_DIR, f), 'utf8'));
        const doc = Document.parse(raw.doc);
        this.entries.set(doc.id, this.entry(doc, raw.log ?? []));
      } catch (e) {
        console.warn(`Skipping unreadable project ${f}: ${(e as Error).message}`);
      }
    }
    this.loaded = true;
  }

  private entry(doc: Document, log: Commit[] = []): Entry {
    return { doc, past: [], future: [], log, listeners: new Set(), saving: Promise.resolve() };
  }

  private get(id: string) {
    const e = this.entries.get(id);
    if (!e) throw new NotFoundError(`Project "${id}" not found. Use list_projects.`);
    return e;
  }

  private persist(e: Entry) {
    const body = JSON.stringify({ doc: e.doc, log: e.log.slice(-50) });
    e.saving = e.saving.then(() => writeFile(join(PROJECTS_DIR, `${e.doc.id}.json`), body)).catch((err) => {
      console.error('Save failed', err);
    });
  }

  private emit(e: Entry, commit: Commit | null) {
    const ev: DocEvent = { doc: e.doc, commit, canUndo: e.past.length > 0, canRedo: e.future.length > 0 };
    for (const fn of e.listeners) fn(ev);
  }

  list() {
    return [...this.entries.values()]
      .map(({ doc }) => ({
        id: doc.id, name: doc.name, preset: doc.preset, width: doc.canvas.width, height: doc.canvas.height,
        layers: doc.layers.length, version: doc.version, updatedAt: doc.updatedAt,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  create(input: CreateInput, origin: Origin): Document {
    const preset = getCanvasPreset(input.preset);
    if (input.preset && !preset) throw new Error(`Unknown format "${input.preset}". Use list_formats.`);
    const width = input.width ?? preset?.width;
    const height = input.height ?? preset?.height;
    if (!width || !height) throw new Error('Give a format preset or width + height');
    const now = new Date().toISOString();
    const doc = Document.parse({
      schemaVersion: SCHEMA_VERSION,
      id: 'p_' + randomBytes(5).toString('hex'),
      name: input.name?.trim() || preset?.label || 'Sans titre',
      preset: preset?.id ?? null,
      canvas: { width, height, background: input.background ?? { type: 'solid', color: '#ffffff' } },
      layers: [],
      version: 0,
      createdAt: now,
      updatedAt: now,
    });
    const e = this.entry(doc, [{ version: 0, origin, summary: ['création'], changed: [], at: now }]);
    this.entries.set(doc.id, e);
    this.persist(e);
    return doc;
  }

  doc(id: string) { return this.get(id).doc; }
  log(id: string) { return this.get(id).log; }
  state(id: string): DocEvent {
    const e = this.get(id);
    return { doc: e.doc, commit: null, canUndo: e.past.length > 0, canRedo: e.future.length > 0 };
  }

  mutate(id: string, ops: Operation[], origin: Origin, baseVersion?: number): ApplyResult & { commit: Commit } {
    const e = this.get(id);
    if (baseVersion !== undefined && baseVersion !== e.doc.version) {
      throw new ConflictError(`Version conflict: project is at version ${e.doc.version}, you sent base_version ${baseVersion}. Re-read it with get_project.`);
    }
    const res = applyOps(e.doc, ops);
    const now = new Date().toISOString();
    const commit: Commit = {
      version: e.doc.version + 1, origin, summary: res.summary, changed: [...res.created, ...res.changed], at: now,
    };
    e.past.push({ doc: e.doc, commit });
    if (e.past.length > HISTORY) e.past.shift();
    e.future = [];
    e.doc = { ...res.doc, version: commit.version, updatedAt: now };
    e.log.push(commit);
    if (e.log.length > 200) e.log.splice(0, e.log.length - 200);
    this.persist(e);
    this.emit(e, commit);
    return { ...res, doc: e.doc, commit };
  }

  private travel(id: string, dir: 'undo' | 'redo', origin: Origin) {
    const e = this.get(id);
    const from = dir === 'undo' ? e.past : e.future;
    const to = dir === 'undo' ? e.future : e.past;
    const step = from.pop();
    if (!step) return null;
    to.push({ doc: e.doc, commit: step.commit });
    const now = new Date().toISOString();
    const commit: Commit = {
      version: e.doc.version + 1, origin,
      summary: [`${dir === 'undo' ? 'annulé' : 'rétabli'} : ${step.commit.summary.join(', ')}`],
      changed: step.commit.changed, at: now,
    };
    // Version keeps increasing so clients never mistake an undo for a stale update.
    e.doc = { ...step.doc, version: commit.version, updatedAt: now };
    e.log.push(commit);
    this.persist(e);
    this.emit(e, commit);
    return { doc: e.doc, undone: step.commit };
  }

  undo(id: string, origin: Origin) { return this.travel(id, 'undo', origin); }
  redo(id: string, origin: Origin) { return this.travel(id, 'redo', origin); }

  async remove(id: string) {
    const e = this.get(id);
    this.entries.delete(id);
    await e.saving;
    await rm(join(PROJECTS_DIR, `${id}.json`), { force: true });
  }

  subscribe(id: string, fn: (e: DocEvent) => void) {
    const e = this.get(id);
    e.listeners.add(fn);
    return () => e.listeners.delete(fn);
  }

  async flush() {
    await Promise.all([...this.entries.values()].map((e) => e.saving));
  }
}
