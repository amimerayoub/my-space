# Icons

Two systems, one rule: **only `src/icons/registry.ts` knows where artwork lives.**
Nothing else in the codebase contains an icon path.

| System | What | Where | Used for |
| --- | --- | --- | --- |
| Glass pack | 3D frosted-glass renders, 23 app ids × 2 themes × 5 sizes | `public/icons/{light,dark}/` + `public/icons.json` | app identity: dock, desktop, launcher, search, titlebar, switcher, task manager, Start button, boot, About |
| Line glyphs | 24 px stroke icons, `currentColor` | `src/components/Icon.tsx` | shell chrome: menus, toolbars, buttons, panels, tray, status |

The pack is artwork; the line set is UI. A 15 px menu item never wants a 3D render,
and a 56 px dock tile never wants a stroke glyph.

## The registry

```ts
getIconUrl(appId, theme, slot, dpr)  // → '/icons/dark/browser-128.png?v=1' | null
getIconSrcSet(appId, theme, slot)    // 1x/2x/3x, deduped
```

- Picks the **smallest file ≥ slot × dpr**, never upscales; if nothing is big
  enough it returns the largest available (a soft upscale beats a broken image).
- Slots ≤ 24 px use the **light set in both themes**: smoked glass loses all
  contrast at 16 px on black. `AppIcon` adds a hairline shadow there.
- An unknown id returns `null`, and `AppIcon` renders `FallbackIcon` — a glass
  tile with the app's first letter and the accent underline, in the same box.
  A missing file retries once (a fresh URL, so the request is real) and then
  falls back. Nothing ever shows a broken-image icon.

`<AppIcon id="browser" size={48} label="Browser" />` is the only way artwork
reaches the screen. `label` is for icon-only affordances; when a text label sits
next to it, omit `label` and the image is `alt="" aria-hidden`.

## Adding an app icon

1. Drop two files per size into the pack:
   `public/icons/light/my-app-{16,32,64,128,256}.png` and the same under `dark/`.
   They must be transparent, tightly cropped, centred on a square canvas, with
   the object at ~86 % of the side (that is what makes every tile read at the
   same optical size).
2. Add one entry to `public/icons.json`:

   ```json
   "my-app": {
     "name": "My App",
     "light": { "16": "icons/light/my-app-16.png", "32": "…", "64": "…", "128": "…", "256": "…" },
     "dark":  { "16": "icons/dark/my-app-16.png",  "32": "…", "64": "…", "128": "…", "256": "…" }
   }
   ```

3. Point the app at it in `src/apps/index.ts`: `iconId: 'my-app'` next to the
   existing `icon:` line key. Omit `iconId` to reuse the app's own `id`.

No code change, no service-worker change: `tests/unit/icons.test.ts` fails if a
promised file is missing or an app resolves to nothing, so step 2 can't be
half-done.

### Sizes in the shell

| Surface | CSS px | File at 1× |
| --- | --- | --- |
| Start button clover | 18–22 | 32/64 |
| Dock | 44 (hover magnification to 62) | 128 |
| Desktop | `settings.iconSize`, 48–96 | 128 |
| Launcher grid | 56 | 128 |
| Search results | 24 | 64 |
| Window titlebar | 16 | 32 (light set) |
| Alt+Tab switcher | 48 | 128 |
| Task manager rows | 32 | 64 |
| Boot / About / Get Started | 64–112 | 128/256 |

## A theme pack shipping its own artwork

A pack may replace some ids in `src/themes/packs/<name>.json`:

```json
{
  "id": "green-edge",
  "icons": {
    "files": { "dark": { "128": "themes/green-edge/icons/dark/files-128.png" } }
  }
}
```

Resolution order is **pack override → default pack → FallbackIcon**. Overrides
are merged per size, so a pack that ships only the 128 px files still gets the
default 16/32/64 instead of losing the icon in the titlebar. `applyTheme` pushes
the map through `setIconOverrides()`; nothing else knows it exists.

## Theme switching

