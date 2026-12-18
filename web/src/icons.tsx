import type { ReactNode } from 'react';

const I = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const Icons = {
  back: <I><path d="M15 18l-6-6 6-6" /></I>,
  undo: <I><path d="M9 14L4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></I>,
  redo: <I><path d="M15 14l5-5-5-5" /><path d="M20 9H9a5 5 0 0 0 0 10h3" /></I>,
  text: <I><path d="M5 6V4h14v2" /><path d="M12 4v16" /><path d="M9 20h6" /></I>,
  image: <I><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></I>,
  shape: <I><rect x="3" y="10" width="11" height="11" rx="1.5" /><circle cx="16" cy="8" r="5" /></I>,
  background: <I><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M3 15l5-5 4 4 3-3 6 6" /></I>,
  layers: <I><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></I>,
  export: <I><path d="M12 3v12" /><path d="M7 8l5-5 5 5" /><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></I>,
  style: <I><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></I>,
  font: <I><path d="M4 20L10 4h1l6 16" /><path d="M6.5 14h8" /><path d="M17 20h4" /></I>,
  color: <I><path d="M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z" /></I>,
  outline: <I><path d="M6 19L11 5h2l5 14" strokeWidth="3.4" stroke="currentColor" opacity=".35" /><path d="M6 19L11 5h2l5 14" /><path d="M8.5 13h7" /></I>,
  shadow: <I><rect x="3" y="3" width="13" height="13" rx="2" /><path d="M20 8v11a1 1 0 0 1-1 1H8" /></I>,
  glow: <I><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></I>,
  cube: <I><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></I>,
  pen: <I><path d="M5 19C5 10 10 5 19 5" /><rect x="3" y="17" width="4" height="4" rx="1" /><rect x="17" y="3" width="4" height="4" rx="1" /><path d="M5 19l6-2M19 5l-2 6" opacity=".55" /><circle cx="11" cy="17" r="1.6" /><circle cx="17" cy="11" r="1.6" /></I>,
  curve: <I><path d="M3 17c4-10 14-10 18 0" /></I>,
  band: <I><rect x="2" y="8" width="20" height="8" rx="2" /><path d="M7 12h10" /></I>,
  spacing: <I><path d="M4 7h16M4 12h16M4 17h16" /></I>,
  sliders: <I><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></I>,
  corner: <I><path d="M4 20V10a6 6 0 0 1 6-6h10" /></I>,
  flip: <I><path d="M12 3v18" strokeDasharray="2 3" /><path d="M8 7L3 12l5 5V7zM16 7l5 5-5 5V7z" /></I>,
  layer: <I><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 4v16" /></I>,
  trash: <I><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></I>,
  copy: <I><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></I>,
  duplicate: <I><rect x="9" y="9" width="12" height="12" rx="2" /><rect x="3" y="3" width="12" height="12" rx="2" /></I>,
  paste: <I><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" /><path d="M9 12h6M9 16h6" /></I>,
  lock: <I><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></I>,
  unlock: <I><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></I>,
  eye: <I><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></I>,
  eyeOff: <I><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></I>,
  up: <I><path d="M12 19V5M6 11l6-6 6 6" /></I>,
  down: <I><path d="M12 5v14M6 13l6 6 6-6" /></I>,
  close: <I><path d="M6 6l12 12M18 6L6 18" /></I>,
  plus: <I><path d="M12 5v14M5 12h14" /></I>,
  check: <I><path d="M5 12l5 5 9-10" /></I>,
  alignL: <I><path d="M4 6h16M4 10h10M4 14h16M4 18h10" /></I>,
  alignC: <I><path d="M4 6h16M7 10h10M4 14h16M7 18h10" /></I>,
  alignR: <I><path d="M4 6h16M10 10h10M4 14h16M10 18h10" /></I>,
  edit: <I><path d="M4 20h16" /><path d="M14.5 5.5l3 3L9 17H6v-3l8.5-8.5z" /></I>,
  issues: <I><path d="M12 3l9 16H3L12 3z" /><path d="M12 10v4M12 17v.5" /></I>,
  ai: <I><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4L12 3z" /><path d="M18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" /></I>,
  group: <I><rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 2.5" /><rect x="7" y="7" width="6" height="6" rx="1" /><circle cx="15.5" cy="15.5" r="2.5" /></I>,
  ungroup: <I><rect x="3" y="3" width="8" height="8" rx="1.5" /><circle cx="17" cy="17" r="4" /><path d="M14 4h6v6" strokeDasharray="2 2" /></I>,
  mask: <I><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" opacity=".35" /></I>,
  crop: <I><path d="M6 2v14a2 2 0 0 0 2 2h14" /><path d="M2 6h14a2 2 0 0 1 2 2v14" /></I>,
  gradient: <I><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M7 17L17 7M3 13L13 3M11 21l10-10" opacity=".6" /></I>,
  grid: <I><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18M15 3v18M3 9h18M3 15h18" /></I>,
  cutout: <I><path d="M6 21v-1a6 6 0 0 1 12 0v1" /><circle cx="12" cy="8" r="4" /><path d="M3 3h3M18 3h3M3 3v3M21 3v3" strokeDasharray="2 2" /></I>,
  fade: <I><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 13h16M6 16.5h12M8 19.5h8" opacity=".55" /></I>,
  zones: <I><rect x="3" y="3" width="18" height="18" rx="2" /><rect x="7" y="7" width="10" height="10" rx="1" strokeDasharray="2 2" /><path d="M15 21l6-6M18 21l3-3" /></I>,
  iconLayer: <I><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7L12 3z" /></I>,
  search: <I><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></I>,
  select: <I><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /><path d="M5 7l1.5 1.5L9 5.5M15 17l1.5 1.5 2.5-3" /></I>,
};

export const LayerIcon = ({ type }: { type: 'text' | 'shape' | 'image' | 'group' | 'icon' }) =>
  type === 'text' ? Icons.text : type === 'image' ? Icons.image : type === 'group' ? Icons.group : type === 'icon' ? Icons.iconLayer : Icons.shape;
