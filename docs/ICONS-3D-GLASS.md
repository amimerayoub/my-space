# 3D Icons + White Glass Components — the full generation prompt

Paste-ready prompts for the emu desktop. Every number and colour here is the real
value from `src/styles/tokens.css` and `src/apps/index.ts`, so whatever a model
generates drops straight into the shell.

- **§1** master style prompt (paste first, always)
- **§2** 3D render spec (camera, light, material, geometry)
- **§3** icon inventory: 8 system glyphs + 22 app icons + 12 file types, each with its own brief
- **§4** where each icon is used, at which size (top bar → dock → launcher → desktop → PWA)
- **§5** white glassmorphism component spec (light mode tokens, verbatim)
- **§6** negative prompt
- **§7** batch templates (per icon, per sheet, per component)
- **§8** naming, export, acceptance checklist

---

## 1. Master style prompt

> Design system artwork for **"emu"**, a desktop operating system that runs in a
> browser. Style: **frosted white glass + one electric light**. Every object is a
> real 3D render, not a flat vector: thick rounded glass slabs, milky
> translucency, visible edge refraction, soft top-light with a cool rim, contact
> shadow on a neutral surface. Composition is minimal and geometric — one object,
> one gesture, readable at 16 px.
>
> Palette is locked: paper white `#ffffff`, greys `#f5f5f5` / `#ebebeb` / `#eeeeee`,
> ink `#111111` / `#666666` / `#8a8a8a`, and exactly one accent — electric blue
> `#0057d9` with a cyan companion `#007a99`, plus the dark-mode cyan `#00e5ff`
> used only as light, never as fill. No other hue appears anywhere.
>
> Surfaces: rounded rectangles with 6 / 10 / 16 / 24 px radii, 1 px hairline
> border at `rgba(0,0,0,0.12)`, blur 16 px, layered shadows
> `0 12px 30px rgba(15,25,50,.12)` and `0 2px 6px rgba(15,25,50,.06)`, and a
> single specular highlight along the top edge. Lighting is studio: large soft
> key from 11 o'clock, weak cool fill, no coloured bounce, no caustics, no
> lens flare, no bokeh, no floor reflection.
>
> Mood: a precision instrument — Swiss, dense, quiet. Reference feel: glass
> brick, laboratory plastic, brushed light. Never: playful, candy, neon-noir,
> or the default purple-blue AI gradient.

For dark mode, swap only the stage: background `#000000`, borders
`rgba(255,255,255,.12)`, highlights `rgba(255,255,255,.16)`, accent light
`#00e5ff`, and keep the same geometry and lighting.

---

## 2. 3D render spec

| Parameter | Value |
| --- | --- |
| Camera | orthographic-ish 3/4 view, 18–24° elevation, 30° yaw, no perspective distortion |
| Object plate | 1024 × 1024 px, object occupies 62–70 % of the frame, centred, 12 % safe margin |
| Material | milky glass: IOR 1.45, transmission 0.55, roughness 0.22, thickness 8–14 px equivalent |
| Edge | 1 px bright top-edge specular, subtle bottom-edge darker line |
| Key light | 5500 K, soft, 45° upper-left, 1.6 stops |
| Fill | cool, 0.35 stops, from camera right |
| Accent light | a single thin beam or under-glow in `#0057d9` / `#00e5ff`, ≤ 12 % of the surface |
| Ground | matte `#f5f5f5` plate, contact shadow only, no mirror, no horizon |
| Geometry rules | one hero form + one detail; corner radii proportional (outer R, inner R/2); nothing thinner than 8 % of the plate or it dies at 16 px |
| Depth budget | max 2 stacked planes; no more than 3 boolean cuts |
| Motion (optional) | 150–320 ms, easing `cubic-bezier(.22,1,.36,1)`; idle state must be perfectly still |

---

## 3. Icon inventory

### 3.1 System glyphs (the shell's own line icons — 24 px grid, 1.75 stroke, round caps)

These stay **flat line icons** in the UI (they are chrome, not art). Generate them
as a 24 px stroke set, plus a 3D "hero" version for the launcher and settings.

`folder folder-open file file-text note terminal calculator settings browser globe
briefcase trash search bell wifi battery volume sun moon palette lock power
restart close minimize maximize restore grid plus minus chevron-left
chevron-right chevron-down chevron-up check check-circle play pause image music
video clock calendar brush camera archive game code key qr hash dice timer snake
mine cards memory diff text tool star pin download upload refresh external eye
edit copy scissors save print more monitor shield info warning error user layers
zap sliders sparkles panel book mail bug arrow-left arrow-up arrow-down
arrow-right eraser square circle rotate-cw rotate-ccw flip-h flip-v undo redo merge`

Prompt per glyph:

