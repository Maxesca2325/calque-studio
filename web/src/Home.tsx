import { useEffect, useRef, useState } from 'react';
import type { Document } from '../../core/schema';
import { renderDocument } from '../../core/render';
import { api, type Meta, type ProjectSummary, type DocEvent } from './api';
import { browserEnv, onAssetsReady, prepare } from './browserEnv';
import { Icons } from './icons';

function Thumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { fetchDoc(id).then(setDoc).catch(() => undefined); }, [id]);
  useEffect(() => onAssetsReady(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const c = ref.current;
    if (!doc || !c) return;
    prepare(doc);
    const k = (300 / Math.max(doc.canvas.width, doc.canvas.height)) * Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(doc.canvas.width * k);
    c.height = Math.round(doc.canvas.height * k);
    c.style.aspectRatio = `${doc.canvas.width} / ${doc.canvas.height}`;
    renderDocument(c.getContext('2d')!, doc, browserEnv, { scale: k });
  }, [doc, tick]);
  return <canvas ref={ref} />;
}

async function fetchDoc(id: string) {
  const token = new URLSearchParams(location.search).get('token') ?? localStorage.getItem('calque.token') ?? '';
  const r = await fetch(`/api/projects/${id}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  return ((await r.json()) as DocEvent).doc;
}

const ago = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Home({ meta, onOpen }: { meta: Meta; onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.list().then(setProjects).catch((e) => setError(e.message)); }, []);

  async function create(preset: string) {
    try { onOpen((await api.create({ preset, background: { type: 'solid', color: '#ffffff' } })).id); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <main className="home">
      <h1>Calque Studio</h1>
      <p className="sub">Des designs en vrais calques, que toi et ton IA modifiez ensemble.</p>
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}

      <h2>Nouveau design</h2>
      <div className="grid">
        {meta.formats.map((f) => {
          const k = 64 / Math.max(f.width, f.height);
          return (
            <button key={f.id} className="card" onClick={() => create(f.id)}>
              <span className="thumb"><span className="format-shape" style={{ width: f.width * k, height: f.height * k }} /></span>
              <span className="name">{f.label}</span>
              <span className="meta">{f.width}×{f.height}</span>
            </button>
          );
        })}
      </div>

      <h2>Mes designs</h2>
      {projects === null && !error && <p className="sub">Chargement…</p>}
      {projects?.length === 0 && <p className="sub">Aucun design pour l’instant : choisis un format ci-dessus, ou demande à ton IA d’en créer un.</p>}
      <div className="grid">
        {projects?.map((p) => (
          <button key={p.id} className="card" onClick={() => onOpen(p.id)}>
            <span className="thumb"><Thumb id={p.id} /></span>
            <span className="name">{p.name}</span>
            <span className="meta">{ago(p.updatedAt)}</span>
          </button>
        ))}
      </div>

      <div className="mcp-box">
        <b style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 20, display: 'inline-flex' }}>{Icons.ai}</span>Connecter ton IA</b>
        <p>Ajoute ce serveur MCP (Streamable HTTP) dans Claude, ChatGPT ou Cursor : <code>{meta.mcpUrl}</code></p>
        <p style={{ marginBottom: 0 }}>Ensuite : « Crée une miniature YouTube pour ma vidéo sur… ». Le design apparaît ici en direct et tu peux le retoucher à la main.</p>
      </div>
    </main>
  );
}
