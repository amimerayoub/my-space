import type { AppCategory, AppDefinition, ToolEntry } from '@/types';
import { appRegistry } from '@/apps';

/* ---------------------------------------------------------------------------
   App registry facade. The window manager and the launcher talk to this file
   only; adding an app means adding one entry in src/apps/index.ts.
   ------------------------------------------------------------------------- */

/* Old app ids that became suite members: a saved session or desktop shortcut
   with the old id opens the new app instead. Adding an alias = one line. */
export const APP_ALIASES: Record<string, string> = {
  'pdf-editor': 'pdf-studio',
};

export function resolveAppId(id: string): string {
  return APP_ALIASES[id] ?? id;
}

export function getApp(id: string): AppDefinition | undefined {
  return appRegistry[resolveAppId(id)];
}

/** Which pack artwork an app uses. Falls back to the app id, so an app with no
 * `iconId` still resolves if the pack happens to ship that name. */
export function iconIdFor(app: AppDefinition | undefined): string | undefined {
  return app?.iconId ?? app?.id;
}

/** Tools reuse their host app's artwork; external ones declare the nearest id. */
export function iconIdForTool(tool: ToolEntry): string | undefined {
  return tool.iconId ?? (tool.appId ? iconIdFor(getApp(tool.appId)) : undefined);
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

/** Every app that declares this file's extension, suite members first —
 * powers "Open with…" so a new collection surfaces there by data alone. */
export function appsThatOpen(name: string): AppDefinition[] {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (!ext) return [];
  const list = allApps().filter((a) => a.fileTypes?.includes(ext) || a.fileTypes?.includes('*'));
  return list.sort((a, b) => Number(!!b.collection) - Number(!!a.collection));
}