> 24 × 24 px line icon, 1.75 px stroke, round caps and joins, single colour
> `currentColor`, geometric and optically centred, no fill, no gradient, no
> shadow, 2 px padding from the edge. Subject: **{glyph}**. Must stay legible at
> 16 px and match the stroke weight of the surrounding set.

### 3.2 App icons (22) — 3D, one per app

Each is a 1024 px plate, §2 rules, and this composition:

| app | id | 3D brief |
| --- | --- | --- |
| Files | `files` | two stacked frosted folders, front one open at 20°, thin blue beam escaping the gap |
| Notes | `notes` | three sticky sheets fanned, top sheet white with 3 embossed text lines, one amber pin-cap |
| Text Editor | `editor` | a glass sheet with a folded corner and a glowing caret bar standing on the last line |
| Calculator | `calculator` | slab body, 4 × 4 recessed keys, one key lit blue, display strip showing `=` |
| Terminal | `terminal` | dark glass pane, bevelled edge, `>` prompt with a cyan block cursor mid-blink |
| Settings | `settings` | frosted gear, 6 teeth, one tooth replaced by a slider knob |
| Get Started | `getstarted` | glass prism with a single white beam entering and one blue beam leaving, spread |
| Task Manager | `taskmanager` | monitor slab with a 3-bar activity graph, one bar blue, thin scanline |
| Image Viewer | `imageviewer` | photo card, frosted mount, embossed horizon + sun disc |
| PDF Viewer | `pdfviewer` | book with a glass cover, spine visible, one page edge fanned |
| Media Player | `mediaplayer` | rounded glass tile with a play triangle cut out (negative space), rim-lit |
| Browser | `browser` | globe of frosted glass, one meridian ring in blue, no continents |
| Portfolio | `portfolio` | briefcase of white glass, latch open, faint blue light through the gap |
| Minesweeper | `minesweeper` | sphere mine with 4 fins, matte dark grey, one blue highlight dot |
| Snake | `snake` | 5 rounded cubes in an S path, first cube blue, last one faded |
| 2048 | `2048` | 2 × 2 glass tiles, one lifted, embossed `2` on the lifted tile |
| Tic-Tac-Toe | `tictactoe` | 3 × 3 frosted grid, one blue circle and one ink cross, one cell empty |
| Codec | `codec` | two interlocking brackets `< >` in glass, a blue dot between them |
| Colour | `color` | glass droplet refracting a small spectrum fan, only blue-cyan-white in the fan |
| Markdown | `markdown` | rounded square with an embossed `M↓` — M plus a short down arrow |
| Image editor | `paint` | glass brush, bristles fanned into 3 blue strokes |
| PDF tools | `pdftools` | two glass sheets merging into one (a Y junction), blue seam |

One-liner template:

> 3D app icon, {composition above}, milky white glass with 1 px hairline edge,
> single electric-blue accent `#0057d9`, soft top-left key light, contact shadow
> on `#f5f5f5`, orthographic 3/4 view, object fills 66 % of a 1024 px square,
> no text except where specified, no background scenery, no glass rainbow
> dispersion.

### 3.3 File-type badges (12)

A 3D glass document (shared body: white sheet, folded corner) with a small
coloured **tab** carrying the type. Keep the body identical across all of them —
only the tab and the embossed mark change.

`txt · md · json · csv · pdf · png · jpg · svg · mp3 · mp4 · zip · html`

Tab colours stay inside the system: blue `#0057d9`, cyan `#007a99`, ink
`#111111`, and the semantic trio green/amber/red at ≤ 30 % saturation. Never a
new hue for a new type.

---

## 4. Where each icon is used (sizes are the shell's real values)

| Surface | Icon | Size | Notes |
| --- | --- | --- | --- |
| Top bar, active app | app line icon | 14 px | flat line, `currentColor` |
| Top bar status | wifi, battery, volume | 13 px | offline = 30 % opacity, never grey-out alone |
| Top bar actions | search, bell, sliders | 14 px | accent tint when the panel is open |
| Window title bar | app icon | 15 px | 3D version allowed (it is the only place art appears at that size) |
| Window controls | minimize / maximize / restore / close | 14 px | flat line |
| Context menus | item icon column | 14 px | 14 px gutter, icons optional but the gutter is always reserved |
| Dock | app icon | `--dock-size` 56 px tile, icon 32–36 px | 3D icons here; running app gets a 4 px accent dot under the tile |
| Launcher tiles | app icon | 44 px | 3D |
| Desktop icons | app icon / favicon | 64 px (`--icon-size`), 96 px cell | website shortcuts use the favicon with a letter-tile fallback |
| Search results | result icon | 15 px | flat line |
| Notifications | kind icon | 16 px | success/warning/error/info, colour + shape together |
| Quick settings tiles | wifi, moon, volume, sun | 20 px | tile 44 px, accent when on |
| Files rows | type badge | 16 px | flat, with the 3D badge reserved for the grid view |
| Settings sidebar | section icon | 15 px | flat line |
| Empty states | hero icon | 40 px | 3D, single object, 60 % opacity |
| Boot / lock screen | wordmark | 54 px | the glass "e" mark only |
| Favicon | `favicon/favicon.svg`, `favicon.ico`, `favicon-{16,32}.png` | 16/32 px | must survive 16 px: tile + beam, no detail |
| PWA | `favicon/pwa-192.png`, `pwa-512.png`, `apple-touch-icon.png` | as named | maskable version keeps the object inside the central 80 % circle |