`useIconTheme()` (in `AppIcon.tsx`) resolves the set from
`settings.iconSet` — `auto` follows `settings.mode`, and `mode: 'auto'` follows
`prefers-color-scheme` through a media-query listener, because the store does
not track the device.

The swap changes `src` on an already-sized `<img>`: same box, so no layout
shift (asserted in `tests/e2e/icons.spec.ts`). Settings → Appearance → Desktop
also offers **Icon set: Auto / Light glass / Dark glass**, an **Icon shadows**
toggle, per-surface size sliders and **Reset icons**; all persist with the rest
of the settings.

To keep the swap instant, `useIconWarmup()` (called once, from `App`) loads the
*other* theme's dock-size files with `new Image()` on idle. It uses `Image`
rather than `<link rel=preload>` because the browser counts the latter as
unused and warns; and it runs once per theme, not per mounted icon.

## Shadows and contrast

White glass is faint on a white wallpaper, smoked glass is faint on black. The
fix is CSS only, never baked into the PNG:

```css
:root { --icon-shadow: drop-shadow(0 6px 10px rgba(15, 25, 50, 0.18)); }
:root[data-mode='dark'] { --icon-shadow: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.5)); }
:root[data-icon-shadow='off'] { --icon-shadow: none; }
.app-icon { filter: var(--icon-shadow); }
```

Check the pack on three wallpapers before shipping: `npm run shots` renders
light and dark over white, mid-grey and near-black.

## Favicons, PWA, caching

`public/favicon/` holds `favicon.svg`, `favicon.ico`, `favicon-{16,32}.png`,
`apple-touch-icon.png`, `pwa-192.png`, `pwa-512.png`; `index.html` links them
and `manifest.webmanifest` uses the pwa files plus shortcuts for Notes, Files
and Settings at 128 px.

`public/_headers` serves `/icons/*` and `/favicon/*` as
`max-age=31536000, immutable`. The version knob is the `_rev` field at the top
of `public/icons.json`: `getIconUrl` appends `?v=_rev`, and `public/sw.js` reads
the same field when it precaches, so bumping one number invalidates both. Bump
`_rev` whenever you replace files **without** renaming them.

The service worker precaches 16/32/64/128 for both sets (~1 MB) so an offline
desktop still shows artwork; 256 px files stay on the network.

## Adding a line glyph

`src/components/Icon.tsx`, `paths` map, 24 px grid, stroke only, no fills,
`strokeWidth` inherited. Unknown names fall back to `paths.file` rather than
rendering nothing — so a typo shows a document, not a hole.

## What the pack is missing

Run `python scripts/icon_inventory.py` for the live table. As of now:

**Spare — artwork shipped, no surface uses it**
`archive`, `screenshot` (ready for an Archive app and a Screenshot tool).

**Sharing one file — these want their own artwork**

| Needed id | Currently borrows | Used by |
| --- | --- | --- |
| `task-manager` | `terminal` | Task Manager |
| `codec` | `cyberchef` | Codec app, JSON/Base64 and Hashes tools |
| `colour` | `paint` | Colour app and Colour Tools |
| `markdown` | `text-editor` | Markdown app, Markdown Preview, Diff Checker, Regex Tester |
| `pdf-tools` | `pdf-editor` | PDF tools app, PDF Tools |
| `diff` | `text-editor` | Diff Checker |
| `regex` | `text-editor` | Regex Tester |

Dropping `{id}-{16,32,64,128,256}.png` into both sets, adding the `icons.json`
entry and changing one `iconId:` line in `src/apps/index.ts` or
`src/services/tools.ts` finishes each row — `tests/unit/icons.test.ts` fails
until all three are done, so a half-added icon cannot ship.

No artwork is needed for website shortcuts: they use the site's own favicon and
fall back to a generated letter tile with a link badge.

## Notes on what is *not* done

- Notifications keep the kind glyph (info/success/warning) rather than app
  artwork: the shell's `notify()` payload has no app id, and "a toast from
  Files" and "a toast from the updater" should not look identical.
- `scripts/extract_icons.py` is how a pack with a studio background (black for
  dark, white for light) is cut out and normalised. The shipped pack already has
  alpha, so the script is only needed when regenerating from raw renders.
