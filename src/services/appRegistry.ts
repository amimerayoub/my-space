import type { AppCategory, AppDefinition } from '@/types';
import { appRegistry } from '@/apps';

/* ---------------------------------------------------------------------------
   App registry facade. The window manager and the launcher talk to this file
   only; adding an app means adding one entry in src/apps/index.ts.
   ------------------------------------------------------------------------- */

export function getApp(id: string): AppDefinition | undefined {
  return appRegistry[id];
}

export function allApps(): AppDefinition[] {
  return Object.values(appRegistry).filter((a) => !a.hidden);
}

export function appsByCategory(category: AppCategory | 'all'): AppDefinition[] {
  const list = allApps();
  return category === 'all' ? list : list.filter((a) => a.category === category);
}

export const categoryLabels: Record<AppCategory | 'all', string> = {
  all: 'All',
  system: 'System',
  productivity: 'Productivity',
  media: 'Media',
  internet: 'Internet',
  utilities: 'Utilities',
  games: 'Games',
  tools: 'Tools',
};

export function searchApps(query: string): AppDefinition[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return allApps()
    .map((app) => {
      const hay = [app.title, app.keywords?.join(' '), app.category, app.id].join(' ').toLowerCase();
      if (!hay.includes(q)) return null;
      const score = app.title.toLowerCase().startsWith(q) ? 3 : app.title.toLowerCase().includes(q) ? 2 : 1;
      return { app, score };
    })
    .filter((x): x is { app: AppDefinition; score: number } => !!x)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.app);
}

/** Resolve which app should open a file, by extension. */
export function appForFile(name: string): AppDefinition | undefined {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const apps = allApps();
  return (
    apps.find((a) => a.fileTypes?.includes(ext)) ??
    apps.find((a) => a.fileTypes?.includes('*'))
  );
}
