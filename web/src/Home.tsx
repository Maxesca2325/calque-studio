import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Document } from '../../core/schema';
import { renderDocument } from '../../core/render';
import { api, mcpConnectorUrl, setToken, type ContextSubmissionInput, type Me, type Meta, type OwnerMetrics, type ProjectPage, type TemplateEntry } from './api';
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
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string } | null>(null);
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

  async function removeProject(id: string) {
    setBusy(`del-${id}`);
    setError('');
    try {
      await api.remove(id);
      setConfirmDelete(null);
      await reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }

  async function duplicate(id: string) {
    setBusy(`dup-${id}`);
    try { await api.duplicate(id); await reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }

  return (
    <main className="home">
      <h1>Stak</h1>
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
            <button className="btn icon card-action card-delete" aria-label={`Supprimer ${p.name}`} title="Supprimer" disabled={!!busy} onClick={() => setConfirmDelete({ id: p.id, name: p.name })}>
              {Icons.trash}
            </button>
          </div>
        ))}
      </div>
      {confirmDelete && (
        <div className="confirm-box" role="alertdialog" aria-labelledby="delete-title" aria-describedby="delete-desc">
          <b id="delete-title">Supprimer « {confirmDelete.name} » ?</b>
          <p id="delete-desc">Cette suppression est définitive. Le projet ne sera plus dans ta liste.</p>
          <div className="row">
            <button className="btn" disabled={!!busy} onClick={() => setConfirmDelete(null)}>Annuler</button>
            <button className="btn danger-solid" disabled={!!busy} onClick={() => void removeProject(confirmDelete.id)}>
              {busy === `del-${confirmDelete.id}` ? 'Suppression…' : 'Oui, supprimer'}
            </button>
          </div>
        </div>
      )}
      {projects && projects.length < total && (
        <button className="btn more-btn" disabled={loadingMore} onClick={() => void more()}>
          {loadingMore ? 'Chargement…' : `Voir plus (${total - projects.length} autre${total - projects.length > 1 ? 's' : ''})`}
        </button>
      )}

      <div className="mcp-box">
        <b style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 20, display: 'inline-flex' }}>{Icons.ai}</span>Connecter ton IA</b>
        <p>Génère ton lien MCP avec clé intégrée, copie-le, puis colle-le dans ton IA. C’est le moyen le plus simple de connecter Stak.</p>
        {meta.workspaces ? <KeyForAi /> : <p><code>{mcpConnectorUrl(meta)}</code></p>}
        <details>
          <summary>Option avancée OAuth</summary>
          <p>Si ton IA propose une connexion OAuth, tu peux aussi utiliser l’adresse MCP sans clé : <code>{mcpConnectorUrl(meta)}</code></p>
          {meta.workspaces && <p>Ton IA t’ouvrira une page Stak : touche « Continuer » et elle travaillera dans ton espace.</p>}
        </details>
        <p style={{ marginBottom: 0 }}>Ensuite demande par exemple : « Crée un flyer pour… ». Le design apparaîtra ici et tu pourras le retoucher à la main.</p>
      </div>

      <ContextForm />

      {meta.workspaces && <MySpace projectCount={total} />}
    </main>
  );
}


/**
 * Private product dashboard on an unlisted hash page, never on the home page.
 * Owner workspace only; /admin stays a 404.
 */
