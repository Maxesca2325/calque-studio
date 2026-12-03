import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Document, Layer } from '../../core/schema';
import { applyOps, type Operation } from '../../core/ops';
import { api, type Commit, type DocEvent, type Realtime } from './api';
import { checkVersion, registerPending } from './version';

interface Pending { ops: Operation[]; version?: number }

export interface Transient { id: string; props: Record<string, unknown> }
export type TransientInput = Transient | Transient[] | null;

/**
 * The displayed document = latest server document + this client's ops not yet echoed
 * back + the gesture in progress. Agent edits arriving mid-gesture are rebased under it.
 */
export function useProject(id: string, realtime: Realtime, onAgentCommit: (c: Commit) => void, onError: (m: string) => void) {
  const [server, setServer] = useState<DocEvent | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [transient, setTransientState] = useState<Transient[] | null>(null);
  const setTransient = useCallback((t: TransientInput) => {
    setTransientState(t == null ? null : Array.isArray(t) ? (t.length ? t : null) : [t]);
  }, []);
  const [online, setOnline] = useState(true);
  const serverVersion = useRef(-1);
  const agentRef = useRef(onAgentCommit);
  agentRef.current = onAgentCommit;

  useEffect(() => api.events(id, realtime, (ev) => {
    serverVersion.current = ev.doc.version;
    setServer(ev);
    setPending((p) => p.filter((x) => x.version === undefined || x.version > ev.doc.version));
    if (ev.commit?.origin === 'agent') agentRef.current(ev.commit);
  }, setOnline), [id, realtime]);

  const base = useMemo(() => {
    if (!server) return null;
    let doc = server.doc;
    for (const p of pending) {
      try { doc = applyOps(doc, p.ops).doc; } catch { /* superseded by a newer server state */ }
    }
    return doc;
  }, [server, pending]);

  const doc: Document | null = useMemo(() => {
    if (!base || !transient || !transient.length) return base;
    // Groups go through the real op so their children follow a resize while dragging; others are merged in place.
    const groupIds = new Set(base.layers.filter((l) => l.type === 'group').map((l) => l.id));
    const groupEdits = transient.filter((e) => groupIds.has(e.id));
    let d = base;
    if (groupEdits.length) {
      try { d = applyOps(base, groupEdits.map((e) => ({ op: 'update' as const, id: e.id, props: e.props }))).doc; } catch { d = base; }
    }
    const merges = new Map(transient.filter((e) => !groupIds.has(e.id)).map((e) => [e.id, e.props]));
    if (!merges.size) return d;
    return { ...d, layers: d.layers.map((l) => (merges.has(l.id) ? ({ ...l, ...merges.get(l.id) } as Layer) : l)) };
  }, [base, transient]);

  const pendingRef = useRef(0);
  pendingRef.current = pending.length;
  useEffect(() => registerPending(() => pendingRef.current), []);

  const commit = useCallback((ops: Operation[]) => {
    if (!base) return;
    try { applyOps(base, ops); } catch (e) {
      // An outdated tab may not know layer kinds the server accepts (e.g. a newer shape): the server is the
      // authority, so send it and let the version check offer a reload instead of blocking the user.
      const message = (e as Error).message;
      void checkVersion(false).then((stale) => {
        if (!stale) { onError(message); return; }
        // Saved first, then the up-to-date editor is loaded (it shows the change).
        api.ops(id, ops).then(() => { if (pendingRef.current === 0) location.reload(); }, (err) => onError(err.message));
      });
      return;
    }
    const item: Pending = { ops };
    setPending((p) => [...p, item]);
    setTransientState(null);
    api.ops(id, ops).then(
      (r) => {
        item.version = r.version;
        setPending((p) => (r.version <= serverVersion.current ? p.filter((x) => x !== item) : [...p]));
      },
      (e) => { setPending((p) => p.filter((x) => x !== item)); onError(e.message); },
    );
  }, [base, id, onError]);

  const update = useCallback((layerId: string, props: Partial<Layer>) => {
    commit([{ op: 'update', id: layerId, props: props as Record<string, unknown> }]);
  }, [commit]);

  return {
    doc,
    online,
    canUndo: !!server?.canUndo,
    canRedo: !!server?.canRedo,
    commit,
    update,
    setTransient,
    undo: () => api.undo(id).catch((e) => onError(e.message)),
    redo: () => api.redo(id).catch((e) => onError(e.message)),
  };
}
