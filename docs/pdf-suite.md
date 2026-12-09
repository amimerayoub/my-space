# PDF Suite

Four apps, 62 tools, one engine, zero uploads. Everything below runs in the
browser on the user's own copy of the file.

## The four apps

| App | Tools | Focus |
|---|---|---|
| PDF Studio (`pdf-studio`) | 10 | read, annotate, sign, redact, compare, present |
| Page Tools (`page-tools`) | 22 | merge, split, arrange, impose, stamp |
| PDF Convert (`pdf-convert`) | 15 | to and from PDF, compress |
| PDF Lab (`pdf-lab`) | 15 | inspect, metadata, security |

The collection entry in `src/apps/collections.ts` (`pdf-suite`) drives every
surface: Start-menu group, Launchpad folder, composite icon, search chips and
"Open with". The old id `pdf-editor` is an alias of `pdf-studio`
(`APP_ALIASES` in `src/services/appRegistry.ts`), so saved sessions and desktop
shortcuts redirect automatically.

## Tiers and engine packs

- **Tier 1** - pdf-lib (lazy, ~177 kB gz in its chunk): page surgery, stamps,
  metadata, forms. Instant, no extra download.
- **Tier 2** - pdf.js (lazy, own worker): reading, rendering, text extraction.
- **Tier 3** - the `secure` engine pack (AES-256, true text redaction, strong
  compression). Not bundled: the pack manager
  (`src/pdf/packs/manager.ts`) downloads it only after an explicit click,
  verifies sha256, and caches it in IndexedDB so it works offline afterwards.
  Auto-download is refused under `saveData`, slow connections and
  Low-resource mode. Until the pack file is published, tier-3 tools show
  "Needs the secure engine pack" and stay in their safe fallback (redaction
  mode A, the image-flatten path, works without the pack).
- **Tier 4** - honestly limited: Word/PowerPoint are "Basic conversion"
  (fidelity notice first), LaTeX is deferred with a reserved pack slot.

## Adding a tool

1. One entry in `src/apps/pdfsuite/tools.json` (id, slug, name, original
   description, app, group, tier, pack, batch, sharedWith, tags).
2. One module under `src/pdf/tools/` exporting a panel component with the
   `PdfToolPanelProps` shape, mapped in the owning app's panel resolver.
3. Nothing else. Sidebar, search, deep links (`#tool=slug`), favorites and
   recents all read the registry.

Shared tools (`image-to-pdf`, `pdf-to-images`) are registered in both suites'
JSON files; the search index merges them into one row carrying both
collection chips. Unique total across both suites: 159 (the Image Suite
registry pins its own count at 99, so `extract-pdf-images` is listed as
shared but exists once).

## Resource rules

- 200 MB file cap, 2,000-page soft cap, 100-file batch (20 in Low-resource).
- Preview DPI 96-144 (72 in Low-resource), export DPI capped at 300, pages
  render one at a time into an LRU of 10, bitmaps are closed, docs destroyed.
- Nothing in the suite loads before the user opens one of its apps (asserted
  in `tests/e2e/pdf-suite.spec.ts`).

## Measured sizes (gzip, enforced by `.size-limit.json`)

- shared core (shell + registry): 2.7 kB
- each app shell: 0.2 kB (real panels land with their phases)
- pdf-lib chunk: 177.1 kB (budget 180)
- boot bundle: 129 kB (budget 130) - watch it as phases add i18n keys

## Phase status (all delivered)

- Phase 1: engine core, registry, collection, shells, search, icons, aliases.
- Phase 2 Page Tools (22): combine/arrange with local thumbnails, geometry,
  vector n-up + booklet via `embedPdf`/`drawPage`, stamp family incl. Bates.
- Phase 3 PDF Studio (10): pdf.js viewer, presentation, page capture, pixel
  compare, vector annotator, typed/drawn signing, safe redaction (raster
  rebuild + metadata strip), form flatten.
- Phase 4 PDF Convert (14): images/text/md/html->PDF typesetter, basic
  DOCX/PPTX (fflate), light + medium compress, PDF->images/text/html,
  byte-identical embedded-JPEG extraction.
- Phase 5-6 PDF Lab (15): metadata in/out, structure/font/color/size reports,
  attachments, word count, real password unlock (pdf.js + raster rebuild),
  honest secure-pack gate for protect/change-password/restrict.
- Phase 7: DOCX/PPTX + compare shipped inside 4/3.
- Phase 8: low-resource caps (preview 8 pages, stage 2, batch 20), .pdf
  association -> pdf-studio (Files launch seeds the workspace), docs.

## Engine gotchas that cost real debugging

- pdf-lib 1.17 has NO `doc.cleanup()`, `getPageKeys`, `movePage`;
  `PDFPage.create(doc, size)` ignores size.
- `page.drawText(text, opts)` - text is the FIRST positional arg.
- `embedPng/embedJpg/embedPdf` are ASYNC (unawaited = "image must be
  PDFImage but was NaN" at draw time).
- `dict.lookupMaybe` throws on streams' own entries - read `dict.get` from
  the raw `obj.dict` Map instead (see rawGet in inspect.ts).
- pdf-lib default save() puts objects in /ObjStm: raw `N 0 obj` regex
  undercounts; add ObjStm /N sums (structureReport does).
- Engine page lists are 0-based; UI range text is 1-based; parseRanges is
  the only translator.
- React must own every node the viewer touches: draw INTO a React-rendered
  `<canvas>`, never replaceChildren a node with React-managed siblings.
