import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Document } from '../../core/schema';
import { renderDocument } from '../../core/render';
import { api, mcpConnectorUrl, type ContextSubmissionInput, type Me, type Meta, type ProjectPage, type TemplateEntry } from './api';
import { browserEnv, onAssetsReady, prepare } from './browserEnv';
import { Icons } from './icons';

/** Thumbnails ask a light copy of each photo (the server shrinks /assets/ pictures on ?w=). */
const LIGHT_W = 640;
const light = (src: string) => (src.startsWith('/assets/') && !src.includes('?') ? `${src}?w=${LIGHT_W}` : src);
function lightLayers(layers: Document['layers']): Document['layers'] {
  return layers.map((l) => (l.type === 'image' ? { ...l, src: light(l.src) }
    : l.type === 'group' ? { ...l, children: lightLayers(l.children as Document['layers']) as typeof l.children } : l)) as Document['layers'];
}
function lightDoc(doc: Document): Document {
  const bg = doc.canvas.background;
  return {
    ...doc,
    canvas: { ...doc.canvas, background: bg.type === 'image' ? { ...bg, src: light(bg.src) } : bg },
    layers: lightLayers(doc.layers),
  };
}

/** Draws only once the card comes near the screen, so a long list loads its photos as you scroll. */
function DocThumb({ doc: full }: { doc: Document | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);
  const [seen, setSeen] = useState(false);
  const doc = useMemo(() => (full ? lightDoc(full) : null), [full]);
  useEffect(() => onAssetsReady(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    const c = ref.current;
    if (!c || seen) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '400px 0px' });
    io.observe(c);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    const c = ref.current;
    if (!doc || !c) return;
    c.style.aspectRatio = `${doc.canvas.width} / ${doc.canvas.height}`;
    if (!seen) return;
    prepare(doc);
    const k = (300 / Math.max(doc.canvas.width, doc.canvas.height)) * Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(doc.canvas.width * k);
    c.height = Math.round(doc.canvas.height * k);
    renderDocument(c.getContext('2d')!, doc, browserEnv, { scale: k });
  }, [doc, tick, seen]);
  return <canvas ref={ref} aria-hidden="true" />;
}

/** Designs per page on the home screen. */
const PAGE = 24;

const asDoc = (t: TemplateEntry): Document => ({
  schemaVersion: 1, id: `tpl-${t.id}`, name: t.name, version: 0, createdAt: '', updatedAt: '', ...t.document,
});

const ago = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Home({ meta, onOpen }: { meta: Meta; onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<ProjectPage['items'] | null>(null);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const asked = useRef(0);
  const [templates, setTemplates] = useState<TemplateEntry[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  // The 4 showcases first; the templates of every niche style only when asked (each one loads real photos).
  const [allTemplates, setAllTemplates] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // Built once, so typing in the search does not redraw every template.
  const templateDocs = useMemo(() => new Map((templates ?? []).map((t) => [t.id, asDoc(t)])), [templates]);
  // The first page, again after a search or a duplicate. A late answer to an older search is ignored.
  const reload = async (q = query) => {
    const n = ++asked.current;
    try {
      const page = await api.page(0, PAGE, q);
      if (n !== asked.current) return;
      setProjects(page.items);
      setTotal(page.total);
      setError('');
    } catch (e) { if (n === asked.current) setError((e as Error).message); }
  };
  async function more() {
    if (!projects || loadingMore) return;
    setLoadingMore(true);
    const n = asked.current;
    try {
      const page = await api.page(projects.length, PAGE, query);
      if (n !== asked.current) return;
      const known = new Set(projects.map((p) => p.id));
      setProjects([...projects, ...page.items.filter((p) => !known.has(p.id))]);
      setTotal(page.total);
    } catch (e) { setError((e as Error).message); } finally { setLoadingMore(false); }
  }
  useEffect(() => {
    api.templates().then(setTemplates).catch(() => setTemplates([]));
  }, []);
  // Search while typing, a short moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => { void reload(query); }, query ? 300 : 0);
    return () => clearTimeout(t);
  }, [query]);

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
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}

      <h2>Modèles</h2>
      <p className="sub" style={{ margin: '-6px 0 12px' }}>Touche un modèle : une copie s’ouvre, prête à personnaliser.</p>
      <div className="grid">
        {templates === null && <p className="sub">Chargement…</p>}
        {templates?.filter((t) => allTemplates || !t.niche || /^\d/.test(t.id)).map((t) => (
          <button key={t.id} className="card" disabled={!!busy} onClick={() => run(`tpl-${t.id}`, () => api.fromTemplate(t.id))} title={t.description}>
            <span className="thumb"><DocThumb doc={templateDocs.get(t.id) ?? null} /></span>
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
      {(total > PAGE || query) && (
        <div className="search-box project-search">
          <input type="search" inputMode="search" enterKeyHint="search" placeholder={query ? 'Chercher un design' : `Chercher parmi tes ${total} designs`}
            aria-label="Chercher un design par son nom" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && <button className="btn icon" aria-label="Effacer la recherche" onClick={() => setQuery('')}>{Icons.close}</button>}
        </div>
      )}
      {projects === null && !error && <p className="sub">Chargement…</p>}
      {projects?.length === 0 && !query && <p className="sub">Aucun design pour l’instant : choisis un format ci-dessus, ou demande à ton IA d’en créer un.</p>}
      {projects?.length === 0 && !!query && <p className="sub">Aucun design ne contient « {query.trim()} » dans son nom.</p>}
      {!!query && !!projects?.length && <p className="sub" style={{ margin: '0 0 12px' }}>{total} design{total > 1 ? 's' : ''} trouvé{total > 1 ? 's' : ''}</p>}
      <div className="grid">
        {projects?.map((p) => (
          <div key={p.id} className="card-wrap">
            <button className="card" onClick={() => onOpen(p.id)}>
              <span className="thumb"><DocThumb doc={p.doc} /></span>
              <span className="name">{p.name}</span>
              <span className="meta">{ago(p.updatedAt)}</span>
            </button>
            <button className="btn icon card-action" aria-label={`Dupliquer ${p.name}`} title="Dupliquer" disabled={!!busy} onClick={() => duplicate(p.id)}>
              {busy === `dup-${p.id}` ? '…' : Icons.copy}
            </button>
          </div>
        ))}
      </div>
      {projects && projects.length < total && (
        <button className="btn more-btn" disabled={loadingMore} onClick={() => void more()}>
          {loadingMore ? 'Chargement…' : `Voir plus (${total - projects.length} autre${total - projects.length > 1 ? 's' : ''})`}
        </button>
      )}

      <div className="mcp-box">
        <b style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 20, display: 'inline-flex' }}>{Icons.ai}</span>Connecter ton IA</b>
        <p>Ajoute ce serveur MCP (Streamable HTTP) dans Claude, ChatGPT ou Cursor : <code>{mcpConnectorUrl(meta)}</code></p>
        {meta.workspaces && <p>Ton IA t’ouvre une page Calque : touche « Continuer » et elle travaille dans ton espace, sans inscription.</p>}
        <p style={{ marginBottom: 0 }}>Ensuite : « Crée une miniature YouTube pour ma vidéo sur… ». Le design apparaît ici en direct et tu peux le retoucher à la main.</p>
        {meta.workspaces && <KeyForAi />}
      </div>

      <ContextForm />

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
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </div>
  );
}


