# Adding a theme

A theme pack is **data, not code**: a JSON file that overrides design tokens.
It cannot change layout, and it must not contain colours that break contrast —
`npm test` checks both.

## 1. Copy the template

```bash
cp src/themes/packs/_template.json src/themes/packs/dusk.json
```

```json
{
  "id": "dusk",
  "name": "Dusk",
  "author": "you",
  "version": "1.0.0",
  "description": "Warm charcoal, one amber light.",
  "chrome": "glass",
  "radius": "round",
  "iconSet": "line",
  "tokens": {
    "dark":  { "--color-bg-primary": "#12100f", "--color-accent": "#ffb347" },
    "light": { "--color-bg-primary": "#fbf7f2", "--color-accent": "#b26a00" }
  },
  "wallpaper": { "dark": "linear-gradient(160deg,#12100f,#241d16)", "light": "" }
}
```

| field | meaning |
| --- | --- |
| `chrome` | `glass` keeps translucency and blur; `solid` is opaque, cheaper, and what `prefers-reduced-transparency` falls back to |
| `radius` | `tight` (5 px) or `round` (12 px) — mapped onto the radius scale |
| `iconSet` | reserved; `line` is the only set today |
| `tokens` | per-mode CSS custom-property overrides, applied to `:root` |
| `wallpaper` | any CSS background value; empty string means "keep the gradient default" |

Only override tokens that already exist in `src/styles/tokens.css`
(`tests/unit/themes.test.ts` rejects the rest). Never add a new token from a
pack — add it to `tokens.css` first.

## 2. Register it

`src/themes/index.ts`:

```ts
import dusk from './packs/dusk.json';
export const themePacks: ThemePack[] = [electric, aurora, graphite, dusk];
export const packDefaultLayout: Record<string, 'gnome' | 'macos'> = { /* … */ dusk: 'gnome' };
```

That is the whole integration: Settings → Appearance lists it, the launcher
palette tile offers it, `theme pack dusk` works in the terminal, global search
finds it, and the choice persists with the machine.

## 3. Check it

```bash
npm test            # token names + contrast
npm run dev         # `theme pack dusk` in the terminal, or Settings → Appearance
```

Look at: window chrome against the wallpaper, accent buttons (label contrast is
derived automatically — `--color-on-accent` flips to dark ink on light accents),
focus rings, the dock, and Arabic RTL. If a colour pair is below AA, fix the
pack, not the test.
