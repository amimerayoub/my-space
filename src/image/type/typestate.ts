/* Type Studio document model — plain-JSON, persistence-ready, no DOM. */

export type TextAlign = 'left' | 'center' | 'right';

export interface TextLayer {
  id: string;
  text: string;
  font: string; // family name registered with FontFace or system
  weight: number; // 100..900
  italic: boolean;
  size: number; // px in doc space
  color: string;
  x: number; // 0..1 normalized anchor
  y: number; // 0..1
  rot: number; // deg
  opacity: number; // 0..100
  align: TextAlign;
  tracking: number; // letter-spacing px
  lineHeight: number; // multiplier
  caps: boolean; // ALL CAPS
  rtl: boolean;
  locked: boolean;
  hidden: boolean;
  /** text effect preset: none | glow | neon | outline | drop | retro | emboss */
  fx: string;
  /** gradient fill from color to g2 */
  gOn: boolean;
  g2: string;
  stroke: { w: number; color: string };
  shadow: { on: boolean; blur: number; dy: number; color: string };
  box: { on: boolean; color: string; pad: number; radius: number };
}

export interface TypeDoc {
  w: number;
  h: number;
  bg:
    | { kind: 'color'; color: string }
    | { kind: 'gradient'; color: string; color2: string; angle: number }
    | { kind: 'image'; color: string; fit: 'cover' | 'contain' }
    | { kind: 'gradient-image'; color: string; color2: string; angle: number; overlay: number } // photo + scrim
  layers: TextLayer[];
}

export const newLayerId = () => `L${Math.random().toString(36).slice(2, 8)}${Date.now() % 997}`;

export function defaultLayer(text = 'Your text'): TextLayer {
  return {
    id: newLayerId(),
    text,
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
    stroke: { w: 0, color: '#000000' },
    shadow: { on: true, blur: 10, dy: 4, color: '#000000' },
    box: { on: false, color: '#000000', pad: 16, radius: 8 },
  };
}

export function emptyDoc(w = 1080, h = 1080): TypeDoc {
  return { w, h, bg: { kind: 'color', color: '#0f141f' }, layers: [] };
}

/** Normalize any imported/legacy doc. */
export function parseDoc(json: unknown): TypeDoc | null {
  try {
    const d = json as TypeDoc;
    if (typeof d?.w !== 'number' || typeof d?.h !== 'number' || !Array.isArray(d.layers)) return null;
    return { w: d.w, h: d.h, bg: d.bg ?? emptyDoc().bg, layers: d.layers.map((l) => ({ ...defaultLayer(l.text), ...l })) };
  } catch {
    return null;
  }
}
