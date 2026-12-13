import { useEffect, useState } from 'react';
import { subjectEdgesFromFrac, type ImageLayer } from '../../core/schema';
import { api } from './api';
import { Seg, Slider, Switch } from './controls';
import { LOOKS, type Adjust } from '../../core/adjust';
import type { Bind } from './panels';

/** Cut-outs still running, by layer id: survives the panel being closed and reopened. */
const running = new Map<string, number>();

export function CutoutPanel({ b, onError }: { b: Bind<ImageLayer>; onError: (m: string) => void }) {
  const l = b.layer;
  const [startedAt, setStartedAt] = useState<number | null>(running.get(l.id) ?? null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const t = window.setInterval(() => {
      setNow(Date.now());
      if (!running.has(l.id)) setStartedAt(null);
    }, 250);
    return () => window.clearInterval(t);
  }, [startedAt, l.id]);

  async function cut() {
    const t0 = Date.now();
    running.set(l.id, t0);
    setStartedAt(t0);
    try {
      const a = await api.removeBackground(l.src);
      b.commit({ src: a.src, originalSrc: l.originalSrc ?? l.src, subjectEdges: a.frac ? subjectEdgesFromFrac(a.frac) : null });
    } catch (e) {
      onError(`Détourage impossible : ${(e as Error).message}`);
    } finally {
      running.delete(l.id);
      setStartedAt(null);
    }
  }

  const elapsed = startedAt ? (now - startedAt) / 1000 : 0;
  // The server gives no progress: the bar follows the typical duration (≈4 s warm, ≈20 s on a cold start).
  const pct = startedAt ? Math.min(95, 100 * (1 - Math.exp(-elapsed / 6))) : 0;
  const step = elapsed < 1.5 ? 'Envoi de l’image…' : elapsed < 8 ? 'Détection du sujet…' : 'Chargement du modèle (premier détourage)…';

  return (
    <>
      {startedAt ? (
        <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Détourage en cours">
          <div className="progress-bar" style={{ width: `${pct}%` }} />
          <p className="hint">{step} {Math.floor(elapsed)} s</p>
        </div>
      ) : (
        <button className="btn primary" style={{ width: '100%' }} onClick={cut}>
          {l.originalSrc ? 'Détourer à nouveau' : 'Détourer le sujet'}
        </button>
      )}
      <p className="hint">Retire l’arrière-plan (personne, produit, animal). L’image d’origine est conservée : tu peux revenir en arrière à tout moment.</p>
      {l.originalSrc && !startedAt && (
        <button className="btn" onClick={() => b.commit({ src: l.originalSrc!, originalSrc: null, subjectEdges: null })}>Revenir à l’image d’origine</button>
      )}
    </>
  );
}

type Fade = NonNullable<ImageLayer['gradientFade']>;
const DEFAULT_FADE: Fade = { direction: 'bottom', start: 60, intensity: 100 };

export function FadePanel({ b }: { b: Bind<ImageLayer> }) {
  const f = b.layer.gradientFade ?? DEFAULT_FADE;
  const set = (p: Partial<Fade>, fn: (x: Partial<ImageLayer>) => void) => fn({ gradientFade: { ...f, ...p } });
  return (
    <>
      <Switch label="Fondu progressif" on={!!b.layer.gradientFade} onChange={(on) => b.commit({ gradientFade: on ? f : null })} />
      {b.layer.gradientFade && (
        <>
          <Seg label="Bord qui disparaît" value={f.direction} onChange={(v) => set({ direction: v }, b.commit)}
            options={[{ value: 'bottom', label: 'Bas' }, { value: 'top', label: 'Haut' }, { value: 'left', label: 'Gauche' }, { value: 'right', label: 'Droite' }]} />
          <Slider label="Début du fondu" value={f.start} min={0} max={100} unit=" %"
            onPreview={(v) => set({ start: v }, b.preview)} onCommit={(v) => set({ start: v }, b.commit)} />
          <Slider label="Intensité" value={f.intensity} min={0} max={100} unit=" %"
            onPreview={(v) => set({ intensity: v }, b.preview)} onCommit={(v) => set({ intensity: v }, b.commit)} />
          <p className="hint">Début : jusqu’où l’image reste nette, depuis le bord opposé. Intensité : 100 % = totalement transparent au bord.</p>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- photo look (Lightroom-style)


const LOOK_SLIDERS: { key: keyof Adjust; label: string; min: number; max: number; step?: number }[] = [
  { key: 'exposure', label: 'Exposition', min: -2, max: 2, step: 0.05 },
  { key: 'temperature', label: 'Température', min: -100, max: 100 },
  { key: 'highlights', label: 'Hautes lumières', min: -100, max: 100 },
  { key: 'shadows', label: 'Ombres', min: -100, max: 100 },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100 },
  { key: 'clarity', label: 'Clarté', min: -100, max: 100 },
  { key: 'sharpen', label: 'Netteté', min: 0, max: 100 },
];

export function LookPanel({ b }: { b: Bind<ImageLayer> }) {
  const l = b.layer;
  const adj = l.adjust ?? {};
  const setAdj = (p: Partial<Adjust>, fn: (x: Partial<ImageLayer>) => void) => {
    const next = { ...adj, ...p } as Record<string, unknown>;
    for (const k of Object.keys(next)) if (next[k] === 0 || next[k] === undefined) delete next[k];
    fn({ adjust: Object.keys(next).length ? (next as Adjust) : null });
  };
  return (
    <>
      <div className="field">
        <div className="field-label"><span>Look</span></div>
        <div className="seg" role="radiogroup" aria-label="Look" style={{ flexWrap: 'wrap' }}>
          <button role="radio" aria-checked={!l.look} className={!l.look ? 'on' : ''} onClick={() => b.commit({ look: null })}>Aucun</button>
          {Object.entries(LOOKS).map(([id, v]) => (
            <button key={id} role="radio" aria-checked={l.look === id} className={l.look === id ? 'on' : ''} title={v.use} onClick={() => b.commit({ look: id })}>{v.label}</button>
          ))}
        </div>
      </div>
      {LOOK_SLIDERS.map((s) => (
        <Slider key={s.key} label={s.label} value={(adj[s.key] as number | undefined) ?? 0} min={s.min} max={s.max} step={s.step}
          onPreview={(v) => setAdj({ [s.key]: v }, b.preview)} onCommit={(v) => setAdj({ [s.key]: v }, b.commit)} />
      ))}
      <Slider label="Vignettage" value={adj.vignette?.amount ?? 0} min={-100} max={100}
        onPreview={(v) => setAdj({ vignette: v ? { amount: v, size: 50, softness: 60 } : undefined }, b.preview)}
        onCommit={(v) => setAdj({ vignette: v ? { amount: v, size: 50, softness: 60 } : undefined }, b.commit)} />
      <Slider label="Grain" value={adj.grain?.amount ?? 0} min={0} max={100}
        onPreview={(v) => setAdj({ grain: v ? { amount: v, size: 1.5, seed: 7 } : undefined }, b.preview)}
        onCommit={(v) => setAdj({ grain: v ? { amount: v, size: 1.5, seed: 7 } : undefined }, b.commit)} />
      <p className="hint">Le look donne l’ambiance de la niche ; les curseurs l’affinent. Un peu de grain relie la photo au reste du visuel.</p>
    </>
  );
}