> Shipped as the glass pack: `public/icons/{light,dark}/{app-id}-{16,32,64,128,256}.png`
> plus `public/icons.json`. See [icons.md](icons.md) for the registry and how to add one.
| Social card | `public/og.png` | 1200 × 630 | mark on the left, rest is empty stage; text is drawn by the browser |

---

## 5. White glassmorphism component spec (light mode)

Use these values verbatim; they are the shipped tokens.

```css
/* stage */
--color-bg-primary:   #ffffff;
--color-bg-secondary: #f5f5f5;
--color-bg-tertiary:  #ebebeb;
--color-bg-hover:     #eeeeee;
--color-bg-active:    #e4e4e4;

/* ink */
--color-text-primary:   #111111;
--color-text-secondary: #666666;
--color-text-tertiary:  #8a8a8a;
--color-text-inverse:   #ffffff;

/* one light */
--color-accent:      #0057d9;
--color-accent-2:    #007a99;
--color-on-accent:   #ffffff;
--color-accent-glow: rgba(0,140,255,.28);
--color-accent-soft: rgba(0,87,217,.10);
--color-accent-line: rgba(0,87,217,.40);

/* white glass */
--glass-surface:  rgba(0,0,0,.04);      /* recessed wells            */
--glass-raised:   rgba(255,255,255,.70);/* panels, cards, menus      */
--glass-border:   rgba(0,0,0,.12);      /* every hairline            */
--glass-highlight:rgba(255,255,255,.90);/* top edge specular         */
--glass-blur:     16px;

--shadow-1: 0 1px 2px rgba(15,25,50,.08);
--shadow-2: 0 12px 30px rgba(15,25,50,.12), 0 2px 6px rgba(15,25,50,.06);
--shadow-3: 0 32px 80px rgba(15,25,50,.18), 0 4px 14px rgba(15,25,50,.08);
--glow-sm:  0 0 0 3px var(--color-accent-glow);

--radius-sm: 6px; --radius-md: 10px; --radius-lg: 16px; --radius-xl: 24px;
--radius-window: 12px; --radius-full: 9999px;
--topbar-h: 32px; --dock-size: 56px;

--font-body: 'Inter', system-ui, sans-serif;
--font-display: 'Cormorant Garamond', serif;   /* hero numerals and titles only */
--font-mono: 'JetBrains Mono', ui-monospace, monospace;
--text-2xs: 11px; --text-xs: 12px; --text-sm: 13px; --text-base: 14px;
--text-md: 16px; --text-lg: 20px; --text-xl: 26px; --text-2xl: 36px; --text-3xl: 52px;
```

Component rules — what to render for each:

- **Window** — 12 px radius, `--glass-raised` body over a 16 px blur, 1 px
  `--glass-border`, top-edge `--glass-highlight` line, `--shadow-2`; title bar 34 px
  with 15 px icon + 13 px title + three 24 px control buttons; active window gets
  `--shadow-3` and a 1 px accent-tinted border, inactive drops to 60 % title opacity.
- **Top bar** — 32 px tall, full-width, `rgba(255,255,255,.72)` + blur, hairline
  bottom border, tabular clock in mono.
- **Dock** — floating pill, `--glass-raised`, 16 px radius, `--shadow-2`, 6 px
  padding, 4 px gaps, running dot under the tile, magnify on hover 56 → 68 px.
- **Button** — 28 px (sm 24), 10 px radius, secondary = white glass + hairline,
  primary = solid `--color-accent` with white label, ghost = no border;
  `:active` translateY(1px); focus = `--glow-sm`.
- **Field / input** — 10 px radius, `--glass-surface` well, inner 1 px shadow,
  label 11 px uppercase, letter-spacing .06em.
- **Toggle** — 36 × 20 px track, 16 px knob, off = `#ebebeb` + hairline, on = accent.
- **Slider** — 3 px track, filled portion accent, 14 px knob with `--shadow-1`.
- **Menu / context menu** — `--glass-raised` + blur 20 px, 5 px padding, rows 30 px,
  14 px icon gutter, hover `--color-bg-hover`, danger rows in `--color-error`,
  separators 1 px `--glass-border` at 40 %.
