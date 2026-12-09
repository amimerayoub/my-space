# Collections (app groups)

A collection is a named group of apps that behaves like one unit in the
launcher, on the desktop and in search - the Windows Start "folder group" and
the Launchpad folder, driven entirely by data. `Image Suite` and `PDF Suite`
are the two collections today; adding a third is one entry in
collections.ts plus the apps.

```
src/apps/collections.ts      the registry (data only)
src/components/Collection.tsx the composite icon, list group, folder tile, popover
src/services/suiteTools.ts   the lazily loaded tool index + ranking
src/services/machine.ts      persisted user overrides (menuOverrides slice)
src/services/launch.ts       open-all / last-used / idle-prefetch helpers
```

## Add a collection

1. Register the apps in `src/apps/index.ts` with, on each one:
   `collection: '<id>'`, `iconId`, `singleton: true`, `description` (one line),
   lazy `component`/`load`, and `keywords`.
2. Add one object to the `collections` array in `src/apps/collections.ts`:

   ```ts
   {
     id: 'office',
     name: { en: 'Office', fr: 'Bureautique', ar: 'مكتب' },
     description: { en: 'Documents, sheets, slides — all local' },
     apps: ['writer', 'sheets', 'slides'],     // order = display order
     iconMode: 'composite',                    // 2x2 mini icons, CSS only
     defaultState: 'expanded',                 // Start-menu list default
     keywords: ['document', 'spreadsheet', 'pdf'],
     hubAppId: 'office-hub',                   // optional "Open suite" window
   }
   ```

That is all. The Start-menu list group, the grid/desktop folder tile, the
glass popover, the composite icon (2/3/4/5+ apps), the context menus,
"Open with…" and search all read the manifest; no UI file mentions an app id.
A collection can also be registered before its apps exist — unregistered ids
are skipped with a dev warning.

## Move an app between collections

Change (or remove) the single `collection` field in `src/apps/index.ts`.
Nothing else references the pairing.

## Compiling the tool index (search)

Search matches the tool names of every collection that ships an index JSON
(kept inside the app folder so it stays out of the shell bundle —
`src/apps/imagesuite/tools.json`, 99 entries, and
`src/apps/pdfsuite/tools.json`, 62 entries, each `{ app, slug, name }`).
`src/services/suiteTools.ts` loads all indexes on first keystroke via dynamic
import, merges them by slug (a tool in two collections becomes one row listing
both, shown as chips), ranks matches (prefix > whole-word > substring >
space-insensitive, index order breaking ties so the image suite never shifts)
and opens the owning app with `props.tool` + a mirrored `#tool=<slug>` in the
URL. A new collection's index is added by one line in `loadSuiteTools()`.

## User overrides

Per collection, in `machine.menuOverrides` (IndexedDB, written by
`services/persistence.ts` with the machine): `collapsed`, `name`, `hiddenApps`,
`order`, `ungrouped`. Reset one group from its context menu ("Reset group") or
every group from **Settings → Appearance → Reset menu layout**. Dragging an app
out of a popover onto the desktop creates a shortcut (`app:` drag payloads are
handled by `DesktopIcons`); a collection can be pinned to the desktop too.

## Resource rules (enforced by these files)

- All five suite apps are real lazy apps (Convert Lab, Photo Studio,
  Type Studio, Frame Studio, Image Lab) — the placeholder chunk remains only
  as a fallback for future collection members. Type Studio is a workspace
  app (no tools.json entries): templates + layer panels + font installer.
  Its fonts are user-installed via FontFace, persisted as raw bytes in kv. (shell ≤ 40 kB, tool module
  ≤ 15 kB, batch ≤ 30 kB, worker ≤ 60 kB gzip — enforced by `.size-limit.json`
  in CI). Nothing
  app-side loads before first open, and only the **last-used** app is
  idle-prefetched, off on `saveData`/slow connections (`prefetchLastUsedApp`).
- The tools JSON is a separate chunk fetched on the first search keystroke.
- Icons go through `AppIcon`/`getIconUrl` only; composite sub-icons land on
  the 64 px files, `decoding="async"`, lazy while collapsed.
- The group is CSS-collapsed with a 140 ms `grid-template-rows`/`opacity`
  transition; `settings.reducedMotion` (low-resource mode) drops blur,
  animation and hover scaling and flattens the list. No listeners exist while
  the menu and popovers are closed (popovers unmount).
