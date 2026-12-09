import { useEffect } from 'react';
import type { AppDefinition } from '@/types';
import { create } from 'zustand';
import { collections, getCollection, resolveCollectionApps } from '@/apps/collections';
import { getApp } from './appRegistry';
import { launchApp } from './launch';
import { useMachine } from './machine';

/* ---------------------------------------------------------------------------
   The searchable tool index of every collection that ships one.
   tools.json lives in the collection folder and is loaded on first keystroke
   (lazy, cached): the shell bundle never carries the tool names. Shared tools
   (same slug in two collections) merge into one row that lists both.
   ------------------------------------------------------------------------- */

export interface SuiteTool {
  app: string;
  slug: string;
  name: string;
  /** collections listing this tool; a shared tool shows both chips at once */
  collections?: string[];
}

interface RawTool {
  app: string;
  slug: string;
  name: string;
}

let cache: SuiteTool[] | null = null;
let pending: Promise<SuiteTool[]> | null = null;

export function suiteTools(): SuiteTool[] {
  return cache ?? [];
}

export function suiteToolsLoaded(): boolean {
  return cache !== null;
}

/** Merge one collection's raw entries into the shared index. */
function mergeTools(target: Map<string, SuiteTool>, list: RawTool[], colId: string): void {
  for (const t of list) {
    const hit = target.get(t.slug);
    if (hit) {
      if (!hit.collections!.includes(colId)) hit.collections!.push(colId);
      continue;
    }
    target.set(t.slug, { ...t, collections: [colId] });
  }
}

/** Load every collection index (once). Resolves empty on failure so search never breaks. */
export function loadSuiteTools(): Promise<SuiteTool[]> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = Promise.all([import('@/apps/imagesuite/tools.json'), import('@/apps/pdfsuite/tools.json')])
      .then(([img, pdf]) => {
        const merged = new Map<string, SuiteTool>();
        mergeTools(merged, img.default as RawTool[], 'image-suite');
        mergeTools(merged, pdf.default as RawTool[], 'pdf-suite');
        cache = [...merged.values()];
        return cache;
      })
      .catch(() => {
        pending = null;
        return [];
      });
  }
  return pending;
}

/** Human label for which suites a tool belongs to, for the search row. */
export function suiteLabel(tool: SuiteTool): string {
  const cols = tool.collections ?? [];
  const names = cols.map((c) => getCollection(c)?.name.en ?? c);
  return names.join(' + ');
}

/** Tiny transient store so components re-render when the index arrives. */
const useSuiteIndex = create<{ loaded: number }>(() => ({ loaded: 0 }));

/** Kick the load (only while `active`) and re-render when the index arrives. */
export function useSuiteTools(active = true): void {
  const loaded = useSuiteIndex((s) => s.loaded);
  useEffect(() => {
    if (active && !cache) void loadSuiteTools().then(() => useSuiteIndex.setState((s) => ({ loaded: s.loaded + 1 })));
  }, [active]);
  void loaded;
}

export function suiteToolsForApp(appId: string): SuiteTool[] {
  return suiteTools().filter((t) => t.app === appId);
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Rank the tool index against a query: prefix beats substring, and the
 * compact form lets "jpgtopng" find "JPG to PNG". Pure, so it is unit-testable. */
export function rankSuiteTools(query: string, list: SuiteTool[], limit = 6): SuiteTool[] {
  const q = query.trim().toLowerCase();
  const qc = norm(q);
  if (!q) return [];
  const scored: { tool: SuiteTool; score: number; order: number }[] = [];
  let order = 0;
  for (const tool of list) {
    order += 1;
    const name = tool.name.toLowerCase();
    const slug = tool.slug.toLowerCase();
    let score = 0;
    if (name.startsWith(q) || slug.startsWith(q)) score = 4; // "Merge PDF" for "merge"
    else if (wordHit(tool.name, q)) score = 3; // "palette" in "Color Palette Extract"
    else if (name.includes(q) || slug.includes(q)) score = 2;
    else if (qc.length > 2 && (norm(tool.name).includes(qc) || norm(tool.slug).includes(qc))) score = 1;
    if (score) scored.push({ tool, score, order });
  }
  // equal score: the order of the index wins, and the image suite is merged
  // first, so its behavior never shifts when another collection arrives.
  scored.sort((a, b) => b.score - a.score || a.order - b.order || a.tool.name.length - b.tool.name.length);
  return scored.slice(0, limit).map((x) => x.tool);
}

function wordHit(name: string, q: string): boolean {
  return name.toLowerCase().split(/[\s()-]+/).includes(q);
}

/** Open a tool in its app: the app window is told via props and the shell
 * mirrors it into the URL (#tool=slug) so the route survives refresh/share. */
export function openSuiteTool(tool: SuiteTool) {
  const app = getApp(tool.app);
  if (!app) return;
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#tool=${tool.slug}`);
  } catch {
    /* file:// or locked history: props still carry the tool */
  }
  launchApp(tool.app, { tool: tool.slug, title: `${tool.name} - ${app.title}` });
}

/** App definitions of a collection, ready for the folder UI and the hub. */
export function collectionApps(colId: string): AppDefinition[] {
  const col = collections.find((c) => c.id === colId);
  if (!col) return [];
  return resolveCollectionApps(col, useMachine.getState().menuOverrides[col.id]);
}
