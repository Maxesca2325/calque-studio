import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { watchVersion } from './version';
import { api, setToken, type Meta } from './api';
import { setFontCatalogue } from './browserEnv';
import { Home } from './Home';
import { Editor } from './Editor';
import './styles.css';

const route = () => location.hash.match(/^#\/p\/([\w-]+)/)?.[1] ?? null;

function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState('');
  const [projectId, setProjectId] = useState(route);

  const [needToken, setNeedToken] = useState(false);
  const [tokenInput, setTokenInput] = useState('');

  const load = () => api.meta()
    .then((m) => { setFontCatalogue(m.fonts); setMeta(m); setNeedToken(false); setError(''); })
    .catch((e) => { if (e.status === 401) setNeedToken(true); else setError(e.message); });

  useEffect(() => {
    void load();
    const fn = () => setProjectId(route());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);

  if (needToken) return (
    <form className="login" onSubmit={(e) => { e.preventDefault(); setToken(tokenInput.trim()); void load(); }}>
      <h1>Calque Studio</h1>
      <label htmlFor="token">Mot de passe</label>
      <input id="token" type="password" autoComplete="current-password" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} autoFocus />
      <button className="btn primary" type="submit" disabled={!tokenInput.trim()}>Entrer</button>
      {tokenInput && <p className="sub">Mot de passe refusé ? Il se trouve dans Render → calque-studio → Environment → STUDIO_TOKEN.</p>}
    </form>
  );
  if (error) return <div className="loading">Serveur injoignable : {error}</div>;
  if (!meta) return <div className="loading">Chargement…</div>;
  if (projectId) return <Editor key={projectId} id={projectId} meta={meta} onBack={() => { location.hash = ''; }} />;
  return <Home meta={meta} onOpen={(id) => { location.hash = `#/p/${id}`; }} />;
}

watchVersion();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
