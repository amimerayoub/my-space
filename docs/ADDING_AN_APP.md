# Adding an app

One file plus one registry entry. The window manager, launcher, search, dock,
desktop icons and right-click menus all read from the registry, so nothing else
needs to change.

## 1. The component

`src/apps/<name>/<Name>App.tsx`, with a **default export** (that is what the
lazy import resolves):

```tsx
import { useEffect } from 'react';
import type { AppProps } from '@/types';
import { Button } from '@/components/ui';

export default function WeatherApp({ props, setTitle, close }: AppProps) {
  useEffect(() => setTitle('Weather'), [setTitle]);
  return (
    <div className="app weather">
      <header className="app__bar">
        <span className="app__bar-title">Weather</span>
        <span className="spacer" />
        <Button size="sm" onClick={close}>Done</Button>
      </header>
      <div className="weather__body scroll">
        <p>{String(props.city ?? 'Cairo')}</p>
      </div>
    </div>
  );
}
```

`AppProps` gives you:

| field | what it is |
| --- | --- |
| `windowId` | your window id — use it with `useWindows` to move/resize yourself |
| `appId` | registry id |
| `props` | launch arguments (`launchApp('weather', { city: 'Cairo' })`), also restored with the session |
| `setTitle` | change the title bar text |
| `close` | close your own window |

Rules worth following:

- **Tokens only.** Style with `var(--color-…)`, `var(--space-…)`,
  `var(--radius-…)`. A hardcoded hex outside `tokens.css` fails the design
  system test.
- Put styles in `src/styles/apps.css` (or a co-located `.css` like the games
  do) and prefix classes with the app name.
- Store small app state with `kv.get/set` (`src/services/kv.ts`) — it survives
  reloads and rides along in backups. Anything the user *keeps* goes through `vfs`,
  so it shows up in Files and in the storage quota.
- Call `setTitle` inside an effect that is guarded by a value, not by render
  count. An unguarded `setTitle` in a re-render loop is the classic
  "Maximum update depth exceeded" crash.
- Respect `prefers-reduced-motion` for anything that animates.

## 2. The registry entry

`src/apps/index.ts`:

```ts
const Weather = lazy(() => import('./weather/WeatherApp'));

export const appRegistry: Record<string, AppDefinition> = {
  // …
  weather: {
    id: 'weather',
    title: 'Weather',
    icon: 'sun',                 // a key from components/Icon.tsx
    category: 'utilities',       // system | productivity | media | internet | utilities | games | tools
    component: Weather,
    defaultSize: { w: 520, h: 420 },
    minSize: { w: 360, h: 300 },
    singleton: true,             // one window at a time
    fileTypes: ['wx'],           // opens these from Files / terminal
    shortcuts: ['ctrl+alt+w'],   // shown in the shortcut help
    keywords: ['forecast', 'rain', 'temperature'],
  },
};
```

`fileTypes` is how `openFile()` picks you when a user double-clicks a matching
file; `keywords` is what global search matches on.

## 3. Check it

```bash
npm run typecheck && npm run dev
```

Open the launcher, search for it, right-click the tile (pin / add to desktop),
resize to 320 px wide, and reload with the window open to confirm the session
restores. If it holds files, add it to `tests/e2e` too.
