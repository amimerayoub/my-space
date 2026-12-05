# emu — a desktop in your browser

A web desktop operating system: windows, a virtual filesystem, apps, games,
developer tools, themes, keyboard shortcuts, lock screen, workspaces and an
offline-capable PWA shell. Everything you create stays in **your** browser
(IndexedDB). There is no backend, no account, no telemetry.

Live: **https://emu.amimer.art** · Part of the [amimer.art](https://amimer.art) portfolio.

![emu desktop](public/og.png)

---

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # typeless-checked, code-split production bundle in dist/
npm run preview      # serve dist/ (this is what the e2e tests hit)
```

| Script | What it does |
| --- | --- |
| `npm test` | Vitest unit tests (pure logic: geometry, parser, tokens, i18n) |
| `npm run e2e` | Playwright end-to-end (boots the real build, drives the shell) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc -b` |
| `npm run icons` | Regenerates `public/icons/*.png` + `og.png` (no image deps) |

## What is in the box

**Shell** — top bar (GNOME-style *Activities* or macOS-style menu bar, chosen in
Settings), dock with pinning and running indicators, launcher grid, global
search, workspaces, window overview, Alt+Tab switcher, notification centre,
quick settings, calendar, lock screen (optional PIN), boot/shutdown animation,
brightness dim, toasts, desktop icons with drag + grid snap, sticky notes.

**Window manager** — drag, resize from eight handles, minimise, maximise,
snap to halves/quarters/edges with a live preview, double-click title to
maximise, per-window workspace, focus ring, keyboard-driven moves, and a
context menu on every title bar.

**Apps** — Files, Notes, Text editor, Markdown, Calculator (standard /
scientific / programmer), Terminal, Browser, Settings, Task manager, Image
viewer, PDF viewer, Media player, Image editor, PDF tools, Codec, Colour,
Portfolio, Get Started, and the games Minesweeper, Snake, 2048 and
Tic-tac-toe.

**Tools** (also reachable from search with the `tool:` prefix) — CyberChef,
PDF tools, image editor, codec, hash, colour, markdown, diff and regex. Each
one declares whether it runs on-device or opens a third-party page, and says so
before your data goes anywhere.

**Virtual filesystem** — `/Home/{Documents,Pictures,Music,Downloads}`,
trash, starring, quotas, drag-and-drop import, export, and it is the single
store every app writes through, so Files can show what Notes saved.

**Keyboard** — `Ctrl/⌘+K` search · `Super` launcher · `Alt+Tab` switcher ·
`Ctrl/⌘+Alt+T` terminal · `Ctrl/⌘+Alt+L` lock · `Ctrl/⌘+Alt+←/→` workspaces ·
`Ctrl/⌘+Shift+D` show desktop · `Ctrl/⌘+Shift+↑` maximise ·
`Ctrl/⌘+Shift+←/→` snap · `Esc` dismiss. Press `?` in the launcher for the
full list.

**Design system** — Electric Glass v2.0. Tokens live in
[`src/styles/tokens.css`](src/styles/tokens.css) and nothing else is allowed to
name a colour. Contrast is enforced by a test (`tests/unit/design-tokens.test.ts`),
so a token edit that breaks WCAG AA fails CI.

## Architecture

```
src/
  main.tsx              boot: hydrate → theme → render → service worker
  App.tsx               shell composition + global listeners
  components/           TopBar, Dock, Launcher, WindowFrame, WindowsLayer,
                        Overlays (lock/overview/switcher/toasts), Panels,
                        DesktopIcons, SearchOverlay, ContextMenu, Icon, ui
  apps/<name>/App.tsx   one lazy-loaded component per app
  apps/index.ts         the app registry (id, icon, category, size, file types)
  services/
    windows.ts          window store: z-order, focus, snap, workspaces
    machine.ts          the "OS": settings, session, notifications, toasts
    persistence.ts      IndexedDB write-through + multi-tab ownership
    vfs.ts              the filesystem (folders, files, trash, quota)
    theme.ts            token packs applied as CSS custom properties
    i18n.ts             en / fr / ar (RTL) dictionaries
    shortcuts.ts        global key bindings
    tools.ts · search.ts · backup.ts · power.ts · pin.ts · launch.ts · kv.ts
  lib/                  calc · geometry · markdown · color · favicon · idb
  styles/               tokens · base · ui · shell · apps
  themes/packs/*.json   electric · aurora · graphite (+ _template)
```

State is Zustand stores; components subscribe to slices. There is no router —
the "desktop" is the app, and window/session state is the URL-free equivalent.

## Data, privacy, limits

- Everything is stored locally in IndexedDB (`emu` database): settings, session,
  notes, files, kv blobs. Export/import as a single JSON file from
  Settings → Storage, optionally AES-GCM encrypted with a passphrase.
- Multiple tabs: one tab owns writes, others show a "take over" screen.
- The service worker caches only the app shell and static assets, never your data.
- Sites that send `X-Frame-Options`/`CSP frame-ancestors` cannot be embedded in
  the Browser app — it detects the block and offers "open in a real tab".
- Clearing browser data deletes the machine. Settings → Storage shows whether
  storage is marked persistent (`navigator.storage.persist()`).

## Adding things

- [docs/ADDING_AN_APP.md](docs/ADDING_AN_APP.md)
- [docs/ADDING_A_THEME.md](docs/ADDING_A_THEME.md)
- [docs/ADDING_A_TOOL.md](docs/ADDING_A_TOOL.md)
- [docs/icons.md](docs/icons.md) — the glass icon pack: registry, sizes, theme
  switching, adding an app icon (two files + one `icons.json` entry), and how a
  theme pack can ship its own artwork
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Cloudflare Pages / Netlify / nginx,
  DNS for `emu.amimer.art`, cache headers

## Known gaps (deliberate, for now)

- No multi-user/sync: it is a single-device machine by design.
- No clipboard *history* panel yet, only the current selection helpers.
- The image editor has no crop or layers; PDF tools cover merge, page ranges,
  rotation, stamping and metadata, not form filling.
- The Browser app is an iframe sandbox; it cannot do tabs-per-process or
  download interception.
- Screen-reader coverage is AA-shaped (roles, labels, focus trap, live regions)
  but has not been audited with a real reader.

MIT for the code. Artwork and the `amimer.art` identity belong to their author.