export function OwnerDashboardPage() {
  const [state, setState] = useState<'checking' | 'denied' | 'ready'>('checking');
  const [metrics, setMetrics] = useState<OwnerMetrics | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try { setMetrics(await api.ownerMetrics()); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    let alive = true;
    api.me()
      .then((me) => {
        if (!alive) return;
        if (!me.owner) { setState('denied'); return; }
        setState('ready');
        void load();
      })
      .catch(() => { if (alive) setState('denied'); });
    return () => { alive = false; };
  }, []);

  if (state === 'checking') return <main className="home"><p className="sub">Chargement…</p></main>;
  if (state === 'denied') return <main className="home"><h1>Stak</h1><p className="sub">Page introuvable.</p></main>;

  const n = (value: number) => value.toLocaleString('fr-FR');
  const bytes = (value: number) => value >= 1024 ** 3
    ? `${(value / 1024 ** 3).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} Go`
    : value >= 1024 ** 2
      ? `${(value / 1024 ** 2).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`
      : `${Math.ceil(value / 1024).toLocaleString('fr-FR')} Ko`;
  const maxSeries = Math.max(1, ...(metrics?.series.flatMap((d) => [d.newWorkspaces, d.projectsUpdated]) ?? [1]));
  const storageAlert = metrics
    ? metrics.usage.storageBytes >= 800 * 1024 * 1024
      ? 'Stockage communautaire élevé : surveille Supabase et les anciens exports.'
      : metrics.usage.storageBytes >= 500 * 1024 * 1024
        ? 'Stockage communautaire à surveiller.'
        : ''
    : '';

  return (
    <main className="home owner-page">
    <section className="owner-dashboard" aria-labelledby="owner-dashboard-title">
      <div className="owner-dashboard-head">
        <div>
          <h2 id="owner-dashboard-title">Tableau de bord propriétaire</h2>
          <p>Page séparée non listée. Visible seulement dans ton espace propriétaire.</p>
        </div>
        <button className="btn" disabled={loading} onClick={() => void load()}>
          {loading ? 'Actualisation…' : 'Actualiser'}
        </button>
      </div>

      {error && <p role="alert" className="owner-dashboard-error">{error}</p>}
      {!metrics && !error && <p className="sub">Chargement des statistiques…</p>}
      {metrics && (
        <>
          <div className="owner-metrics-grid">
            <article><span>Visiteurs / espaces</span><strong>{n(metrics.visitors.totalWorkspaces)}</strong><small>+{n(metrics.visitors.new7d)} sur 7 jours</small></article>
            <article><span>Actifs 24 h</span><strong>{n(metrics.visitors.active24h)}</strong><small>{n(metrics.visitors.active7d)} sur 7 jours</small></article>
            <article><span>Utilisateurs créateurs</span><strong>{n(metrics.usage.workspacesWithProjects)}</strong><small>espaces avec au moins un projet</small></article>
            <article><span>Projets communautaires</span><strong>{n(metrics.usage.projects)}</strong><small>{n(metrics.usage.projectsActive7d)} actifs sur 7 jours</small></article>
            <article><span>Exports</span><strong>{n(metrics.usage.exports)}</strong><small>{n(metrics.usage.workspacesWithExports)} espaces exporteurs</small></article>
            <article><span>IA connectées</span><strong>{n(metrics.usage.workspacesWithAi)}</strong><small>{n(metrics.ai.keys)} clés IA, {n(metrics.ai.oauthTokens)} OAuth actifs</small></article>
            <article><span>Contextes reçus</span><strong>{n(metrics.context.total)}</strong><small>{metrics.context.available ? `${n(metrics.context.pending)} en attente, +${n(metrics.context.new7d)} sur 7 jours` : 'collecte pas encore activée en base'}</small></article>
            <article><span>Stockage communautaire</span><strong>{bytes(metrics.usage.storageBytes)}</strong><small>{n(metrics.usage.assets)} images importées</small></article>
          </div>

          {storageAlert && <p role="alert" className="owner-dashboard-alert">{storageAlert}</p>}

          <div className="owner-dashboard-columns">
            <div>
              <h3>14 derniers jours</h3>
              <div className="owner-series" aria-label="Nouveaux espaces et projets mis à jour par jour">
                {metrics.series.map((d) => (
                  <div className="owner-series-row" key={d.day}>
                    <span>{new Date(`${d.day}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
                    <div className="owner-bars">
                      <i className="visitors" style={{ width: `${Math.max(2, d.newWorkspaces / maxSeries * 100)}%` }} />
                      <i className="projects" style={{ width: `${Math.max(2, d.projectsUpdated / maxSeries * 100)}%` }} />
                    </div>
                    <small>{n(d.newWorkspaces)} / {n(d.projectsUpdated)}</small>
                  </div>
                ))}
              </div>
              <p className="owner-dashboard-note">Jaune : nouveaux espaces. Violet : projets mis à jour.</p>
            </div>

            <div>
              <h3>Détail</h3>
              <dl className="owner-detail">
                <div><dt>Nouveaux espaces 24 h / 30 j</dt><dd>{n(metrics.visitors.new24h)} / {n(metrics.visitors.new30d)}</dd></div>
                <div><dt>Actifs 30 jours</dt><dd>{n(metrics.visitors.active30d)}</dd></div>
                <div><dt>Comptes Google liés</dt><dd>{n(metrics.visitors.googleLinked)}</dd></div>
                <div><dt>Projets actifs 30 jours</dt><dd>{n(metrics.usage.projectsActive30d)}</dd></div>
                <div><dt>Clients OAuth enregistrés</dt><dd>{n(metrics.ai.oauthClients)}</dd></div>
                <div><dt>Contextes intégrés</dt><dd>{n(metrics.context.integrated)}</dd></div>
                <div><dt>Pays / langues des contextes</dt><dd>{n(metrics.context.countries)} / {n(metrics.context.languages)}</dd></div>
                <div><dt>Formats de contexte</dt><dd>{n(metrics.context.formats.flyer)} flyers, {n(metrics.context.formats.affiche)} affiches, {n(metrics.context.formats.carrousel)} carrousels</dd></div>
              </dl>
            </div>
          </div>

          <p className="owner-dashboard-note">
            Un visiteur = un espace/appareil créé automatiquement, pas forcément une personne unique.
            Ton espace propriétaire est exclu des chiffres communautaires. Aucun email, nom, projet ou contexte individuel n’est affiché.
            Mis à jour le {new Date(metrics.generatedAt).toLocaleString('fr-FR')}.
          </p>
        </>
      )}
    </section>
    </main>
  );
}

/** For an AI that cannot sign in by itself: a complete MCP address carrying a workspace key. */
function KeyForAi() {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function generate(regenerate = false) {
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      if (regenerate) await api.revokeKeys('IA');
      const r = await api.newKey('IA');
      setUrl(r.mcpUrl);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch { setError('Copie impossible automatiquement : sélectionne le lien et copie-le manuellement.'); }
  }

  return (
    <div className="key-box">
      <p><b>Lien MCP avec clé intégrée</b></p>
      <p>Pour connecter facilement une IA qui ne propose pas OAuth, génère une adresse MCP complète. Elle donne accès à ton espace Stak : ne la partage jamais publiquement, ne la mets pas dans un groupe et ne l’envoie pas à quelqu’un d’autre.</p>
      {!url && (
        <button className="btn primary" disabled={busy} onClick={() => void generate(false)}>
          {busy ? 'Génération…' : 'Créer adresse avec clé'}
        </button>
      )}
      {url && (
        <>
          <label>
            Adresse MCP complète
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Adresse MCP complète avec clé" />
          </label>
          <div className="row">
            <button className="btn primary" onClick={() => void copy()}>{copied ? 'Copié' : 'Copier le lien MCP'}</button>
            <button className="btn" disabled={busy} onClick={() => void generate(true)}>{busy ? 'Régénération…' : 'Révoquer et régénérer'}</button>
            <button className="btn" disabled={busy} onClick={() => api.revokeKeys('IA').then(() => { setUrl(''); setCopied(false); }).catch((e) => setError(e.message))}>Révoquer les clés IA</button>
          </div>
          <p role="status">{copied ? 'Lien copié. Colle-le seulement dans ton IA.' : 'Garde ce lien comme un mot de passe.'}</p>
        </>
      )}
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    </div>
  );
}

/** Private workspace, installed-app transfer and recovery on Android and iOS. Browser and installed-app storage can be separate. */
function MySpace({ projectCount }: { projectCount: number }) {
  const [me, setMe] = useState<Me | null>(null);
  const [link, setLink] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const standalone = typeof window !== 'undefined' && (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
  useEffect(() => { api.me().then(setMe).catch(() => undefined); }, []);
  if (!me) return null;

  const transferCode = link ? new URL(link).searchParams.get('open') ?? '' : '';

  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopied(label); }
    catch { setError('Copie impossible automatiquement : sélectionne le texte et copie-le manuellement.'); }
  }

  async function recover() {
    const raw = code.trim();
    if (!raw) return;
    setError('');
    try {
      const open = raw.includes('open=') ? new URL(raw).searchParams.get('open') ?? raw : raw;
      const r = await api.openLink(open);
      setToken(r.key);
      location.reload();
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="mcp-box">
      <b style={{ color: 'var(--text)' }}>Mon espace et application installée</b>
      <p>Tes designs sont privés : seuls toi et les IA que tu branches les voient.</p>
      <p>
        Important avant d’installer Stak sur l’écran d’accueil, sur Android ou iOS : l’application installée peut avoir un stockage séparé de ton navigateur.
        Elle peut donc s’ouvrir sur un espace vide même si tes projets existent dans ton navigateur. Génère d’abord un lien ou code de transfert,
        puis ouvre ce lien dans l’application installée ou colle le code ci-dessous. Ne vide pas les données de ton navigateur avant le transfert.
      </p>
      {standalone && projectCount === 0 && (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          Tu es dans l’application installée et aucun projet n’est visible ici. Tes projets du navigateur ne sont pas forcément perdus :
          récupère ton espace avec le lien/code de transfert créé dans ton navigateur, ou avec Google si tu l’avais lié.
        </p>
      )}
      {me.google
        ? <p>Projets gardés avec ton compte Google{me.googleEmail ? ` (${me.googleEmail})` : ''}. Sur un autre appareil ou dans l’application installée, choisis « Retrouver mes projets avec Google ».</p>
        : me.googleAvailable
          ? <p>Pour ne pas les perdre si tu changes d’appareil :{' '}
              <button className="btn primary" style={{ display: 'inline-flex', marginTop: 8 }} onClick={() => api.googleStart('/').then((r) => { location.href = r.url; }).catch((e) => setError(e.message))}>Garder mes projets avec Google</button></p>
          : <p>La récupération Google n’est pas activée sur cette version. Utilise le lien/code de transfert avant d’installer ou de changer d’appareil.</p>}
      {link ? (
        <div className="key-box">
          <label>Lien de transfert, valable 24 h<input readOnly value={link} onFocus={(e) => e.currentTarget.select()} /></label>
          <label>Code de transfert<input readOnly value={transferCode} onFocus={(e) => e.currentTarget.select()} /></label>
          <div className="row">
            <button className="btn primary" onClick={() => void copy(link, 'lien')}>{copied === 'lien' ? 'Lien copié' : 'Copier le lien'}</button>
            <button className="btn" onClick={() => void copy(transferCode, 'code')}>{copied === 'code' ? 'Code copié' : 'Copier le code'}</button>
          </div>
          <p>Ce lien/code ouvre ton espace. Garde-le pour toi et utilise-le dans l’application installée.</p>
        </div>
      ) : (
        <p><button className="btn" onClick={() => api.deviceLink().then((r) => setLink(r.url)).catch((e) => setError(e.message))}>Créer un lien/code de transfert</button></p>
      )}
      <div className="key-box">
        <label>
          Récupérer mon espace dans cette application
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Colle le lien ou le code de transfert" autoComplete="off" />
        </label>
        <button className="btn primary" disabled={!code.trim()} onClick={() => void recover()}>Récupérer mes projets</button>
      </div>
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
