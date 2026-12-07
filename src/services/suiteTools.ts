import { useEffect } from 'react';
import type { AppDefinition } from '@/types';
import { create } from 'zustand';
import { collections, resolveCollectionApps } from '@/apps/collections';
import { getApp } from './appRegistry';
import { launchApp } from './launch';
import { useMachine } from './machine';

/* ---------------------------------------------------------------------------
   The searchable tool index of every collection that ships one.
   tools.json lives in the app folder and is loaded on first keystroke — the
   shell bundle never carries the 99 names, and they are cached after that.
   ------------------------------------------------------------------------- */

export interface SuiteTool {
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

/** Load the tool index (once). Resolves empty on failure so search never breaks. */
export function loadSuiteTools(): Promise<SuiteTool[]> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = import('@/apps/imagesuite/tools.json')
      .then((m) => {
        cache = m.default as SuiteTool[];
        return cache;
      })
      .catch(() => {
        pending = null;
        return [];
      });
  }
  return pending;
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
  const scored: { tool: SuiteTool; score: number }[] = [];
  for (const tool of list) {
    const name = tool.name.toLowerCase();
    const slug = tool.slug.toLowerCase();
    let score = 0;
    if (name.startsWith(q) || slug.startsWith(q)) score = 3;
    else if (name.includes(q) || slug.includes(q)) score = 2;
    else if (qc.length > 2 && (norm(tool.name).includes(qc) || norm(tool.slug).includes(qc))) score = 1;
    if (score === 2 && wordHit(tool.name, q)) score = 3; // "palette" in "Color Palette Extract"
    if (score) scored.push({ tool, score });
  }
  scored.sort((a, b) => b.score - a.score || a.tool.name.length - b.tool.name.length);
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
  launchApp(tool.app, { tool: tool.slug, title: `${tool.name} — ${app.title}` });
}

/** App definitions of a collection, ready for the folder UI and the hub. */
export function collectionApps(colId: string): AppDefinition[] {
  const col = collections.find((c) => c.id === colId);
  if (!col) return [];
  return resolveCollectionApps(col, useMachine.getState().menuOverrides[col.id]);
}
