import { useEffect, useRef, useState } from 'react';
import type { IconLayer } from '../../core/schema';
import { iconSrc } from '../../core/icons';
import { api, type StockPhoto } from './api';
import { ColorField, Seg } from './controls';
import { Icons } from './icons';
import type { Bind } from './panels';

function SearchBox({ value, placeholder, onChange, onSubmit }: { value: string; placeholder: string; onChange: (v: string) => void; onSubmit: () => void }) {
  return (
    <form className="search-box" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <input type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} enterKeyHint="search" />
      <button className="btn primary icon" aria-label="Rechercher">{Icons.search}</button>
    </form>
  );
}

// ------------------------------------------------------------------ stock photos (Unsplash, Pixabay or Pexels)

const SOURCES = {
  unsplash: { name: 'Unsplash', url: 'https://unsplash.com/?utm_source=calque_studio&utm_medium=referral' },
  pixabay: { name: 'Pixabay', url: 'https://pixabay.com/' },
  pexels: { name: 'Pexels', url: 'https://www.pexels.com/' },
} as const;

export function StockPanel({ onPick, onUpload, onError }: {
  onPick: (p: StockPhoto) => Promise<void>; onUpload: () => void; onError: (m: string) => void;
}) {
  const [q, setQ] = useState('');
  const [orientation, setOrientation] = useState('');
  const [results, setResults] = useState<StockPhoto[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function search(o = orientation) {
    if (!q.trim()) return;
    setLoading(true);
    setError('');
    try { setResults(await api.stockPhotos(q.trim(), o || undefined)); }
    catch (e) { setError((e as Error).message); setResults(null); }
    finally { setLoading(false); }
  }

  async function pick(p: StockPhoto) {
    setAdding(p.id);
    try { await onPick(p); } catch (e) { onError(`Import impossible : ${(e as Error).message}`); } finally { setAdding(null); }
  }

  return (
    <>
      <button className="btn" style={{ width: '100%' }} onClick={onUpload}>{Icons.image}Depuis mon appareil</button>
      <h4 className="panel-sub">Photos stock gratuites</h4>
      <SearchBox value={q} onChange={setQ} onSubmit={() => search()} placeholder="Ex. : sneaker blanche, café, montagne…" />
      <Seg value={orientation} onChange={(v) => { setOrientation(v); if (results) void search(v); }}
        options={[{ value: '', label: 'Toutes' }, { value: 'landscape', label: 'Paysage' }, { value: 'portrait', label: 'Portrait' }, { value: 'square', label: 'Carré' }]} />
      <p className="hint">Astuce : les mots-clés en anglais donnent plus de résultats (« white sneaker studio »).</p>
      {loading && <p className="hint">Recherche…</p>}
      {error && <p className="hint" style={{ color: 'var(--danger)' }}>{error}</p>}
      {results && !results.length && <p className="hint">Aucune photo trouvée.</p>}
      <div className="stock-grid">
        {results?.map((p) => (
          <button key={p.id} className="stock-item" style={{ background: p.avg_color }} disabled={adding !== null} onClick={() => pick(p)}
            aria-label={`Ajouter : ${p.alt || 'photo'} — ${p.photographer}`}>
            <img src={p.preview_url} alt="" loading="lazy" />
            <span>{adding === p.id ? 'Ajout…' : p.photographer}</span>
          </button>
        ))}
      </div>
      {results?.[0] && <p className="hint">Photos fournies par <a href={SOURCES[results[0].source].url} target="_blank" rel="noreferrer">{SOURCES[results[0].source].name}</a> — libres d’utilisation, créditer le photographe est apprécié.</p>}
    </>
  );
}

// ------------------------------------------------------------------ icons (Iconify)

const POPULAR = [
  'simple-icons:whatsapp', 'simple-icons:instagram', 'simple-icons:tiktok', 'simple-icons:youtube',
  'lucide:phone', 'lucide:map-pin', 'lucide:mail', 'lucide:clock',
  'lucide:shopping-cart', 'lucide:star', 'lucide:arrow-right', 'lucide:check',
  'lucide:heart', 'lucide:calendar', 'lucide:gift', 'lucide:globe',
];

export function IconsPanel({ onPick }: { onPick: (name: string) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef<number>();

  async function search(v = q) {
    if (!v.trim()) { setResults(null); return; }
    setLoading(true);
    setError('');
    try { setResults(await api.icons(v.trim())); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const list = results ?? POPULAR;
  return (
    <>
      <SearchBox value={q} placeholder="Ex. : phone, location, cart, instagram…"
        onChange={(v) => { setQ(v); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void search(v), 450); }}
        onSubmit={() => search()} />
      <p className="hint">{results ? `${results.length} icônes` : 'Populaires'} · mots-clés en anglais · touche une icône pour l’ajouter</p>
      {loading && <p className="hint">Recherche…</p>}
      {error && <p className="hint" style={{ color: 'var(--danger)' }}>{error}</p>}
      <div className="icon-grid">
        {list.map((name) => (
          <button key={name} className="icon-item" onClick={() => onPick(name)} title={name} aria-label={`Ajouter l’icône ${name}`}>
            <img src={iconSrc({ iconName: name, color: '#f2f3f5' })} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <p className="hint">Icônes vectorielles <a href="https://iconify.design" target="_blank" rel="noreferrer">Iconify</a> (Lucide, Material, Phosphor, Tabler, Simple Icons, Remix).</p>
    </>
  );
}

const isHex = (c: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c);

export function IconColorPanel({ b, swatches }: { b: Bind<IconLayer>; swatches: string[] }) {
  return (
    <ColorField value={b.layer.color} swatches={swatches.filter(isHex)}
      onPreview={(c) => isHex(c) && b.preview({ color: c })} onCommit={(c) => isHex(c) && b.commit({ color: c })} />
  );
}
