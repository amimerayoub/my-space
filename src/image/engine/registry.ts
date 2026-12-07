import type { SuiteTool } from '@/services/suiteTools';
import type { EncodeFormat, Fit } from '../engine/types';

/* ---------------------------------------------------------------------------
   ToolRegistry: tools.json (99 entries, one source of truth) + the per-tool
   implementation metadata defined here. Sidebar groups, search deep links and
   the app router all read from buildRegistry() — adding a tool never touches
   UI code. `soon: true` renders a disabled "Coming soon" entry.
   ------------------------------------------------------------------------- */

export type ToolGroup = 'convert' | 'shortcuts' | 'compress' | 'resize' | 'metadata' | 'batch' | 'inspect' | 'formats' | 'extras';

export const GROUP_ORDER: ToolGroup[] = ['convert', 'shortcuts', 'compress', 'resize', 'metadata', 'batch', 'inspect', 'formats', 'extras'];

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
}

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

export function buildRegistry(tools: SuiteTool[]): Map<string, ToolDef> {
  const map = new Map<string, ToolDef>();
  for (const t of tools) {
    const meta = t.app === 'convert-lab' ? CONVERT[t.slug] : undefined;
    map.set(t.slug, {
      ...t,
      group: (meta?.group as ToolGroup) ?? (t.app === 'convert-lab' ? 'extras' : 'extras'),
      soon: t.app !== 'convert-lab' ? true : !meta,
      batch: meta?.batch ?? false,
      preset: meta?.preset,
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
