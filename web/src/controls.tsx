import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icons } from './icons';

export function Sheet({ title, onClose, children, actions }: {
  title: string; onClose?: () => void; children: ReactNode; actions?: ReactNode;
}) {
  return (
    <section className="sheet" aria-label={title}>
      <header className="sheet-head">
        <h3>{title}</h3>
        {actions}
        {onClose && <button className="btn ghost icon" onClick={onClose} aria-label="Fermer">{Icons.close}</button>}
      </header>
      <div className="sheet-body">{children}</div>
    </section>
  );
}

/** Previews on every move, commits once when the finger lifts. */
export function Slider({ label, value, min, max, step = 1, unit = '', onPreview, onCommit, format }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string;
  onPreview: (v: number) => void; onCommit: (v: number) => void; format?: (v: number) => string;
}) {
  const [v, setV] = useState(value);
  const dragging = useRef(false);
  const start = useRef(value);
  useEffect(() => { if (!dragging.current) setV(value); }, [value]);
  const finish = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (v !== start.current) onCommit(v);
  };
  return (
    <div className="field">
      <div className="field-label"><span>{label}</span><output>{format ? format(v) : `${Math.round(v * 100) / 100}${unit}`}</output></div>
      <input
        type="range" min={min} max={max} step={step} value={v} aria-label={label}
        onPointerDown={() => { dragging.current = true; start.current = v; }}
        onKeyDown={() => { if (!dragging.current) { dragging.current = true; start.current = v; } }}
        onChange={(e) => { const n = Number(e.target.value); setV(n); onPreview(n); }}
        onPointerUp={finish} onKeyUp={finish} onBlur={finish} onTouchEnd={finish}
      />
    </div>
  );
}

const valid = (s: string) => /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(s);
const toInputHex = (c: string) => {
  if (/^#[0-9a-f]{6}/i.test(c)) return c.slice(0, 7);
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map((x) => x + x).join('');
  const m = c.match(/[\d.]+/g);
  if (m && m.length >= 3) return '#' + m.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  return '#000000';
};

export function ColorField({ label, value, swatches, onPreview, onCommit }: {
  label?: string; value: string; swatches: string[]; onPreview: (c: string) => void; onCommit: (c: string) => void;
}) {
  const [hex, setHex] = useState(toInputHex(value));
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  useEffect(() => { setHex(toInputHex(value)); latest.current = value; }, [value]);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const done = () => onCommit(el.value);
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, [onCommit]);
  const uniq = [...new Set(swatches.map((s) => s.toLowerCase()))];
  return (
    <div className="field">
      {label && <div className="field-label"><span>{label}</span></div>}
      <div className="swatches">
        <label className="swatch swatch-picker" aria-label="Choisir une couleur">
          <input ref={input} type="color" value={toInputHex(value)} onChange={(e) => onPreview(e.target.value)} />
        </label>
        {uniq.map((c) => (
          <button key={c} className={`swatch ${toInputHex(value).toLowerCase() === c ? 'on' : ''}`} style={{ background: c }}
            onClick={() => onCommit(c)} aria-label={c} />
        ))}
        <input className="hex" type="text" value={hex} spellCheck={false} aria-label="Code couleur"
          onChange={(e) => setHex(e.target.value)}
          onBlur={() => { if (valid(hex) && hex !== latest.current) onCommit(hex); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && valid(hex)) onCommit(hex); }} />
      </div>
    </div>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label?: string;
}) {
  return (
    <div className="field">
      {label && <div className="field-label"><span>{label}</span></div>}
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={String(o.value)} role="radio" aria-checked={o.value === value} title={o.title}
            className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="toggle-row">
      <span>{label}</span>
      <button role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />
    </div>
  );
}
