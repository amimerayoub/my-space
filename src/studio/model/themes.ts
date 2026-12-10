import { uid, type Doc, type Fill, type Layer, type Page, type ShapeLayer, type TextLayer } from './types';

/* ---------------------------------------------------------------------------
   One-click document decoration. A theme rewrites the current page:
   background fill, a fixed set of decorative shapes (ids prefixed 'thm-' so
   applying again or clearing is idempotent), and text recoloring
   (headings >= 28px take the accent, body takes the ink). It never deletes
   user content and never touches positions of existing layers.
 ------------------------------------------------------------------------- */

export interface Theme {
  id: string;
  name: string;
  bg: Fill;
  accent: string; // headings + decorations
  ink: string; // body text
  sub: string; // secondary text (captions under 16px)
  deco: (w: number, h: number) => ShapeLayer[];
}

const bar = (partial: Partial<ShapeLayer> & { x: number; y: number; w: number; h: number }, c: string): ShapeLayer => ({
  id: uid('thm'),
  type: 'shape',
  name: 'Theme deco',
  rotation: 0,
  opacity: 1,
  blend: 'normal',
  locked: false,
  hidden: false,
  fx: [],
  path: 'rect',
  fill: { k: 'solid', c },
  stroke: null,
  radius: 0,
  sides: 6,
  ...partial,
});

export const THEMES: Theme[] = [
  {
    id: 'midnight',
    name: 'Midnight',
    bg: { k: 'solid', c: '#0b0e14' },
    accent: '#00e5ff',
    ink: '#e8eaf0',
    sub: '#9aa1af',
    deco: (w, h) => [
      bar({ x: 0, y: 0, w, h: Math.round(h * 0.012) }, '#00e5ff'),
      bar({ x: 0, y: Math.round(h * 0.985), w, h: Math.round(h * 0.015) }, '#1b2230'),
      bar({ x: Math.round(w * 0.06), y: Math.round(h * 0.06), w: Math.round(w * 0.14), h: 4 }, '#00e5ff'),
    ],
  },
  {
    id: 'paper',
    name: 'Paper',
    bg: { k: 'solid', c: '#faf7f2' },
    accent: '#1c1a17',
    ink: '#423e38',
    sub: '#8a847b',
    deco: (w, h) => [
      bar({ x: Math.round(w * 0.08), y: Math.round(h * 0.06), w: 3, h: Math.round(h * 0.88) }, '#1c1a17'),
      bar({ x: Math.round(w * 0.08) + 9, y: Math.round(h * 0.06), w: 1, h: Math.round(h * 0.88) }, '#c9c2b6'),
    ],
  },
  {
    id: 'sunset',
    name: 'Sunset',
    bg: { k: 'linear', a: 160, s: ['#2b1055', '#7597de'] },
    accent: '#ffd166',
    ink: '#f4f1ff',
    sub: '#cbb8e8',
    deco: (w, h) => [
      bar({ x: 0, y: Math.round(h * 0.72), w, h: Math.round(h * 0.28), radius: 0 }, 'rgba(255,122,89,0.16)'),
      bar({ x: Math.round(w * 0.62), y: Math.round(h * 0.08), w: Math.round(w * 0.3), h: Math.round(w * 0.3), radius: Math.round(w * 0.15) }, 'rgba(255,209,102,0.22)'),
    ],
  },
  {
    id: 'mint',
    name: 'Mint',
    bg: { k: 'solid', c: '#f2fbf7' },
    accent: '#0f9d6b',
    ink: '#20372e',
    sub: '#6f8f83',
    deco: (w, h) => [
      bar({ x: 0, y: 0, w: Math.round(w * 0.35), h: 10 }, '#0f9d6b'),
      bar({ x: Math.round(w * 0.65), y: Math.round(h - 10), w: Math.round(w * 0.35), h: 10 }, '#9adfc4'),
      bar({ x: Math.round(w * 0.08), y: Math.round(h * 0.12), w: 44, h: 44, radius: 22 }, '#d9f4e8'),
    ],
  },
  {
    id: 'royal',
    name: 'Royal',
    bg: { k: 'solid', c: '#141031' },
    accent: '#e0b64f',
    ink: '#efeaf8',
    sub: '#9d92c4',
    deco: (w, h) => [
      bar({ x: Math.round(w * 0.05), y: Math.round(h * 0.05), w: Math.round(w * 0.9), h: Math.round(h * 0.9) }, 'transparent'),
      bar({ x: Math.round(w * 0.05), y: Math.round(h * 0.05), w: Math.round(w * 0.9), h: 3 }, '#e0b64f'),
      bar({ x: Math.round(w * 0.05), y: Math.round(h * 0.95) - 3, w: Math.round(w * 0.9), h: 3 }, '#e0b64f'),
      bar({ x: Math.round(w * 0.05), y: Math.round(h * 0.05), w: 3, h: Math.round(h * 0.9) }, '#e0b64f'),
      bar({ x: Math.round(w * 0.95) - 3, y: Math.round(h * 0.05), w: 3, h: Math.round(h * 0.9) }, '#e0b64f'),
    ],
  },
];

export const themeById = (id: string): Theme | undefined => THEMES.find((t) => t.id === id);

/** True when a layer id belongs to theme decoration (uid prefixes 'thm'). */
export const isThemeDeco = (l: Layer): boolean => l.id.startsWith('thm');

export function applyTheme(doc: Doc, pageId: string, themeId: string): Doc {
  const th = themeById(themeId);
  if (!th) return doc;
  return {
    ...doc,
    pages: doc.pages.map((pg) => (pg.id === pageId ? themePage(pg, doc, th) : pg)),
  };
}

export function themePage(pg: Page, doc: Doc, th: Theme): Page {
  const kept = pg.layers.filter((l) => !isThemeDeco(l));
  const recolored = kept.map((l) => {
    if (l.type !== 'text') return l;
    const t = l as TextLayer;
    return { ...t, runs: t.runs.map((r) => ({ ...r, color: r.size >= 28 ? th.accent : r.size < 16 ? th.sub : th.ink })) };
  });
  const deco = th.deco(doc.size.w, doc.size.h);
  return { ...pg, bg: th.bg, layers: [...deco, ...recolored] };
}