/** Community context: local codes that can improve Stak after human review. Email is required. */
function ContextForm() {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const body: ContextSubmissionInput = {
      email: text('email'),
      name: text('name') || undefined,
      country: text('country'),
      city: text('city') || undefined,
      language: text('language'),
      format: text('format') as ContextSubmissionInput['format'],
      sector: text('sector') || undefined,
      context: text('context'),
      avoid: text('avoid') || undefined,
      exampleUrl: text('exampleUrl') || undefined,
      consent: true,
      website: text('website'),
    };
    setStatus('sending');
    setMessage('');
    try {
      await api.submitContext(body);
      form.reset();
      setStatus('sent');
      setMessage('Merci. Ton contexte est en attente de validation avant intégration dans Stak.');
    } catch (e) {
      setStatus('error');
      setMessage((e as Error).message);
    }
  }

  return (
    <section className="context-box" aria-labelledby="context-title">
      <h2 id="context-title">Améliorer Stak avec ton contexte</h2>
      <p>
        Partage les codes de ton marché : pays, langue, prix, WhatsApp, paiement, confiance,
        mots qui marchent et erreurs à éviter. Ton email est obligatoire pour te répondre et
        reconnaître ta contribution. Rien n’est intégré automatiquement : chaque contexte est relu.
      </p>
      <form className="context-form" onSubmit={submit}>
        <div className="context-grid">
          <label>
            Email <span aria-hidden="true">*</span>
            <input name="email" type="email" autoComplete="email" inputMode="email" required aria-describedby="context-email-help" />
            <small id="context-email-help">Obligatoire. Il ne sera pas affiché publiquement.</small>
          </label>
          <label>
            Nom ou pseudo
            <input name="name" type="text" autoComplete="name" maxLength={100} />
          </label>
          <label>
            Pays <span aria-hidden="true">*</span>
            <input name="country" type="text" autoComplete="country-name" required minLength={2} maxLength={80} />
          </label>
          <label>
            Ville
            <input name="city" type="text" autoComplete="address-level2" maxLength={80} />
          </label>
          <label>
            Langue du public <span aria-hidden="true">*</span>
            <input name="language" type="text" required minLength={2} maxLength={60} placeholder="Français, wolof, créole…" />
          </label>
          <label>
            Format <span aria-hidden="true">*</span>
            <select name="format" required defaultValue="flyer">
              <option value="flyer">Flyer</option>
              <option value="affiche">Affiche</option>
              <option value="carrousel">Carrousel</option>
              <option value="autre">Autre</option>
            </select>
          </label>
          <label>
            Secteur
            <input name="sector" type="text" maxLength={100} placeholder="Commerce, événement, formation…" />
          </label>
          <label>
            Lien d’exemple
            <input name="exampleUrl" type="url" inputMode="url" maxLength={500} placeholder="https://…" />
          </label>
        </div>
        <label>
          Ce qui marche dans ton marché <span aria-hidden="true">*</span>
          <textarea name="context" required minLength={20} maxLength={4000} rows={5}
            placeholder="Exemple : le prix en monnaie locale et WhatsApp doivent être visibles immédiatement…" />
        </label>
        <label>
          Ce qu’il faut éviter
          <textarea name="avoid" maxLength={1500} rows={3}
            placeholder="Mots, couleurs, promesses ou codes qui ne marchent pas chez toi…" />
        </label>
        <label className="context-honeypot" aria-hidden="true">
          Site web
          <input name="website" type="text" tabIndex={-1} autoComplete="off" />
        </label>
        <label className="context-consent">
          <input name="consent" type="checkbox" required />
          <span>J’accepte que Stak relise ce contexte, l’utilise pour améliorer l’outil et me recontacte par email.</span>
        </label>
        <button className="btn primary context-submit" type="submit" disabled={status === 'sending'}>
          {status === 'sending' ? 'Envoi…' : 'Envoyer mon contexte'}
        </button>
        {message && (
          <p className={status === 'error' ? 'context-message error' : 'context-message'} role={status === 'error' ? 'alert' : 'status'}>
            {message}
          </p>
        )}
      </form>
    </section>
  );
}
