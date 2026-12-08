import { emptyDoc, newLayerId, type TextLayer, type TypeDoc } from './typestate';

/* Twelve ready-made text layouts. Each returns a fresh doc (new ids) so the
   user can drop a template in and just edit the words. */

const L = (l: Partial<TextLayer>): TextLayer => ({
  id: newLayerId(),
  text: '',
  font: '"Segoe UI"',
  weight: 700,
  italic: false,
  size: 64,
  color: '#ffffff',
  x: 0.5,
  y: 0.5,
  rot: 0,
  opacity: 100,
  align: 'center',
  tracking: 0,
  lineHeight: 1.15,
  caps: false,
  rtl: false,
  locked: false,
  hidden: false,
  fx: 'none',
  gOn: false,
  g2: '#58a6ff',
  stroke: { w: 0, color: '#000' },
  shadow: { on: false, blur: 8, dy: 3, color: '#000' },
  box: { on: false, color: '#000', pad: 14, radius: 8 },
  ...l,
});

export interface Template {
  id: string;
  name: string;
  make: () => TypeDoc;
}

export const TEMPLATES: Template[] = [
  {
    id: 'quote',
    name: 'Bold quote',
    make: () => ({
      ...emptyDoc(1080, 1080),
      bg: { kind: 'gradient', color: '#0b1020', color2: '#16233f', angle: 135 },
      layers: [
        L({ text: '“Design is\nintelligence\nmade visible.”', size: 92, weight: 700, font: 'Georgia', y: 0.46, lineHeight: 1.18, color: '#eef4ff' }),
        L({ text: 'M. R. DE PURIASCAR', size: 26, tracking: 6, caps: true, y: 0.76, color: '#59a8ff' }),
      ],
    }),
  },
  {
    id: 'poster',
    name: 'Movie poster',
    make: () => ({
      ...emptyDoc(1080, 1350),
      bg: { kind: 'image', color: '#000', fit: 'cover' },
      layers: [
        L({ text: 'MIDNIGHT\nRUN', size: 150, weight: 900, font: 'Impact, "Arial Black"', y: 0.16, lineHeight: 0.98, caps: true, tracking: 2 }),
        L({ text: 'one city, one night, no brakes', size: 30, italic: true, font: 'Georgia', y: 0.88, color: '#ffd97a' }),
      ],
    }),
  },
  {
    id: 'sale',
    name: 'Sale banner',
    make: () => ({
      ...emptyDoc(1600, 600),
      bg: { kind: 'gradient', color: '#ff5f6d', color2: '#7c2ae8', angle: 60 },
      layers: [
        L({ text: 'MEGA SALE', size: 130, weight: 900, font: '"Arial Black", Impact', x: 0.32, align: 'center', y: 0.5, caps: true, stroke: { w: 0, color: '#000' }, shadow: { on: true, blur: 14, dy: 6, color: '#3b0764' } }),
        L({ text: 'UP TO 50% OFF', size: 44, x: 0.7, y: 0.44, tracking: 4, font: '"Segoe UI"', color: '#fff3c4' }),
        L({ text: 'this weekend only', size: 28, x: 0.7, y: 0.6, italic: true, color: '#ffe9e9' }),
      ],
    }),
  },
  {
    id: 'story',
    name: 'Story text',
    make: () => ({
      ...emptyDoc(1080, 1920),
      bg: { kind: 'gradient-image', color: '#000000', color2: '#000000', angle: 90, overlay: 55 },
      layers: [
        L({ text: 'good morning\nworld', size: 96, weight: 800, y: 0.3, lineHeight: 1.1, font: '"Trebuchet MS"' }),
        L({ text: '@yourhandle', size: 30, y: 0.92, color: '#b7d4ff', tracking: 2 }),
      ],
    }),
  },
  {
    id: 'neon',
    name: 'Neon sign',
    make: () => ({
      ...emptyDoc(1200, 630),
      bg: { kind: 'color', color: '#07090f' },
      layers: [
        L({ text: 'OPEN', size: 170, weight: 900, font: '"Comic Sans MS", "Segoe UI"', color: '#5ffcf1', shadow: { on: true, blur: 34, dy: 0, color: '#18e0d0' }, italic: true }),
        L({ text: '24 / 7', size: 44, y: 0.75, tracking: 10, color: '#ff5ecb', shadow: { on: true, blur: 18, dy: 0, color: '#ff5ecb' } }),
      ],
    }),
  },
  {
    id: 'magazine',
    name: 'Magazine cover',
    make: () => ({
      ...emptyDoc(1080, 1350),
      bg: { kind: 'color', color: '#f4efe7' },
      layers: [
        L({ text: 'ATLAS', size: 160, weight: 900, font: 'Georgia, "Times New Roman"', y: 0.11, tracking: 14, caps: true, color: '#111111' }),
        L({ text: 'THE CITY ISSUE', size: 34, y: 0.185, tracking: 8, caps: true, color: '#a3371f', font: '"Courier New"' }),
        L({ text: 'inside:\n  ten rooftops\n  one long walk', size: 44, x: 0.22, y: 0.86, align: 'left', lineHeight: 1.35, font: 'Georgia', italic: true, color: '#20232a' }),
      ],
    }),
  },
  {
    id: 'podcast',
    name: 'Podcast cover',
    make: () => ({
      ...emptyDoc(1400, 1400),
      bg: { kind: 'gradient', color: '#123', color2: '#0af', angle: 115 },
      layers: [
        L({ text: 'DEEP\nDIVE', size: 210, weight: 900, font: '"Arial Black"', lineHeight: 0.95, caps: true, y: 0.4 }),
        L({ text: 'with A. KARIM, EP 12', size: 36, y: 0.78, tracking: 5, color: '#cfe9ff' }),
      ],
    }),
  },
  {
    id: 'arabic',
    name: 'خبر عاجل (breaking news)',
    make: () => ({
      ...emptyDoc(1280, 720),
      bg: { kind: 'gradient', color: '#0a0f1c', color2: '#143056', angle: 90 },
      layers: [
        L({ text: 'عاجل', size: 150, weight: 900, font: '"Segoe UI"', color: '#ff4d4d', y: 0.34, rtl: true }),
        L({ text: 'تفاصيل أولية عن الحدث الكبير', size: 52, y: 0.62, rtl: true, color: '#eaf2ff' }),
      ],
    }),
  },
  {
    id: 'badge',
    name: 'Retro badge',
    make: () => ({
      ...emptyDoc(1000, 1000),
      bg: { kind: 'color', color: '#1d3b2a' },
      layers: [
        L({ text: 'EST. 1998', size: 40, y: 0.3, tracking: 10, caps: true, color: '#f2e8cf', font: 'Georgia' }),
        L({ text: 'COFFEE &\nCOMPANY', size: 92, weight: 900, font: '"Times New Roman"', lineHeight: 1.05, y: 0.5, color: '#fffbe9', stroke: { w: 0, color: '#000' } }),
        L({ text: '- - -', size: 44, y: 0.7, color: '#e0b35c' }),
      ],
    }),
  },
  {
    id: 'card',
    name: 'Minimal card',
    make: () => ({
      ...emptyDoc(1200, 630),
      bg: { kind: 'color', color: '#ffffff' },
      layers: [
        L({ text: 'Amr Kareem', size: 74, x: 0.1, y: 0.44, align: 'left', weight: 800, color: '#10141d', font: '"Segoe UI Variable Display", "Segoe UI"', shadow: { on: false, blur: 0, dy: 0, color: '#000' } }),
        L({ text: 'product designer', size: 30, x: 0.1, y: 0.58, align: 'left', tracking: 4, caps: true, color: '#5a6b8c', shadow: { on: false, blur: 0, dy: 0, color: '#000' } }),
        L({ text: 'amrkareem.dev', size: 24, x: 0.9, y: 0.9, align: 'right', color: '#9aa7bd', shadow: { on: false, blur: 0, dy: 0, color: '#000' } }),
      ],
    }),
  },
  {
    id: 'youtube',
    name: 'Thumbnail splash',
    make: () => ({
      ...emptyDoc(1280, 720),
      bg: { kind: 'gradient-image', color: '#ff2d55', color2: '#000', angle: 120, overlay: 40 },
      layers: [
        L({ text: 'I BUILT\nTHIS IN\nONE DAY', size: 96, x: 0.33, align: 'center', y: 0.5, lineHeight: 1.0, weight: 900, font: '"Impact", "Arial Black"', caps: true, stroke: { w: 6, color: '#0b0b0b' }, shadow: { on: true, blur: 0, dy: 8, color: '#00000088' } }),
        L({ text: 'full walkthrough', size: 34, x: 0.74, y: 0.82, italic: true, color: '#ffe66d' }),
      ],
    }),
  },
  {
    id: 'checklist',
    name: 'Checklist post',
    make: () => ({
      ...emptyDoc(1080, 1350),
      bg: { kind: 'color', color: '#fff7ec' },
      layers: [
        L({ text: '5 habits that\nactually stuck', size: 78, y: 0.16, weight: 800, font: '"Verdana"', lineHeight: 1.2, color: '#1d1d1d', shadow: { on: false, blur: 0, dy: 0, color: '#000' } }),
        L({ text: '01  write it down\n02  make it tiny\n03  same time, same place\n04  track it visibly\n05  never twice in a row', size: 40, x: 0.1, y: 0.56, align: 'left', lineHeight: 1.7, font: '"Courier New", monospace', color: '#3c2f1e', shadow: { on: false, blur: 0, dy: 0, color: '#000' } }),
      ],
    }),
  },
];

export const CANVAS_PRESETS: { name: string; w: number; h: number }[] = [
  { name: 'Square 1080', w: 1080, h: 1080 },
  { name: 'Story 9:16', w: 1080, h: 1920 },
  { name: 'Wide 16:9', w: 1280, h: 720 },
  { name: 'OG 1200×630', w: 1200, h: 630 },
  { name: 'Poster 4:5', w: 1080, h: 1350 },
  { name: 'Banner 16:6', w: 1600, h: 600 },
  { name: 'Podcast', w: 1400, h: 1400 },
];
