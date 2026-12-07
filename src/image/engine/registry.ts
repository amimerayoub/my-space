import type { SuiteTool } from '@/services/suiteTools';
import type { EncodeFormat, Fit } from '../engine/types';

/* ---------------------------------------------------------------------------
   ToolRegistry: tools.json (99 entries, one source of truth) + the per-tool
   implementation metadata defined here. Sidebar groups, search deep links and
   the app router all read from buildRegistry() — adding a tool never touches
   UI code. `soon: true` renders a disabled "Coming soon" entry.
   ------------------------------------------------------------------------- */

export type ToolGroup = 'fx' | 'convert' | 'shortcuts' | 'compress' | 'resize' | 'metadata' | 'batch' | 'inspect' | 'formats' | 'extras' | 'crop' | 'adjust' | 'filters' | 'transform' | 'analysis' | 'chrome' | 'borders' | 'shadows' | 'social' | 'collage';

export const GROUP_ORDER: ToolGroup[] = ['fx', 'convert', 'shortcuts', 'compress', 'resize', 'metadata', 'batch', 'crop', 'adjust', 'filters', 'transform', 'chrome', 'borders', 'shadows', 'social', 'collage', 'analysis', 'inspect', 'formats', 'extras'];

/** Sidebar labels for collection groups (photos get friendlier titles). */
export const GROUP_LABELS: Partial<Record<ToolGroup, string>> = {
  crop: 'Crop & size',
  fx: 'Effects',
  adjust: 'Adjust',
  filters: 'Filters',
  transform: 'Rotate & flip',
  analysis: 'Analysis',
  chrome: 'Screens & mockups',
  borders: 'Borders',
  shadows: 'Shadows',
  social: 'Social cards',
  collage: 'Collage',
};

export interface ShortcutPreset {
  target: EncodeFormat;
  quality?: number;
  /** SVG rasterization scale multiplier */
  svgScale?: number;
  svgBackground?: string;
  fit?: Fit;
}

export interface ToolDef extends SuiteTool {
  group: ToolGroup;
  soon: boolean;
  batch: boolean;
  preset?: ShortcutPreset;
  /** Photo Studio editor tab the tool opens. */
  tab?: EditorTab;
  /** Image Lab view id. */
  view?: LabView;
  /** Frame Studio painter kind. */
  frame?: FrameKind;
  /** How many images the tool needs (default 1). */
  inputs?: number;
  /** Photo Studio inspect-tab analyzer card. */
  analyze?: 'blur' | 'noise' | 'dupes' | 'contrast' | 'ruler';
}

export type LabView = 'info' | 'exif' | 'average' | 'dominant' | 'palette' | 'histogram' | 'cb' | 'diff' | 'compare';

export type FrameKind =
  | 'browser'
  | 'mac'
  | 'linux'
  | 'phone'
  | 'laptop'
  | 'screenshot'
  | 'polaroid'
  | 'border'
  | 'gradient'
  | 'rounded'
  | 'shadow'
  | 'mirror'
  | 'og'
  | 'card'
  | 'thumb'
  | 'grid';

export type EditorTab = 'crop' | 'size' | 'adjust' | 'filter' | 'fx' | 'inspect';

/** Everything not listed is Coming soon (phase 6) or belongs to another app. */
const CONVERT: Record<string, Partial<ToolDef>> = {
  'webp-convert': { group: 'convert', preset: undefined },
  'jpg-to-png': { group: 'shortcuts', preset: { target: 'png' } },
  'png-to-jpg': { group: 'shortcuts', preset: { target: 'jpeg', quality: 0.9 } },
  'avif-convert': { group: 'shortcuts', preset: { target: 'jpeg', quality: 0.9 } },
  'bmp-to-png': { group: 'shortcuts', preset: { target: 'png' } },
  'svg-to-png': { group: 'shortcuts', preset: { target: 'png', svgScale: 2 } },
  'gif-to-png': { group: 'shortcuts', preset: { target: 'png' } },
  'image-compress': { group: 'compress' },
  'quantize-colors': { group: 'compress' },
  'aspect-lock': { group: 'resize' },
  'strip-metadata': { group: 'metadata' },
  'bulk-resize': { group: 'batch', batch: true },
  'bulk-compress': { group: 'batch', batch: true },
  'dimensions-check': { group: 'batch', batch: true },
  'file-size-report': { group: 'batch', batch: true },
  'format-detect': { group: 'inspect' },
};

