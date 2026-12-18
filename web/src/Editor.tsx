import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Background, IconLayer, ImageLayer, Layer, ShapeLayer, TextLayer } from '../../core/schema';
import type { Operation } from '../../core/ops';
import { childToCanvas, layerBounds } from '../../core/geometry';
import type { PenPath } from '../../core/pen';
import { penDraftLayer } from '../../core/penDraft';
import { penEditFromLayer } from '../../core/penEdit';
import { copyLayers, freshId, parseLayers, readLayers, withFreshIds } from './clipboard';
import { api, type Commit, type Meta } from './api';
import { useProject } from './useProject';
import { Stage } from './Stage';
import { Sheet } from './controls';
import { Icons } from './icons';
import {
  AdjustPanel, BackgroundPanel, BandPanel, BevelPanel, CropPanel, DEFAULT_GRID, ExportPanel, ExtrudePanel, FontPanel, GlowPanel,
  GradientTextPanel, GridPanel, GroupPanel, InnerStrokePanel, LayerPanel, LayersPanel, MaskPanel, OutlinePanel, PaintEditor, RadiusPanel,
  ShadowEditor, ShapeKindPanel, SpacingPanel, StrokePanel, StylesPanel, TextPanel, PATH_PRESETS, swatchesFrom, type Bind, type GridSettings,
} from './panels';

import { CutoutPanel, FadePanel, LookPanel } from './imagePanels';
import { IconColorPanel, IconsPanel, StockPanel } from './mediaPanels';
import { onStale } from './version';

const GRID_KEY = 'calque.grid';
function loadGrid(): GridSettings {
  try { return { ...DEFAULT_GRID, ...JSON.parse(localStorage.getItem(GRID_KEY) ?? '{}') }; } catch { return DEFAULT_GRID; }
}

interface Toast { id: number; kind: 'agent' | 'error' | 'info'; text: ReactNode; action?: { label: string; run: () => void } }

type Tool = { id: string; label: string; icon: ReactNode; action?: () => void; danger?: boolean };

const TITLES: Record<string, string> = {
  styles: 'Styles', text: 'Modifier le texte', font: 'Police', color: 'Couleur', outline: 'Contour', shadow: 'Ombre',
  glow: 'Lueur', extrude: '3D', bevel: 'Biseau / chrome', stitch: 'Contour intérieur', curve: 'Courbe', band: 'Bandeau', spacing: 'Espacement', layer: 'Calque',
  kind: 'Forme', stroke: 'Contour', radius: 'Coins', adjust: 'Ajuster', background: 'Arrière-plan',
  layers: 'Calques et activité', export: 'Exporter', 'add-shape': 'Ajouter une forme', paste: 'Coller',
  'add-image': 'Ajouter une image', 'add-icon': 'Icônes', 'icon-color': 'Couleur de l’icône',
  mask: 'Masque', crop: 'Recadrer', cutout: 'Détourage', look: 'Look et retouche photo', fade: 'Fondu progressif', gradient: 'Dégradé du texte', group: 'Groupe', grid: 'Grille et guides',
  align: 'Aligner',
};

const newId = (p: string) => `${p}-${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 4)}`;

function useIsDesktop() {
  const q = '(min-width: 900px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const fn = () => setM(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return m;
}

