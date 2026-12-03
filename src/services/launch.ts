import { getApp } from './appRegistry';
import { useWindows } from './windows';
import { useMachine } from './machine';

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
  return useWindows.getState().open({
    appId,
    title: typeof props.title === 'string' ? props.title : def.title,
    props,
    size: def.defaultSize,
    singleton: def.singleton,
    workspace: useWindows.getState().activeWorkspace,
  });
}

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg'];
const MEDIA_EXT = ['mp3', 'wav', 'ogg', 'mp4', 'webm', 'm4a'];

/** Pick the default app for a file name. */
export function appIdForFile(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (IMAGE_EXT.includes(ext)) return 'imageviewer';
  if (ext === 'pdf') return 'pdfviewer';
  if (MEDIA_EXT.includes(ext)) return 'mediaplayer';
  return 'editor';
}

/** Open a file from the VFS with its associated app. */
export function openFile(nodeId: string, name: string, appId?: string) {
  return launchApp(appId ?? appIdForFile(name), { nodeId, title: name });
}
