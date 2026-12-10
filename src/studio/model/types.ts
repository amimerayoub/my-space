/* ---------------------------------------------------------------------------
   emu Studio document model (schemaVersion 1).

   One serializable JSON scene graph. Coordinates are document pixels at
   96 DPI internally; unit conversion happens only at the UI edge and at
   export. Assets (images, fonts, svgs) are NEVER inline: they live as Blobs
   in IndexedDB keyed by content hash and are referenced by AssetRef.
 ------------------------------------------------------------------------- */

export const SCHEMA_VERSION = 1;

export type Unit = 'px' | 'mm' | 'cm' | 'in';

export interface DocSize {
  w: number; // px at 96 dpi
  h: number;
  unit: Unit;
  dpi: number; // print dpi, 72..300
}

export interface Bleed {
  t: number;
  r: number;
  b: number;
  l: number;
}

export type Fill =
  | { k: 'none' }
  | { k: 'solid'; c: string }
  | { k: 'linear'; a: number; s: string[] } // angle deg, stops evenly spaced
  | { k: 'radial'; s: string[] }
  | { k: 'image'; hash: string; fit: 'fill' | 'fit' | 'stretch' };

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';

export type Effect =
  | { k: 'shadow'; x: number; y: number; b: number; c: string }
  | { k: 'outline'; w: number; c: string }
  | { k: 'glow'; b: number; c: string }
  | { k: 'highlight'; c: string; pad: number }; // background highlight band

export interface Constraints {
  h: 'left' | 'right' | 'center' | 'scale';
  v: 'top' | 'bottom' | 'center' | 'scale';
}

export interface LayerBase {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number; // deg, around center
  opacity: number; // 0..1
  blend: BlendMode;
  locked: boolean;
  hidden: boolean;
  fx: Effect[];
  constraints?: Constraints; // used by magic resize (later phase)
}

export interface TextRun {
  text: string;
  font: string; // family key from the font manifest
  size: number; // px
  weight: number;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string;
  /** gradient fill replaces color when present */
  grad?: { a: number; s: string[] };
}

export interface TextLayer extends LayerBase {
  type: 'text';
  runs: TextRun[];
  align: 'left' | 'center' | 'right' | 'justify';
  lh: number; // line height multiplier
  ls: number; // letter spacing px
  dir: 'auto' | 'ltr' | 'rtl';
  vAlign: 'top' | 'middle' | 'bottom';
  autoFit: boolean; // shrink font until it fits the box
}

export type ShapePath = 'rect' | 'ellipse' | 'triangle' | 'diamond' | 'star' | 'polygon' | 'heart' | 'line' | 'arrow';

export interface ShapeLayer extends LayerBase {
  type: 'shape';
  path: ShapePath;
  fill: Fill;
  stroke: { c: string; w: number } | null;
  radius: number; // rect corner radius
  sides: number; // polygon/star point count
}

export interface ImageLayer extends LayerBase {
  type: 'image';
  hash: string; // asset store key
  fit: 'fill' | 'fit' | 'stretch';
  radius: number;
  flipX: boolean;
  flipY: boolean;
  alt?: string;
  /** paint-time adjustments (ctx.filter); neutral when omitted */
  adj?: { br?: number; co?: number; sa?: number; ga?: number; bl?: number };
  /** crop insets as fractions of the source image, each 0..0.9 */
  crop?: { l: number; t: number; r: number; b: number };
}

export interface GroupLayer extends LayerBase {
  type: 'group';
  children: Layer[];
}

export type Layer = TextLayer | ShapeLayer | ImageLayer | GroupLayer;

export type Transition = 'none' | 'fade' | 'slide';

export interface Guide {
  axis: 'h' | 'v';
  pos: number; // px
}

export interface Page {
  id: string;
  bg: Fill;
  layers: Layer[];
  notes?: string;
  transition?: Transition;
  guides?: Guide[];
  bleed?: Bleed; // overrides doc bleed when set
  template?: string; // template id the page/doc was seeded from
}

export interface AssetRef {
  hash: string;
  kind: 'image' | 'font' | 'svg';
  name: string;
  mime: string;
  bytes: number;
  w?: number;
  h?: number;
}

export interface Brand {
  colors: string[];
  fonts: string[];
  logos: string[]; // asset hashes
}

export interface Doc {
  id: string;
  name: string;
  schemaVersion: number;
  size: DocSize;
  bleed: Bleed;
  pages: Page[];
  assets: Record<string, AssetRef>;
  fonts: string[];
  brand?: Brand;
  meta: { created: number; modified: number; kind?: string };
}

let seq = 0;
/** Short unique id, stable within a session and across reloads. */
export function uid(prefix = 'l'): string {
  seq = (seq + 1) % 0xffff;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