export function Editor({ id, meta, onBack }: { id: string; meta: Meta; onBack: () => void }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const setSelectedId = (sid: string | null) => setSelectedIds(sid ? [sid] : []);
  const toggleSelect = (sid: string) => setSelectedIds((ids) => (ids.includes(sid) ? ids.filter((x) => x !== sid) : [...ids, sid]));
  const [panel, setPanel] = useState<string | null>(null);
  const [penMode, setPenMode] = useState(false);
  const [penEditId, setPenEditId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [aiFlash, setAiFlash] = useState<{ ids: string[]; key: number }>({ ids: [], key: 0 });
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadMode = useRef<'add' | 'background' | 'replace'>('add');
  const desktop = useIsDesktop();
  const swatches = swatchesFrom(meta);
  const [grid, setGridState] = useState<GridSettings>(loadGrid);
  const setGrid = (g: GridSettings) => {
    setGridState(g);
    try { localStorage.setItem(GRID_KEY, JSON.stringify(g)); } catch { /* private mode */ }
  };

  const toast = useCallback((t: Omit<Toast, 'id'>, ms = 5000) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), ms);
  }, []);

  const undoRef = useRef<() => void>(() => undefined);
  const onAgent = useCallback((c: Commit) => {
    setAiFlash((f) => ({ ids: c.changed, key: f.key + 1 }));
    if (c.summary[0]?.startsWith('annulé') || c.summary[0]?.startsWith('rétabli')) return;
    toast({
      kind: 'agent',
      text: <><b>L’IA a modifié</b> {c.summary.slice(0, 3).join(' · ')}{c.summary.length > 3 ? ` (+${c.summary.length - 3})` : ''}</>,
      action: { label: 'Annuler', run: () => undoRef.current() },
    }, 7000);
  }, [toast]);
  const onError = useCallback((m: string) => toast({ kind: 'error', text: m }), [toast]);
  useEffect(() => onStale(() => toast({
    kind: 'info', text: <><b>Nouvelle version de l’éditeur</b> — recharge pour voir tous les calques.</>,
    action: { label: 'Recharger', run: () => location.reload() },
  }, 600000)), [toast]);

  const p = useProject(id, meta.realtime, onAgent, onError);
  undoRef.current = p.undo;
  const doc = p.doc;
  const selected = doc?.layers.find((l) => l.id === selectedId) ?? null;
  const selectedLayers = doc ? selectedIds.map((sid) => doc.layers.find((l) => l.id === sid)).filter((l): l is Layer => !!l) : [];
  const multi = selectedLayers.length >= 2;

  // Drop ids whose layer no longer exists (deleted here or by the agent).
  useEffect(() => {
    if (!doc) return;
    const present = selectedIds.filter((sid) => doc.layers.some((l) => l.id === sid));
    if (present.length !== selectedIds.length) {
      setSelectedIds(present);
      if (!present.length) setPanel((x) => (x === 'layers' || x === 'export' || x === 'background' ? x : null));
    }
  }, [doc, selectedIds]);

  // Keep the open tool when switching between layers of the same type (PixelLab behaviour).
  const select = (sid: string | null) => {
    if (sid === selectedId) return;
    const before = doc?.layers.find((l) => l.id === selectedId)?.type;
    const after = doc?.layers.find((l) => l.id === sid)?.type;
    setSelectedId(sid);
    setPanel((x) => (x === 'layers' || x === 'export' || (sid && before === after) ? x : null));
  };

  // Close panels that do not match the current selection count.
  useEffect(() => {
    if (multi && panel && !['align', 'layers', 'export', 'grid', 'background'].includes(panel)) setPanel(null);
    if (!multi && panel === 'align') setPanel(null);
  }, [multi, panel]);

  const commit = p.commit;
  const bind = <T extends Layer>(l: T): Bind<T> => ({
    layer: l,
    preview: (props) => p.setTransient({ id: l.id, props: props as Record<string, unknown> }),
    commit: (props) => p.update(l.id, props),
  });

  // ------------------------------------------------ actions
  function addText() {
    if (!doc) return;
    const { width: W, height: H } = doc.canvas;
    const lid = newId('texte');
    const fontSize = Math.round(Math.min(W, H) * 0.14);
    commit([{ op: 'add', style: 'youtube_impact', layer: {
      type: 'text', id: lid, text: 'Ton texte', x: Math.round(W * 0.1), y: Math.round(H / 2 - fontSize * 0.8),
      width: Math.round(W * 0.8), height: Math.round(fontSize * 1.6), fontSize, align: 'center',
    } }]);
    setSelectedId(lid);
    setPanel('text');
  }

  function addShape(shape: ShapeLayer['shape'], d?: string, fillRule?: 'evenodd') {
    if (!doc) return;
    const { width: W, height: H } = doc.canvas;
    const s = Math.round(Math.min(W, H) * 0.3);
    const lid = newId('forme');
    commit([{ op: 'add', layer: {
      type: 'shape', id: lid, shape, x: Math.round(W / 2 - s / 2), y: Math.round(H / 2 - (shape === 'line' ? 6 : s / 2)),
      width: shape === 'line' ? s * 2 : s, height: shape === 'line' ? 12 : s, fill: { type: 'solid', color: '#ffd400' },
      ...(d ? { d, fillRule: fillRule ?? 'nonzero' } : {}),
    } }]);
    setSelectedId(lid);
    setPanel('color');
  }

  function startPen() {
    setSelectedIds([]);
    setPanel(null);
    setPenMode(true);
  }

  // One commit for the whole drawing, so one undo takes it back. The layer is an
  // ordinary path shape: Couleur, Contour, Ombre and Calque edit it from here.
  function finishPen(path: PenPath) {
    if (!doc) return;
    const fields = penDraftLayer(path, Math.min(doc.canvas.width, doc.canvas.height));
    setPenMode(false);
    if (!fields) return;
    const lid = newId('plume');
    commit([{ op: 'add', layer: { type: 'shape', id: lid, shape: 'path', ...fields } }]);
    setSelectedId(lid);
    setPanel(path.closed ? 'color' : 'stroke');
  }

  // A path with holes or several pieces is refused whole, never half-opened:
  // it stays on the raw d field of the Forme panel, and the toast says so.
  function startPenEdit(l: ShapeLayer) {
    if (l.locked || l.shape !== 'path' || !l.d) return;
    if (!penEditFromLayer(l.d, l, l.rotation)) {
      toast({ kind: 'info', text: <><b>Ce tracé ne s’ouvre pas à la plume</b> — il a un trou ou plusieurs morceaux. Il reste modifiable dans le champ Tracé SVG ci-dessous, intact.</> }, 7000);
      setPanel('kind');
      return;
    }
    setPanel(null);
    setPenEditId(l.id);
  }

  async function onFile(file: File | undefined) {
    if (!file || !doc) return;
    try {
      const a = await api.upload(file);
      const { width: W, height: H } = doc.canvas;
      if (uploadMode.current === 'background') {
        commit([{ op: 'set_canvas', background: { type: 'image', src: a.src, dim: 0, blur: 0 } }]);
      } else if (uploadMode.current === 'replace' && selected?.type === 'image') {
        p.update(selected.id, { src: a.src, height: Math.round(selected.width * (a.height / a.width)) });
      } else {
        addImage(a);
      }
    } catch (e) { onError((e as Error).message); }
  }

  function addImage(a: { src: string; width: number; height: number }, name?: string) {
    if (!doc) return;
    const { width: W, height: H } = doc.canvas;
    const k = Math.min((W * 0.7) / a.width, (H * 0.7) / a.height, 1);
    const lid = newId('image');
    commit([{ op: 'add', layer: {
      type: 'image', id: lid, src: a.src, width: Math.round(a.width * k), height: Math.round(a.height * k),
      x: Math.round((W - a.width * k) / 2), y: Math.round((H - a.height * k) / 2), ...(name ? { name } : {}),
    } }]);
    setSelectedId(lid);
    setPanel(null);
  }

  function addIcon(iconName: string) {
    if (!doc) return;
    const { width: W, height: H } = doc.canvas;
    const size = Math.round(Math.min(W, H) * 0.16);
    const lid = newId('icone');
    const bg = doc.canvas.background;
    const dark = bg.type === 'solid' && /^#(?:[0-3][0-9a-f]){3}/i.test(bg.color);
    commit([{ op: 'add', layer: {
      type: 'icon', id: lid, iconName, color: dark ? '#ffffff' : '#111111',
      x: Math.round(W / 2 - size / 2), y: Math.round(H / 2 - size / 2), width: size, height: size,
    } }]);
    setSelectedId(lid);
    setPanel('icon-color');
  }

  const pickFile = (mode: typeof uploadMode.current) => { uploadMode.current = mode; fileInput.current?.click(); };

  // ------------------------------------------------ multi-selection actions
  function alignSelected(axis: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') {
    if (selectedLayers.length < 2) return;
    const bs = selectedLayers.map((l) => ({ l, b: layerBounds(l) }));
    const minX = Math.min(...bs.map(({ b }) => b.x));
    const maxX = Math.max(...bs.map(({ b }) => b.x + b.width));
    const minY = Math.min(...bs.map(({ b }) => b.y));
    const maxY = Math.max(...bs.map(({ b }) => b.y + b.height));
    const ops = bs.filter(({ l }) => !l.locked).map(({ l, b }) => {
      let dx = 0;
      let dy = 0;
      if (axis === 'left') dx = minX - b.x;
      if (axis === 'center') dx = (minX + maxX) / 2 - (b.x + b.width / 2);
      if (axis === 'right') dx = maxX - (b.x + b.width);
      if (axis === 'top') dy = minY - b.y;
      if (axis === 'middle') dy = (minY + maxY) / 2 - (b.y + b.height / 2);
      if (axis === 'bottom') dy = maxY - (b.y + b.height);
      return { op: 'update' as const, id: l.id, props: { x: Math.round(l.x + dx), y: Math.round(l.y + dy) } };
    });
    if (ops.length) commit(ops);
  }

  function groupSelected() {
    if (selectedLayers.length < 2 || selectedLayers.some((l) => l.type === 'group')) return;
    const gid = newId('groupe');
    commit([{ op: 'group', ids: selectedIds, groupId: gid }]);
    setSelectedId(gid);
    setPanel(null);
  }
  const deleteSelected = () => { if (selectedIds.length) { commit(selectedIds.map((sid) => ({ op: 'remove' as const, id: sid }))); } };
  const duplicateSelected = () => { if (selectedIds.length) commit(selectedIds.map((sid) => ({ op: 'duplicate' as const, id: sid, dx: 24, dy: 24 }))); };
  const copySelection = () => { if (selectedLayers.length) copyLayers(selectedLayers); };
  type AddLayer = Extract<Operation, { op: 'add' }>['layer'];
  function pasteLayers(layers: Layer[]) {
    if (!doc || !layers.length) return;
    const ops: Operation[] = [];
    const top: string[] = [];
    for (const l of layers.slice(0, 50)) {
      if (l.type === 'group') {
        // "add" cannot make a group: re-add its children at absolute coordinates, then regroup them.
        const childIds: string[] = [];
        for (const c of l.children) {
          const abs = childToCanvas(l, c);
          const n = withFreshIds(c);
          ops.push({ op: 'add', layer: { ...n, x: abs.x + 24, y: abs.y + 24, rotation: abs.rotation } as AddLayer });
          childIds.push(n.id);
        }
        const gid = freshId('groupe');
        ops.push({ op: 'group', ids: childIds, groupId: gid, ...(l.clip !== undefined ? { clip: l.clip } : {}) });
        top.push(gid);
      } else {
        const n = withFreshIds(l);
        ops.push({ op: 'add', layer: { ...n, x: n.x + 24, y: n.y + 24 } as AddLayer });
        top.push(n.id);
      }
    }
    commit(ops);
    setSelectedIds(top);
    setPanel(null);
  }
  const pasteFromClipboard = () => { void readLayers().then((l) => { if (l) pasteLayers(l); }); };
  const cutSelection = () => { if (selectedLayers.length) { copySelection(); deleteSelected(); } };
  const nudge = (dx: number, dy: number) => commit(selectedLayers.filter((l) => !l.locked).map((l) => ({ op: 'update' as const, id: l.id, props: { x: l.x + dx, y: l.y + dy } })));

  // ------------------------------------------------ keyboard + paste (desktop)
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if (penMode) { if (e.key === 'Escape') setPenMode(false); return; }
      if (penEditId) {
        // Undo and redo stay live (one gesture, one step); Supprimer must never
        // delete the whole layer while a point is being edited.
        const m = e.metaKey || e.ctrlKey;
        if (e.key === 'Escape') setPenEditId(null);
        else if (m && e.key.toLowerCase() === 'z') { e.preventDefault(); void (e.shiftKey ? p.redo() : p.undo()); }
        else if (m && e.key.toLowerCase() === 'y') { e.preventDefault(); void p.redo(); }
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); void (e.shiftKey ? p.redo() : p.undo()); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); void p.redo(); return; }
      if (e.key === 'Escape') { select(null); setPanel(null); return; }
      if (mod && e.key === "'") { e.preventDefault(); setGrid({ ...grid, show: !grid.show }); return; }
      if (mod && e.key.toLowerCase() === 'a' && doc) {
        e.preventDefault();
        setSelectedIds(doc.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));
        setPanel((x) => (x === 'layers' || x === 'export' ? x : null));
        return;
      }
      if (mod && e.key.toLowerCase() === 'c' && selectedLayers.length) { e.preventDefault(); copySelection(); return; }
      if (mod && e.key.toLowerCase() === 'x' && selectedLayers.length) { e.preventDefault(); cutSelection(); return; }
      // Ctrl/Cmd+V is handled by the native 'paste' event below (no permission prompt, carries the payload).
      if (multi) {
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
        else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
        else if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); groupSelected(); }
        else if (e.key.startsWith('Arrow')) {
          e.preventDefault();
          const s = e.shiftKey ? 10 : 1;
          nudge(e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0);
        }
        return;
      }
      if (!selected) return;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'g' && selected.type === 'group') { e.preventDefault(); commit([{ op: 'ungroup', id: selected.id }]); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); commit([{ op: 'remove', id: selected.id }]); }
      else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); commit([{ op: 'duplicate', id: selected.id, dx: 24, dy: 24 }]); }
      else if (e.key.startsWith('Arrow') && !selected.locked) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        p.update(selected.id, { x: selected.x + dx, y: selected.y + dy });
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e.target) || penMode || penEditId) return;
      const copied = parseLayers(e.clipboardData?.getData('text/plain'));
      if (copied) { e.preventDefault(); pasteLayers(copied); return; }
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); uploadMode.current = 'add'; void onFile(f); }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste); };
  });

  if (!doc) return <div className="loading">Chargement du projet…</div>;

  // ------------------------------------------------ toolbar
  const open = (pid: string) => () => setPanel((x) => (x === pid ? null : pid));
  const t = (id: string, label: string, icon: ReactNode, action?: () => void, danger?: boolean): Tool => ({ id, label, icon, action, danger });
  let tools: Tool[];
  if (multi) {
    tools = [
      t('align', 'Aligner', Icons.alignC),
      ...(selectedLayers.some((l) => l.type === 'group') ? [] : [t('group-multi', 'Grouper', Icons.group, groupSelected)]),
      t('copy-multi', 'Copier', Icons.copy, copySelection),
      t('dup-multi', 'Dupliquer', Icons.duplicate, duplicateSelected),
      t('deselect', 'Désélectionner', Icons.close, () => setSelectedIds([])),
      t('delete-multi', 'Supprimer', Icons.trash, deleteSelected, true),
    ];
  } else if (!selected) {
    tools = [
      t('add-text', 'Texte', Icons.text, addText), t('add-image', 'Image', Icons.image),
      t('add-icon', 'Icônes', Icons.iconLayer), t('add-shape', 'Forme', Icons.shape), t('pen', 'Plume', Icons.pen, startPen), t('background', 'Fond', Icons.background),
      t('paste', 'Coller', Icons.paste, pasteFromClipboard),
      t('layers', 'Calques', Icons.layers), t('grid', 'Grille', Icons.grid),
      t('zones', grid.safeZones ? 'Zones ✓' : 'Zones', Icons.zones, () => setGrid({ ...grid, safeZones: !grid.safeZones })),
      t('export', 'Exporter', Icons.export),
    ];
  } else if (selected.type === 'group') {
    tools = [
      t('group', 'Groupe', Icons.group), t('ungroup', 'Dégrouper', Icons.ungroup, () => commit([{ op: 'ungroup', id: selected.id }])),
      t('layer', 'Calque', Icons.layer), t('grid', 'Grille', Icons.grid),
    ];
  } else if (selected.type === 'text') {
    tools = [
      t('styles', 'Styles', Icons.style), t('text', 'Modifier', Icons.edit), t('font', 'Police', Icons.font),
      t('color', 'Couleur', Icons.color), t('gradient', 'Dégradé', Icons.gradient), t('outline', 'Contour', Icons.outline), t('shadow', 'Ombre', Icons.shadow),
      t('glow', 'Lueur', Icons.glow), t('extrude', '3D', Icons.cube), t('bevel', 'Biseau', Icons.sliders), t('stitch', 'Contour int.', Icons.outline), t('curve', 'Courbe', Icons.curve),
      t('band', 'Bandeau', Icons.band), t('spacing', 'Espacement', Icons.spacing), t('layer', 'Calque', Icons.layer),
    ];
  } else if (selected.type === 'icon') {
    tools = [
      t('icon-color', 'Couleur', Icons.color), t('add-icon', 'Changer', Icons.iconLayer), t('shadow', 'Ombre', Icons.shadow),
      t('layer', 'Calque', Icons.layer),
    ];
  } else if (selected.type === 'shape') {
    tools = [
      ...(selected.shape === 'path' && selected.d && !selected.locked
        ? [t('pen-edit', 'Modifier le tracé', Icons.pen, () => startPenEdit(selected))] : []),
      t('kind', 'Forme', Icons.shape), t('color', 'Couleur', Icons.color), t('stroke', 'Contour', Icons.outline),
      t('radius', 'Coins', Icons.corner), t('shadow', 'Ombre', Icons.shadow), t('layer', 'Calque', Icons.layer),
    ];
  } else {
    tools = [
      t('cutout', 'Détourer', Icons.cutout), t('fade', 'Fondu', Icons.fade),
      t('look', 'Look', Icons.sliders), t('adjust', 'Ajuster', Icons.sliders), t('crop', 'Recadrer', Icons.crop), t('mask', 'Masque', Icons.mask),
      t('radius', 'Coins', Icons.corner), t('stroke', 'Contour', Icons.outline),
      t('shadow', 'Ombre', Icons.shadow), t('flip', 'Retourner', Icons.flip, () => p.update(selected.id, { flipX: !(selected as ImageLayer).flipX })),
      t('replace', 'Remplacer', Icons.image, () => pickFile('replace')), t('layer', 'Calque', Icons.layer),
    ];
  }
  if (selected) tools.push(t('delete', 'Supprimer', Icons.trash, () => commit([{ op: 'remove', id: selected.id }]), true));

  // ------------------------------------------------ sheet content
  function panelBody(): ReactNode {
    if (!doc) return null;
    if (panel === 'layers') return <LayersPanel doc={doc} projectId={id} selectedId={selectedId} onSelect={(x) => { setSelectedId(x); setPanel('layer'); }} onUpdate={(lid, pr) => p.update(lid, pr)} onOps={commit} />;
    if (panel === 'export') return <ExportPanel doc={doc} meta={meta} onSelect={(x) => { setSelectedId(x); setPanel(null); }} />;
    if (panel === 'background') return (
      <BackgroundPanel doc={doc} swatches={swatches} onUpload={() => pickFile('background')}
        onCommit={(bg: Background) => commit([{ op: 'set_canvas', background: bg }])}
        onPreview={() => undefined} />
    );
    if (panel === 'add-image') return (
      <StockPanel onUpload={() => { setPanel(null); pickFile('add'); }} onError={onError}
        onPick={async (ph) => addImage(await api.importUrl(ph.url), `Photo ${ph.photographer} (${ph.source})`)} />
    );
    if (panel === 'add-icon') return (
      <IconsPanel onPick={(name) => {
        if (selected?.type === 'icon') { p.update(selected.id, { iconName: name }); setPanel('icon-color'); }
        else addIcon(name);
      }} />
    );
    if (panel === 'add-shape') return (
      <>
      <button className="btn pen-start" onClick={startPen}>{Icons.pen}<span><b>Tracer à la plume</b><small>Ta propre forme, point par point, coins et courbes</small></span></button>
      <div className="row">
        {(['rect', 'ellipse', 'triangle', 'star', 'line'] as const).map((s) => (
          <button key={s} className="btn" style={{ fontSize: 22, width: 64, height: 64 }} onClick={() => addShape(s)} aria-label={s}>
            {{ rect: '▭', ellipse: '◯', triangle: '△', star: '☆', line: '—' }[s]}
          </button>
        ))}
        {PATH_PRESETS.map((pp) => (
          <button key={pp.id} className="btn path-btn" style={{ width: 64, height: 64 }} onClick={() => addShape('path', pp.d, pp.fillRule)} aria-label={pp.label} title={pp.label}>
            <svg viewBox="0 0 100 100"><path d={pp.d} fillRule={pp.fillRule} /></svg>
          </button>
        ))}
      </div>
      </>
    );
    if (panel === 'grid') return <GridPanel grid={grid} onChange={setGrid} />;
    if (panel === 'align' && multi) return (
      <>
        <p className="hint">{selectedLayers.length} calques sélectionnés — alignés les uns par rapport aux autres.</p>
        <div className="field-label"><span>Horizontalement</span></div>
        <div className="row">
          <button className="btn" onClick={() => alignSelected('left')}>Gauche</button>
          <button className="btn" onClick={() => alignSelected('center')}>Centre</button>
          <button className="btn" onClick={() => alignSelected('right')}>Droite</button>
        </div>
        <div className="field-label" style={{ marginTop: 14 }}><span>Verticalement</span></div>
        <div className="row">
          <button className="btn" onClick={() => alignSelected('top')}>Haut</button>
          <button className="btn" onClick={() => alignSelected('middle')}>Milieu</button>
          <button className="btn" onClick={() => alignSelected('bottom')}>Bas</button>
        </div>
      </>
    );
    if (!selected) return null;
    if (selected.type === 'group' && panel === 'group') return <GroupPanel group={selected} onOps={commit} />;
    if (panel === 'layer') return <LayerPanel layer={selected} onOps={commit} onUpdate={(pr) => p.update(selected.id, pr)} onPreview={(pr) => p.setTransient({ id: selected.id, props: pr as Record<string, unknown> })} onCopy={copySelection} />;
    if (selected.type === 'text') {
      const b = bind(selected as TextLayer);
      const u = Math.max(20, Math.round(selected.fontSize * 0.3));
      switch (panel) {
        case 'styles': return <StylesPanel b={b} meta={meta} onOps={commit} />;
        case 'text': return <TextPanel b={b} />;
        case 'font': return <FontPanel b={b} meta={meta} />;
        case 'color': return <PaintEditor paint={b.layer.fill} swatches={swatches} onPreview={(f) => f && b.preview({ fill: f })} onCommit={(f) => f && b.commit({ fill: f, gradientFill: null })} />;
        case 'gradient': return <GradientTextPanel b={b} swatches={swatches} />;
        case 'outline': return <OutlinePanel b={b} swatches={swatches} />;
        case 'shadow': return <ShadowEditor value={b.layer.shadow} unit={u} swatches={swatches}
          defaults={{ color: 'rgba(0,0,0,0.55)', blur: Math.round(selected.fontSize * 0.08), x: 0, y: Math.round(selected.fontSize * 0.05) }}
          onPreview={(s) => b.preview({ shadow: s })} onCommit={(s) => b.commit({ shadow: s })} />;
        case 'glow': return <GlowPanel b={b} swatches={swatches} />;
        case 'extrude': return <ExtrudePanel b={b} swatches={swatches} />;
        case 'bevel': return <BevelPanel b={b} swatches={swatches} />;
        case 'stitch': return <InnerStrokePanel b={b} swatches={swatches} />;
        case 'curve': return (
          <>
            <input type="range" min={-100} max={100} value={b.layer.curve} aria-label="Courbure"
              onChange={(e) => b.preview({ curve: Number(e.target.value) })}
              onPointerUp={(e) => b.commit({ curve: Number((e.target as HTMLInputElement).value) })}
              onKeyUp={(e) => b.commit({ curve: Number((e.target as HTMLInputElement).value) })} />
            <div className="row" style={{ justifyContent: 'space-between', color: 'var(--text-3)', fontSize: 12 }}>
              <span>Vers le bas</span><button className="btn ghost" onClick={() => b.commit({ curve: 0 })}>Droit</button><span>En arche</span>
            </div>
          </>
        );
        case 'band': return <BandPanel b={b} swatches={swatches} />;
        case 'spacing': return <SpacingPanel b={b} />;
      }
    }
    if (selected.type === 'shape') {
      const b = bind(selected as ShapeLayer);
      switch (panel) {
        case 'kind': return <ShapeKindPanel b={b} onPenEdit={() => startPenEdit(b.layer)} />;
        case 'color': return <PaintEditor paint={b.layer.fill} allowNone swatches={swatches} onPreview={(f) => b.preview({ fill: f })} onCommit={(f) => b.commit({ fill: f })} />;
        case 'stroke': return <StrokePanel b={b} swatches={swatches} />;
        case 'radius': return <RadiusPanel b={b} />;
        case 'shadow': return <ShadowEditor value={b.layer.shadow} unit={60} swatches={swatches} defaults={{ color: 'rgba(0,0,0,0.45)', blur: 24, x: 0, y: 10 }}
          onPreview={(s) => b.preview({ shadow: s })} onCommit={(s) => b.commit({ shadow: s })} />;
      }
    }
    if (selected.type === 'icon') {
      const b = bind(selected as IconLayer);
      switch (panel) {
        case 'icon-color': return <IconColorPanel b={b} swatches={swatches} />;
        case 'shadow': return <ShadowEditor value={b.layer.shadow} unit={40} swatches={swatches} defaults={{ color: 'rgba(0,0,0,0.45)', blur: 16, x: 0, y: 6 }}
          onPreview={(s) => b.preview({ shadow: s })} onCommit={(s) => b.commit({ shadow: s })} />;
      }
    }
    if (selected.type === 'image') {
      const b = bind(selected as ImageLayer);
      switch (panel) {
        case 'adjust': return <AdjustPanel b={b} />;
        case 'cutout': return <CutoutPanel b={b} onError={onError} />;
        case 'fade': return <FadePanel b={b} />;
        case 'look': return <LookPanel b={b} />;
        case 'crop': return <CropPanel b={b} />;
        case 'mask': return <MaskPanel b={b} />;
        case 'radius': return <RadiusPanel b={b} />;
        case 'stroke': return <StrokePanel b={b} swatches={swatches} />;
        case 'shadow': return <ShadowEditor value={b.layer.shadow} unit={60} swatches={swatches} defaults={{ color: 'rgba(0,0,0,0.5)', blur: 30, x: 0, y: 12 }}
          onPreview={(s) => b.preview({ shadow: s })} onCommit={(s) => b.commit({ shadow: s })} />;
      }
    }
    return null;
  }

  const body = panel ? panelBody() : null;
  const sheet = body ? <Sheet key={panel} title={TITLES[panel!] ?? ''} onClose={() => setPanel(null)}>{body}</Sheet> : null;
  const issuesHint = desktop && !sheet && !penMode && !penEditId ? <p className="side-empty">Sélectionne un élément pour voir ses réglages.<br /><br />Double-clic sur un texte pour le modifier. Glisse une image depuis ton ordinateur ou colle-la (Ctrl+V).</p> : null;

  return (
    <div className="editor">
      <header className="topbar">
        <button className="btn ghost icon" onClick={onBack} aria-label="Retour aux projets">{Icons.back}</button>
        <div className="title">
          <b>{doc.name}</b>
          <span><i className={`status-dot ${p.online ? '' : 'off'}`} />{p.online ? `${doc.canvas.width}×${doc.canvas.height}` : 'Hors ligne — reconnexion…'}</span>
        </div>
        <button className="btn ghost icon" onClick={() => void p.undo()} disabled={!p.canUndo || penMode} aria-label="Annuler">{Icons.undo}</button>
        <button className="btn ghost icon" onClick={() => void p.redo()} disabled={!p.canRedo || penMode} aria-label="Rétablir">{Icons.redo}</button>
        <button className="btn primary" disabled={penMode || !!penEditId} onClick={() => { select(null); setPanel('export'); }}>{Icons.export}<span>Exporter</span></button>
      </header>

      <Stage doc={doc} selectedId={selectedId} selectedIds={selectedIds} onSelect={select} onToggle={toggleSelect}
        onSelectMany={(ids) => { setSelectedIds(ids); if (ids.length !== 1) setPanel((x) => (x === 'layers' || x === 'export' ? x : null)); }}
        onTransient={p.setTransient} onCommit={commit}
        onEditText={(lid) => { setSelectedId(lid); setPanel('text'); }} aiFlash={aiFlash} grid={grid}
        pen={penMode} onPenFinish={finishPen} onPenCancel={() => setPenMode(false)}
        penEditId={penEditId} onPenEditDone={() => setPenEditId(null)} onError={onError} />

      {desktop && <aside className="side">{sheet ?? issuesHint}</aside>}

      {!penMode && !penEditId && <div className="dock">
        {!desktop && sheet}
        <nav className="toolbar" aria-label="Outils">
          {tools.map((tool) => (
            <button key={tool.id} className={`tool ${panel === tool.id ? 'on' : ''} ${tool.danger ? 'danger' : ''}`}
              onClick={tool.action ?? open(tool.id)}>
              {tool.icon}<span>{tool.label}</span>
            </button>
          ))}
        </nav>
      </div>}

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
        onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />

      <div className="toasts" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={`toast ${x.kind}`}>
            <span className="msg">{x.text}</span>
            {x.action && <button className="btn" onClick={() => { x.action!.run(); setToasts((all) => all.filter((y) => y.id !== x.id)); }}>{x.action.label}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
