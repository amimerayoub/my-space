import type { ThemePack } from '@/types';
import electric from './packs/electric.json';
import aurora from './packs/aurora.json';
import graphite from './packs/graphite.json';

/* ---------------------------------------------------------------------------
   Theme registry. To add a theme: drop a JSON pack in ./packs/ and add one
   import + one array entry here. Nothing else in the app needs to change.
   ------------------------------------------------------------------------- */

export const themePacks: ThemePack[] = [
  electric as ThemePack,
  aurora as ThemePack,
  graphite as ThemePack,
];

export function getPack(id: string): ThemePack {
  return themePacks.find((p) => p.id === id) ?? themePacks[0];
}

/** Themes that ship an alternate shell layout (layout style is user-chosen). */
export const packDefaultLayout: Record<string, 'gnome' | 'macos'> = {
  electric: 'gnome',
  aurora: 'gnome',
  graphite: 'macos',
};
