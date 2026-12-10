import { createDoc, defaultShape, defaultText, addLayer } from './doc';
import type { Doc, Layer } from './types';

/* ---------------------------------------------------------------------------
   Built-in starter templates. Pure doc factories: createDoc with real print
   geometry (96 px/in) + a few placeholder layers users rewrite. No network,
   no images — shapes and text only, so a template doc is always renderable
   with zero assets. Units follow the same 96 dpi rule as everything else.
 ------------------------------------------------------------------------- */

export interface Template {
  id: string;
  name: string; // display name (i18n key suffix after 'studio.tpl.')
  kind: string; // doc.meta.kind
  w: number;
  h: number;
  unit: Doc['size']['unit'];
  dpi?: number;
  seed: (w: number, h: number) => Layer[];
}

const txt = defaultText;
const shp = defaultShape;

export const TEMPLATES: Template[] = [
  {
    id: 'poster',
    name: 'Poster',
    kind: 'poster',
    w: 1240,
    h: 1748, // A3 portrait @96dpi
    unit: 'px',
    seed: (w, h) => [
      shp('rect', { x: 0, y: 0, w, h: Math.round(h * 0.42), fill: { k: 'linear', a: 135, s: ['#0ea5e9', '#111111'] } }),
      txt({ x: Math.round(w * 0.08), y: Math.round(h * 0.1), w: Math.round(w * 0.84), h: 150, runs: [{ text: 'BIG HEADLINE', font: 'inter', size: 92, weight: 800, italic: false, underline: false, strike: false, color: '#ffffff' }], align: 'left', autoFit: true }),
      txt({ x: Math.round(w * 0.08), y: Math.round(h * 0.5), w: Math.round(w * 0.84), h: 90, runs: [{ text: 'Supporting line — double-click to edit everything', font: 'inter', size: 30, weight: 400, italic: false, underline: false, strike: false, color: '#111111' }] }),
      txt({ x: Math.round(w * 0.08), y: Math.round(h * 0.88), w: Math.round(w * 0.84), h: 60, runs: [{ text: 'date · place · contact', font: 'inter', size: 24, weight: 600, italic: false, underline: false, strike: false, color: '#555555' }] }),
    ],
  },
  {
    id: 'flyer',
    name: 'Flyer',
    kind: 'flyer',
    w: 559,
    h: 794, // A5 portrait @96dpi
    unit: 'px',
    seed: (w, h) => [
      shp('rect', { x: 0, y: 0, w, h: Math.round(h * 0.06), fill: { k: 'solid', c: '#f59e0b' } }),
      shp('rect', { x: 0, y: Math.round(h * 0.94), w, h: Math.round(h * 0.06), fill: { k: 'solid', c: '#f59e0b' } }),
      txt({ x: 56, y: 120, w: w - 112, h: 110, runs: [{ text: 'EVENT TITLE', font: 'inter', size: 64, weight: 800, italic: false, underline: false, strike: false, color: '#111111' }], autoFit: true }),
      txt({ x: 56, y: 300, w: w - 112, h: 420, runs: [{ text: 'What, when, where.\n\nAdd the details here — this box grows and shrinks with your words.', font: 'inter', size: 26, weight: 400, italic: false, underline: false, strike: false, color: '#333333' }], lh: 1.5 }),
      txt({ x: 56, y: h - 150, w: w - 112, h: 60, runs: [{ text: 'RSVP · link / phone', font: 'inter', size: 24, weight: 700, italic: false, underline: false, strike: false, color: '#b45309' }] }),
    ],
  },
  {
    id: 'resume',
    name: 'Resume',
    kind: 'resume',
    w: 794,
    h: 1123, // A4 portrait @96dpi, displayed in mm
    unit: 'mm',
    seed: (w, h) => {
      const dark = shp('rect', { x: 0, y: 0, w: Math.round(w * 0.3), h, fill: { k: 'solid', c: '#16161d' } });
      const name = txt({ x: Math.round(w * 0.34), y: 70, w: Math.round(w * 0.6), h: 70, runs: [{ text: 'YOUR NAME', font: 'inter', size: 40, weight: 800, italic: false, underline: false, strike: false, color: '#111111' }] });
      const role = txt({ x: Math.round(w * 0.34), y: 140, w: Math.round(w * 0.6), h: 40, runs: [{ text: 'Role · title · city', font: 'inter', size: 20, weight: 400, italic: true, underline: false, strike: false, color: '#666666' }] });
      const sec = (y: number, title: string, body: string): Layer[] => [
        txt({ x: Math.round(w * 0.34), y, w: Math.round(w * 0.6), h: 30, runs: [{ text: title.toUpperCase(), font: 'inter', size: 16, weight: 700, italic: false, underline: false, strike: false, color: '#0ea5e9' }] }),
        txt({ x: Math.round(w * 0.34), y: y + 40, w: Math.round(w * 0.6), h: 200, runs: [{ text: body, font: 'inter', size: 15, weight: 400, italic: false, underline: false, strike: false, color: '#333333' }], lh: 1.5 }),
      ];
      const side = (y: number, label: string): Layer => txt({ x: 40, y, w: Math.round(w * 0.3) - 80, h: 30, runs: [{ text: label, font: 'inter', size: 14, weight: 700, italic: false, underline: false, strike: false, color: '#9be8ff' }] });
      return [dark, name, role, ...sec(230, 'Experience', 'Company — role\nAchievement with a number. Company — role\nAchievement with a number.'), ...sec(560, 'Education', 'Degree, school, year.'), ...sec(760, 'Skills', 'Tool · tool · tool · tool'), side(300, 'Contact'), side(600, 'Languages')];
    },
  },
  {
    id: 'igpost',
    name: 'Social post 1:1',
    kind: 'social',
    w: 1080,
    h: 1080,
    unit: 'px',
    seed: (w, h) => [
      shp('rect', { x: 0, y: 0, w, h, fill: { k: 'radial', s: ['#123a5e', '#0b0b10'] } }),
      shp('ellipse', { x: Math.round(w * 0.34), y: Math.round(h * 0.12), w: Math.round(w * 0.32), h: Math.round(w * 0.32), fill: { k: 'none' }, stroke: { c: '#00e5ff', w: 4 } }),
      txt({ x: Math.round(w * 0.1), y: Math.round(h * 0.45), w: Math.round(w * 0.8), h: 220, runs: [{ text: 'QUOTE OR\nANNOUNCEMENT', font: 'inter', size: 64, weight: 800, italic: false, underline: false, strike: false, color: '#ffffff' }], align: 'center', autoFit: true }),
      txt({ x: Math.round(w * 0.1), y: Math.round(h * 0.86), w: Math.round(w * 0.8), h: 50, runs: [{ text: '@yourhandle', font: 'inter', size: 26, weight: 600, italic: false, underline: false, strike: false, color: '#00e5ff' }], align: 'center' }),
    ],
  },
  {
    id: 'card',
    name: 'Business card',
    kind: 'card',
    w: 336,
    h: 204, // 85x52 mm
    unit: 'mm',
    seed: (w, h) => [
      shp('rect', { x: 0, y: 0, w: 6, h, fill: { k: 'solid', c: '#00e5ff' } }),
      txt({ x: 26, y: 40, w: w - 52, h: 44, runs: [{ text: 'Name Surname', font: 'inter', size: 22, weight: 700, italic: false, underline: false, strike: false, color: '#111111' }] }),
      txt({ x: 26, y: 88, w: w - 52, h: 30, runs: [{ text: 'Role', font: 'inter', size: 13, weight: 400, italic: false, underline: false, strike: false, color: '#777777' }] }),
      txt({ x: 26, y: h - 60, w: w - 52, h: 40, runs: [{ text: 'mail@example.com\n+00 000 000 000', font: 'inter', size: 11, weight: 400, italic: false, underline: false, strike: false, color: '#333333' }], lh: 1.4 }),
    ],
  },
  {
    id: 'slides',
    name: 'Slide 16:9',
    kind: 'slide',
    w: 1280,
    h: 720,
    unit: 'px',
    seed: (w, h) => [
      shp('rect', { x: 0, y: 0, w, h, fill: { k: 'solid', c: '#0b0b10' } }),
      shp('rect', { x: 80, y: Math.round(h * 0.62), w: 120, h: 6, fill: { k: 'solid', c: '#00e5ff' } }),
      txt({ x: 80, y: Math.round(h * 0.28), w: w - 160, h: 160, runs: [{ text: 'Presentation title', font: 'inter', size: 72, weight: 800, italic: false, underline: false, strike: false, color: '#ffffff' }], autoFit: true }),
      txt({ x: 80, y: Math.round(h * 0.7), w: w - 160, h: 70, runs: [{ text: 'Subtitle or presenter — add pages from the strip below', font: 'inter', size: 28, weight: 400, italic: false, underline: false, strike: false, color: '#9aa0ab' }] }),
    ],
  },
];

/** Build a fresh doc from a template id; falls back to blank. */
export function docFromTemplate(id: string, name: string): Doc {
  const tpl = TEMPLATES.find((x) => x.id === id);
  if (!tpl) return createDoc(name, {}, 'custom');
  const doc = createDoc(name, { w: tpl.w, h: tpl.h, unit: tpl.unit, dpi: tpl.dpi }, tpl.kind);
  let d = doc;
  for (const l of tpl.seed(doc.size.w, doc.size.h)) d = addLayer(d, d.pages[0]!.id, l);
  return { ...d, pages: d.pages.map((p) => ({ ...p, template: tpl.id })) };
}