- **Card / list row** — white, hairline, 10 px radius, `--shadow-1`; selected row
  gets a 2 px accent bar on the inline-start edge.
- **Toast / notification** — `--glass-raised`, 10 px radius, 3 px accent bar on the
  inline-start edge, title 13 px / body 12 px, action link in accent.
- **Badge / chip** — 9999 px radius, 11 px uppercase, 1 px hairline, tinted
  background at 10 % of its own colour.
- **Scrollbar** — 8 px, thumb `rgba(0,0,0,.18)`, no track.
- **Empty state** — 40 px 3D hero icon at 60 % opacity, 13 px muted copy.
- **Lock screen** — full-stage blur 24 px + 40 % white veil, 52 px display-serif
  clock, 240 px glass PIN field.

Component prompt template:

> UI component, **{name}**, white glassmorphism desktop OS. Rounded 10 px,
> translucent white surface rgba(255,255,255,.70) over a 16 px backdrop blur,
> 1 px hairline border rgba(0,0,0,.12), bright specular only on the top edge,
> shadow 0 12px 30px rgba(15,25,50,.12), text #111111 / #666666, single accent
> #0057d9, Inter 13 px, dense spacing (8–12 px), no drop shadow stack, no
> coloured glow, no rounded-pill unless specified. Show {states: rest, hover,
> focus, disabled}. Render on #f5f5f5.

---

## 6. Negative prompt (always attach)

```text
no rainbow dispersion, no prism flares, no neon, no cyberpunk, no purple-blue
gradient, no glossy plastic toy look, no claymorphism blobs, no isometric
pixel art, no emoji, no photoreal objects, no text inside the icon unless the
brief says so, no trademark or platform logos (no Apple, Windows, Fedora,
Android marks), no drop shadow on glass, no double border, no more than one
accent colour, no busy background, no bokeh, no reflection on the floor,
no bevel older than 1 px, no stroke thinner than 1.5 px at 24 px,
no icon that needs a label to be understood.
```

---

## 7. Batch templates

**Sheet of 12 system glyphs**

> 24 px grid, 1.75 px stroke, round caps, `currentColor`, 12 glyphs in a 4 × 3
> sheet, each in its own 24 px cell with 2 px padding, identical optical weight,
> subjects: {list}. Flat, no 3D, no shadow, no fill.

**Sheet of app icons (3D)**

> 6 × 4 sheet on `#f5f5f5`, each cell 256 px, object centred at 66 %, identical
> camera (18° elevation, 30° yaw), identical key light, one accent `#0057d9`,
> hairline edges, contact shadow only. Icons: {22 from §3.2} + 2 spares.
> Consistency is graded before beauty.

**Dark-mode variant pass**

> Same geometry, same camera, same set. Change only the stage to `#000000`,
> borders to rgba(255,255,255,.12), highlights to rgba(255,255,255,.16), and the
> accent light to cyan `#00e5ff`. No new shapes, no re-composition.

**Component library sheet**

> One plate per component: {window, top bar, dock, button × 4 variants × 4
> states, input, select, toggle, slider, segmented, menu, context menu, card,
> list row, toast, badge, tab, empty state, lock screen, notification panel,
> quick settings}. Light mode first, then the same plates in dark mode.

---

## 8. Naming, export, acceptance

```
public/favicon/{favicon.svg,favicon.ico,favicon-16.png,favicon-32.png,
                apple-touch-icon.png,pwa-192.png,pwa-512.png}
public/icons.json                  id -> name + path per theme per size, plus _rev
public/icons/{light,dark}/{app-id}-{16,32,64,128,256}.png
public/og.png                      1200 × 630
src/icons/registry.ts              the only reader of the pack
src/components/Icon.tsx            line glyphs, 24 grid, stroke = currentColor
```

Acceptance — all of these are checked by the existing suite or in review:

1. Legible at 16 px: the glyph survives a 16 px render without its detail.
2. One accent only; a new hue is a design-system change, not an icon task.
3. Contrast: label text on any surface ≥ 4.5:1 (`npm test` enforces the tokens).
4. Focus state exists and is not colour-only (`--glow-sm` ring + shape change).
5. Maskable icon survives the circular crop.
6. Dark and light variants are the *same* object, not a re-design.
7. `prefers-reduced-motion`: every hover/press effect has a still equivalent.
8. RTL: no icon carries direction unless it is an arrow; arrows mirror.
9. Original artwork only — no platform marks, no trademark silhouettes.
10. Files land at the paths above, exported at 1× and 2×, no embedded metadata.
