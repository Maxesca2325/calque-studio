import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, type Meta } from './api';
import { setFontCatalogue } from './browserEnv';
import { Home } from './Home';
import { Editor } from './Editor';
import './styles.css';

const route = () => location.hash.match(/^#\/p\/([\w-]+)/)?.[1] ?? null;

function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState('');
  const [projectId, setProjectId] = useState(route);

  useEffect(() => {
    api.meta().then((m) => { setFontCatalogue(m.fonts); setMeta(m); }).catch((e) => setError(e.message));
    const fn = () => setProjectId(route());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);

  if (error) return <div className="loading">{error.includes('token') || error.includes('401') ? 'Accès refusé : ouvre le lien avec ?token=…' : `Serveur injoignable : ${error}`}</div>;
  if (!meta) return <div className="loading">Chargement…</div>;
  if (projectId) return <Editor key={projectId} id={projectId} meta={meta} onBack={() => { location.hash = ''; }} />;
  return <Home meta={meta} onOpen={(id) => { location.hash = `#/p/${id}`; }} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
