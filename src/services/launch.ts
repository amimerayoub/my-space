import { getApp, resolveAppId } from './appRegistry';
import { useWindows } from './windows';
import { useMachine } from './machine';
import { getCollection, resolveCollectionApps } from '@/apps/collections';

/** Single entry point for opening an app, used by the launcher, dock, search,
 *  file manager, desktop icons and the terminal. */
export function launchApp(appId: string, props: Record<string, unknown> = {}): string | null {
  const def = getApp(appId);
  if (!def) {
    useMachine.getState().notify({
      title: 'App not found',
      body: `No application registered as “${appId}”.`,
      kind: 'error',
    });
    return null;
  }
  const id = resolveAppId(appId);
  useMachine.getState().markAppSeen(id);
  return useWindows.getState().open({
    appId: id,
    title: typeof props.title === 'string' ? props.title : def.title,
    iconUrl: typeof props.iconUrl === 'string' ? props.iconUrl : undefined,
    props,
    size: def.defaultSize,
    singleton: def.singleton,
    workspace: useWindows.getState().activeWorkspace,
  });
}

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg'];
const MEDIA_EXT = ['mp3', 'wav', 'ogg', 'mp4', 'webm', 'm4a'];

/** "Open all" for a collection: opens its registered apps, singleton as ever. */
export function openCollectionApps(collectionId: string): number {
  const col = getCollection(collectionId);
  if (!col) return 0;
  const apps = resolveCollectionApps(col, useMachine.getState().menuOverrides[col.id]);
  for (const app of apps) launchApp(app.id);
  return apps.length;
}

/** Which app of a collection the user opened most recently (for dock pins). */
export function lastUsedAppOf(collectionId: string): string | null {
  const col = getCollection(collectionId);
  if (!col) return null;
  const ids = new Set(resolveCollectionApps(col, useMachine.getState().menuOverrides[col.id]).map((a) => a.id));
  const wins = [...useWindows.getState().windows].sort((a, b) => b.createdAt - a.createdAt);
  const hit = wins.find((w) => ids.has(w.appId));
  if (hit) return hit.appId;
  const seen = useMachine.getState().seenApps;
  for (let i = seen.length - 1; i >= 0; i -= 1) if (ids.has(seen[i])) return seen[i];
  return null;
}

/** On idle, warm only the app the user used last — never a whole collection.
 * Gated on a fast connection with data saver off, per the resource budget. */
export function prefetchLastUsedApp(): void {
  const seen = useMachine.getState().seenApps;
  const last = seen[seen.length - 1];
  if (!last) return;
  const def = getApp(last);
  if (!def?.load || !navigator.onLine) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || (conn?.effectiveType && ['slow-2g', '2g'].includes(conn.effectiveType))) return;
  const run = () => void def.load?.();
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 3000);
}

/** Pick the default app for a file name. */
export function appIdForFile(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (IMAGE_EXT.includes(ext)) return 'imageviewer';
  if (ext === 'pdf') return 'pdf-studio';
  if (ext === 'emustudio') return 'emu-studio';
  if (MEDIA_EXT.includes(ext)) return 'mediaplayer';
  return 'editor';
}

/** Open a file from the VFS with its associated app. */
export function openFile(nodeId: string, name: string, appId?: string) {
  return launchApp(appId ?? appIdForFile(name), { nodeId, title: name });
}