/** Photo Studio tools: slug -> editor tab. Everything else is Coming soon. */
const PHOTOS: Record<string, Partial<ToolDef>> = {
  crop: { group: 'crop', tab: 'crop' },
  curves: { group: 'fx', tab: 'fx' },
  levels: { group: 'fx', tab: 'fx' },
  gamma: { group: 'fx', tab: 'fx' },
  'hdr-effect': { group: 'fx', tab: 'fx' },
  colorize: { group: 'fx', tab: 'fx' },
  'film-grain': { group: 'fx', tab: 'fx' },
  bokeh: { group: 'fx', tab: 'fx' },
  'skin-smooth': { group: 'fx', tab: 'fx' },
  perspective: { group: 'fx', tab: 'fx' },
  redeye: { group: 'fx', tab: 'fx' },
  'watermark-stamp': { group: 'fx', tab: 'fx' },
  'tiled-watermark': { group: 'fx', tab: 'fx' },
  'blur-detect': { group: 'analysis', tab: 'inspect', analyze: 'blur' },
  'noise-estimate': { group: 'analysis', tab: 'inspect', analyze: 'noise' },
  'duplicate-scan': { group: 'analysis', tab: 'inspect', analyze: 'dupes' },
  'contrast-checker': { group: 'analysis', tab: 'inspect', analyze: 'contrast' },
  'measurement-ruler': { group: 'analysis', tab: 'inspect', analyze: 'ruler' },
  resize: { group: 'crop', tab: 'size' },
  'grid-overlay': { group: 'crop', tab: 'crop' },
  straighten: { group: 'crop', tab: 'crop' },
  rotate: { group: 'transform', tab: 'crop' },
  flip: { group: 'transform', tab: 'crop' },
  brightness: { group: 'adjust', tab: 'adjust' },
  contrast: { group: 'adjust', tab: 'adjust' },
  saturation: { group: 'adjust', tab: 'adjust' },
  'hue-rotate': { group: 'adjust', tab: 'adjust' },
  exposure: { group: 'adjust', tab: 'adjust' },
  'white-balance': { group: 'adjust', tab: 'adjust' },
  grayscale: { group: 'filters', tab: 'filter' },
  sepia: { group: 'filters', tab: 'filter' },
  invert: { group: 'filters', tab: 'filter' },
  vignette: { group: 'filters', tab: 'filter' },
  blur: { group: 'filters', tab: 'filter' },
  sharpen: { group: 'filters', tab: 'filter' },
  'auto-enhance': { group: 'filters', tab: 'filter' },
  'color-picker': { group: 'inspect', tab: 'inspect' },
  'pixel-zoom': { group: 'inspect', tab: 'inspect' },
  'alpha-inspect': { group: 'inspect', tab: 'inspect' },
};

/** Image Lab tools: view id + input count. */
const LAB: Record<string, Partial<ToolDef>> = {
  'image-info': { group: 'inspect', view: 'info' },
  'exif-viewer': { group: 'inspect', view: 'exif' },
  'average-color': { group: 'analysis', view: 'average' },
  'dominant-colors': { group: 'analysis', view: 'dominant' },
  'palette-extract': { group: 'analysis', view: 'palette' },
  histogram: { group: 'analysis', view: 'histogram' },
  'color-blindness': { group: 'analysis', view: 'cb' },
  'image-diff': { group: 'analysis', view: 'diff', inputs: 2 },
  'before-after': { group: 'analysis', view: 'compare', inputs: 2 },
};

/** Frame Studio tools: painter kind + sidebar group. */
const FRAMES: Record<string, Partial<ToolDef>> = {
  'browser-frame': { group: 'chrome', frame: 'browser' },
  'browser-frame-mac': { group: 'chrome', frame: 'mac' },
  'window-frame-linux': { group: 'chrome', frame: 'linux' },
  'phone-mockup': { group: 'chrome', frame: 'phone' },
  'device-mockup': { group: 'chrome', frame: 'laptop' },
  'screenshot-frame': { group: 'chrome', frame: 'screenshot' },
  polaroid: { group: 'borders', frame: 'polaroid' },
  'outer-border': { group: 'borders', frame: 'border' },
  'gradient-border': { group: 'borders', frame: 'gradient' },
  'rounded-corners': { group: 'borders', frame: 'rounded' },
  'drop-shadow': { group: 'shadows', frame: 'shadow' },
  'soft-shadow': { group: 'shadows', frame: 'shadow' },
  'mirror-reflection': { group: 'shadows', frame: 'mirror' },
  'og-image-maker': { group: 'social', frame: 'og' },
  'twitter-card': { group: 'social', frame: 'card' },
  'youtube-thumbnail': { group: 'social', frame: 'thumb' },
  'collage-grid': { group: 'collage', frame: 'grid', inputs: 9 },
};

export function buildRegistry(tools: SuiteTool[]): Map<string, ToolDef> {
  const map = new Map<string, ToolDef>();
  for (const t of tools) {
    const meta =
      t.app === 'convert-lab'
        ? CONVERT[t.slug]
        : t.app === 'photo-studio'
          ? PHOTOS[t.slug]
          : t.app === 'image-lab'
            ? LAB[t.slug]
            : t.app === 'frame-studio'
              ? FRAMES[t.slug]
              : undefined;
    map.set(t.slug, {
      ...t,
      group: (meta?.group as ToolGroup) ?? 'extras',
      soon: !meta,
      batch: meta?.batch ?? false,
      preset: meta?.preset,
      tab: meta?.tab,
      analyze: meta?.analyze,
      view: meta?.view,
      frame: meta?.frame,
      inputs: meta?.inputs ?? 1,
    });
  }
  return map;
}

let registry: Map<string, ToolDef> | null = null;

export function setRegistry(tools: SuiteTool[]) {
  registry = buildRegistry(tools);
}

export function toolDef(slug: string): ToolDef | undefined {
  return registry?.get(slug);
}

export function toolsForApp(appId: string): ToolDef[] {
  if (!registry) return [];
  return [...registry.values()].filter((t) => t.app === appId);
}

export function groupTools(appId: string): { group: ToolGroup; tools: ToolDef[] }[] {
  const byGroup = new Map<ToolGroup, ToolDef[]>();
  for (const t of toolsForApp(appId)) {
    if (!byGroup.has(t.group)) byGroup.set(t.group, []);
    byGroup.get(t.group)!.push(t);
  }
  return GROUP_ORDER.filter((g) => byGroup.has(g)).map((group) => ({ group, tools: byGroup.get(group)! }));
}
