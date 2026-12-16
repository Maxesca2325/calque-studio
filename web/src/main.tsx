import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { watchVersion } from './version';
import { api, clearToken, getToken, setToken, type Meta } from './api';
import { setFontCatalogue } from './browserEnv';
import { Home, OwnerDashboardPage } from './Home';
import { Editor } from './Editor';
import './styles.css';

const route = () => location.hash.match(/^#\/p\/([\w-]+)/)?.[1] ?? null;

function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState('');
  const [projectId, setProjectId] = useState(route);
  const [ownerPage, setOwnerPage] = useState(location.hash === '#/espace-proprietaire');

  const [needToken, setNeedToken] = useState(false);
  const [tokenInput, setTokenInput] = useState('');

  const [lost, setLost] = useState(false);

  /**
   * Hosted: everyone gets a private workspace without signing up. A link from an AI (?open=) opens the
   * AI's workspace on this device; otherwise a first visit makes a new one.
   */
  async function ensureWorkspace(m: Meta) {
    if (!m.workspaces) return;
    const params = new URLSearchParams(location.search);
    const open = params.get('open');
    if (open) {
      params.delete('open');
      history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
      try { setToken((await api.openLink(open)).key); } catch (e) { setError((e as Error).message); }
    }
    if (!getToken()) setToken((await api.newWorkspace()).key);
    try { await api.me(); } catch (e) { if ((e as { status?: number }).status === 401) setLost(true); else throw e; }
  }

  const load = () => api.meta()
    .then(async (m) => { await ensureWorkspace(m); setFontCatalogue(m.fonts); setMeta(m); setNeedToken(false); setError(''); })
    .catch((e) => { if (e.status === 401) setNeedToken(true); else setError(e.message); });

  useEffect(() => {
    void load();
    const fn = () => { setProjectId(route()); setOwnerPage(location.hash === '#/espace-proprietaire'); };
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);

  if (lost) return (
    <form className="login" onSubmit={(e) => { e.preventDefault(); if (tokenInput.trim()) { setToken(tokenInput.trim()); setLost(false); void load(); } }}>
      <h1>Stak</h1>
      <p className="sub">L’espace enregistré sur cet appareil n’est plus accessible.</p>
      <button className="btn primary" type="button" onClick={() => { clearToken(); setLost(false); void load(); }}>Commencer un nouvel espace</button>
      {meta?.google && <button className="btn" type="button" onClick={() => { clearToken(); void api.googleStart('/').then((r) => { location.href = r.url; }); }}>Retrouver mes projets avec Google</button>}
      <label htmlFor="token">J’ai une clé</label>
      <input id="token" type="password" autoComplete="off" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} />
      <button className="btn" type="submit" disabled={!tokenInput.trim()}>Ouvrir</button>
    </form>
  );
  if (needToken) return (
    <form className="login" onSubmit={(e) => { e.preventDefault(); setToken(tokenInput.trim()); void load(); }}>
      <h1>Stak</h1>
      <label htmlFor="token">Mot de passe</label>
      <input id="token" type="password" autoComplete="current-password" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} autoFocus />
      <button className="btn primary" type="submit" disabled={!tokenInput.trim()}>Entrer</button>
      {tokenInput && <p className="sub">Mot de passe refusé ? Il se trouve dans Render → calque-studio → Environment → STUDIO_TOKEN.</p>}
    </form>
  );
  if (error) return <div className="loading">Serveur injoignable : {error}</div>;
  if (!meta) return <div className="loading">Chargement…</div>;
  if (ownerPage) return <OwnerDashboardPage />;
  if (projectId) return <Editor key={projectId} id={projectId} meta={meta} onBack={() => { location.hash = ''; }} />;
  return <Home meta={meta} onOpen={(id) => { location.hash = `#/p/${id}`; }} />;
}

watchVersion();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
