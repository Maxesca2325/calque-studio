import { useEffect, useRef, useState } from 'react';
import type { Document } from '../../core/schema';
import { renderDocument } from '../../core/render';
import { api, getToken, mcpConnectorUrl, type Me, type Meta, type ProjectSummary, type DocEvent, type TemplateEntry } from './api';
import { browserEnv, onAssetsReady, prepare } from './browserEnv';
import { Icons } from './icons';

function DocThumb({ doc }: { doc: Document | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);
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

function Thumb({ id }: { id: string }) {
  const [doc, setDoc] = useState<Document | null>(null);
  useEffect(() => { fetchDoc(id).then(setDoc).catch(() => undefined); }, [id]);
  return <DocThumb doc={doc} />;
}

const asDoc = (t: TemplateEntry): Document => ({
  schemaVersion: 1, id: `tpl-${t.id}`, name: t.name, version: 0, createdAt: '', updatedAt: '', ...t.document,
});

async function fetchDoc(id: string) {
  const token = getToken();
  const r = await fetch(`/api/projects/${id}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  return ((await r.json()) as DocEvent).doc;
}

const ago = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Home({ meta, onOpen }: { meta: Meta; onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [templates, setTemplates] = useState<TemplateEntry[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  // The 4 showcases first; the templates of every niche style only when asked (each one loads real photos).
  const [allTemplates, setAllTemplates] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const reload = () => api.list().then(setProjects).catch((e) => setError(e.message));
  useEffect(() => {
    void reload();
    api.templates().then(setTemplates).catch(() => setTemplates([]));
  }, []);

  async function run(label: string, fn: () => Promise<{ id: string }>) {
    setBusy(label);
    setError('');
    try { onOpen((await fn()).id); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }
  const create = (preset: string) => run('create', () => api.create({ preset, background: { type: 'solid', color: '#ffffff' } }));

  async function importFile(file: File | undefined) {
    if (!file) return;
    let json: unknown;
    try { json = JSON.parse(await file.text()); } catch { setError('Ce fichier n’est pas un .stak valide (JSON illisible).'); return; }
    await run('import', () => api.importStak(json));
  }

  async function duplicate(id: string) {
    setBusy(`dup-${id}`);
    try { await api.duplicate(id); await reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }

  return (
    <main className="home">
      <h1>Calque Studio</h1>
      <p className="sub">Des designs en vrais calques, que toi et ton IA modifiez ensemble.</p>
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}

      <h2>Modèles</h2>
      <p className="sub" style={{ margin: '-6px 0 12px' }}>Touche un modèle : une copie s’ouvre, prête à personnaliser.</p>
      <div className="grid">
        {templates === null && <p className="sub">Chargement…</p>}
        {templates?.filter((t) => allTemplates || !t.niche || /^\d/.test(t.id)).map((t) => (
          <button key={t.id} className="card" disabled={!!busy} onClick={() => run(`tpl-${t.id}`, () => api.fromTemplate(t.id))} title={t.description}>
            <span className="thumb"><DocThumb doc={asDoc(t)} /></span>
            <span className="name">{busy === `tpl-${t.id}` ? 'Ouverture…' : t.name}</span>
            <span className="meta">{t.category} · {t.width}×{t.height}</span>
          </button>
        ))}
      </div>
      {templates && !allTemplates && templates.some((t) => t.niche && !/^\d/.test(t.id)) && (
        <button className="btn" style={{ marginTop: 12 }} onClick={() => setAllTemplates(true)}>
          Voir les {templates.filter((t) => t.niche && !/^\d/.test(t.id)).length} modèles par style
        </button>
      )}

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

      <div className="row" style={{ justifyContent: 'space-between', margin: '32px 0 12px' }}>
        <h2 style={{ margin: 0 }}>Mes designs</h2>
        <button className="btn" disabled={!!busy} onClick={() => fileInput.current?.click()}>{Icons.export}{busy === 'import' ? 'Import…' : 'Importer un .stak'}</button>
        <input ref={fileInput} type="file" accept=".stak,application/json" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {projects === null && !error && <p className="sub">Chargement…</p>}
      {projects?.length === 0 && <p className="sub">Aucun design pour l’instant : choisis un format ci-dessus, ou demande à ton IA d’en créer un.</p>}
      <div className="grid">
        {projects?.map((p) => (
          <div key={p.id} className="card-wrap">
            <button className="card" onClick={() => onOpen(p.id)}>
              <span className="thumb"><Thumb id={p.id} /></span>
              <span className="name">{p.name}</span>
              <span className="meta">{ago(p.updatedAt)}</span>
            </button>
            <button className="btn icon card-action" aria-label={`Dupliquer ${p.name}`} title="Dupliquer" disabled={!!busy} onClick={() => duplicate(p.id)}>
              {busy === `dup-${p.id}` ? '…' : Icons.copy}
            </button>
          </div>
        ))}
      </div>

      <div className="mcp-box">
        <b style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 20, display: 'inline-flex' }}>{Icons.ai}</span>Connecter ton IA</b>
        <p>Ajoute ce serveur MCP (Streamable HTTP) dans Claude, ChatGPT ou Cursor : <code>{mcpConnectorUrl(meta)}</code></p>
        {meta.workspaces && <p>Ton IA t’ouvre une page Calque : touche « Continuer » et elle travaille dans ton espace, sans inscription.</p>}
        <p style={{ marginBottom: 0 }}>Ensuite : « Crée une miniature YouTube pour ma vidéo sur… ». Le design apparaît ici en direct et tu peux le retoucher à la main.</p>
        {meta.workspaces && <KeyForAi />}
      </div>

      {meta.workspaces && <MySpace />}
    </main>
  );
}

/** For an AI that cannot sign in by itself: an address that carries a key of this workspace. */
function KeyForAi() {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  if (url) return (
    <p style={{ marginBottom: 0 }}>Adresse avec ta clé, à garder pour toi : <code style={{ wordBreak: 'break-all' }}>{url}</code></p>
  );
  return (
    <p style={{ marginBottom: 0 }}>
      Ton IA ne propose pas de connexion ?{' '}
      <button className="btn" style={{ display: 'inline-flex', marginTop: 8 }} onClick={() => api.newKey('IA').then((r) => setUrl(r.mcpUrl)).catch((e) => setError(e.message))}>Créer une adresse avec clé</button>
      {error && <span style={{ color: 'var(--danger)' }}> {error}</span>}
    </p>
  );
}

/** Private workspace: who sees what, Google to keep projects, a link to open them on another device. */
function MySpace() {
  const [me, setMe] = useState<Me | null>(null);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api.me().then(setMe).catch(() => undefined); }, []);
  if (!me) return null;
  return (
    <div className="mcp-box">
      <b style={{ color: 'var(--text)' }}>Mon espace</b>
      <p>Tes designs sont privés : seuls toi et les IA que tu branches les voient.</p>
      {me.google
        ? <p>Projets gardés avec ton compte Google{me.googleEmail ? ` (${me.googleEmail})` : ''}. Sur un autre appareil, choisis « Retrouver mes projets avec Google ».</p>
        : me.googleAvailable
          ? <p>Pour ne pas les perdre si tu changes d’appareil :{' '}
              <button className="btn primary" style={{ display: 'inline-flex', marginTop: 8 }} onClick={() => api.googleStart('/').then((r) => { location.href = r.url; }).catch((e) => setError(e.message))}>Garder mes projets avec Google</button></p>
          : <p>Ton espace est enregistré sur cet appareil.</p>}
      {link
        ? <p style={{ marginBottom: 0 }}>Ouvre ce lien sur ton autre appareil (valable 24 h) : <code style={{ wordBreak: 'break-all' }}>{link}</code></p>
        : <p style={{ marginBottom: 0 }}><button className="btn" style={{ display: 'inline-flex' }} onClick={() => api.deviceLink().then((r) => setLink(r.url)).catch((e) => setError(e.message))}>Ouvrir sur un autre appareil</button></p>}
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
    </div>
  );
}
