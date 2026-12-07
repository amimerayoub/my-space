# Image Suite — project state

> Handoff doc for future sessions (this + `AGENTS.md` are the durable context).
> Update it when a phase ships. Repo: `my PC/emu-os`. None of this is in chat history you can rely on — verify against git.

## Done (git log has details)

| Commit | Shipped |
|---|---|
| `416417a` | Collections kernel (data-driven Image Suite group: Start-menu list group, Launchpad folder tile, CSS composite icon, search across 99 tools, keyboard nav, i18n EN/FR/AR + RTL, offline/PWA guards) · ImageEngine (`src/image/engine/`: decode/encode/metadata/pipeline worker/limits/probe/zip/registry) · shared UI kit (`src/image/ui/`) · **Convert Lab** (`src/image/convert/`, 16 live tools: converter, 11 format shortcuts, target-size compressor, optimizer, resizer, strip-metadata, 4 batch tools, ZIP, low-resource mode) |
| `1133f77` | **Photo Studio** (`src/image/photo/`): editor with non-destructive op stack `rotate90→flip→straighten→crop→filter→size→sharpen`, undo/redo, tool presets, auto-enhance, loupe/picker/checker. 22 live tools. Worker ops added: `filter` (CSS string + vignette), `rotateFree`. |
| `dc03a8a` | **Image Lab** (`src/image/lab/`): 9 analysis views (inspector, EXIF, average, dominant/palette via median-cut, histogram SVG, color-blindness sim, diff overlay, before/after wipe). All proxy-size main-thread, no workers needed. |

## Current status (verify before trusting)

- Tool registry split (`src/apps/imagesuite/tools.json` = source of truth, 99 entries): convert-lab 34 · photo-studio 39 · frame-studio 17 · image-lab 9. Live implementations in `src/image/engine/registry.ts` tables `CONVERT`/`PHOTOS`/`LAB`; **unlisted = auto "soon"** (`soon: !meta`). Frame Studio itself is still `ImageSuitePlaceholder`.
- Live count: **16 + 22 + 9 = 47 tools**, grouped per app; the exact contract (counts, groups, tab/view mapping, soon-flags, ZIP final chunk, strip losslessness) is encoded in `tests/unit/image-engine.test.ts` + `image-lab.test.ts` + `image-suite-tools.test.ts` — run them before changing registry data.
- Gates all green at `dc03a8a`: 123 unit · 70 e2e (40 shell/collections + 10 convert + 10 photo + 10 lab) · tsc · eslint · size-limit 7/7 (budgets in `.size-limit.json`, enforced in `.github/workflows/ci.yml` after `npm run build`) · perf: 20 MP convert 2.3 s, UI p95 18 ms during batch.
- E2E: `playwright.config.ts` uses **vite preview** — always `npm run build` before `npx playwright test`. Specs assume **English** UI and single worker.

## Decisions that mattered (don't re-litigate without a reason)

- Cap encode quality at **0.98** everywhere: Chromium canvas encoding at quality=1 emits a degenerate tiny WebP (breaks target-size binary search).
- Pipeline previews: **latest-wins per key**; long-running searches use **unique keys per run** (`target:<id>:<run>`) — shared keys poisoned stale jobs with 16 MB sentinels (hung the compressor; see convert-lab e2e history).
- Dropped files are `File` objects: **never** `Object.assign(blob, {name})` (getter-only `name` → TypeError in strict mode); use `blob.slice(0)`.
- fflate `zip.sync`? No — streaming `ZipPassThrough` with `ondata`/`onend` final-chunk handling; see `engine/zip.ts` + its unit lock.
- EXIF stripping is lossless for JPEG/PNG/WebP (pixel-identical asserted); GIF is pass-through for now.
- SVG is rasterized once on main thread (`prepBlob`) — the worker has no DOM.
- fflate rides inlined in the batch chunk (~5 kB gz) — intentional.
- Test fixtures: smooth gradient/shape JPEGs (per-pixel noise never compresses to small targets); `jpegWithExif()` in unit tests is synthetic-header-only (**not decodable** — keep it out of any pipeline-decode e2e path).
- Bundle/UI identities: `.cl / .cl__side / .cl__tool-row` classes are a **shared DOM contract** used by the e2e specs of Convert Lab, Photo Studio and Image Lab; specs steer CSS if you must change them.

## Next up (in proposed order)

1. **Frame Studio** (last placeholder; 17 tools): device/browser mockups, borders, polaroid, shadows, collage grid, OG/youtube templates. Fits the existing `soon: !meta` registry + kit DropZone/Filmstrip; heavy `pad`/`filter`/`crop` reuse, plus a small shapes/chrome library drawn on canvas. Same pattern: `src/image/frame/`, lazy chunk, ≤30 kB gz budget, ~10 e2e, registry table entries, i18n ×3.
2. **Convert Lab part 2**: image→PDF (own minimal PDF writer, jpeg-embed), GIF paste/defer (needs a GIF encoder — heavy; decide at the time), ICO/favicon multi-size (`encode.ts` already writes ICO), HEIC decode gate (capability detect + clear error exists).
3. Photo Studio deferred: redaction (pixelate op), curves/levels (LUT), watermarks (text/graphic overlays in worker).
4. Recipes/state preservation for suite flows (user-saved presets), then polish + opt-in experimental apps (Forge/Atlas) later.

## Conventions

- Never hard-code icon paths; use `AppIcon`/`getIconUrl`. Apps lazy via `src/apps/index.ts` (`load: () => import(...)`). i18n: en/fr/ar blocks keyed together in `src/services/i18n.ts` — every new key goes all three. Search (`services/search.ts`) picks suite tools up from `tools.json` automatically via `suiteTools.ts`.
- Keep the e2e "no external requests during processing" and "offline after first load" specs green — they enforce the local-only guarantee.
