# Adding a tool

A **tool** is a named capability in `src/services/tools.ts`. It shows up in
global search (`tool:` prefix), in the launcher's tool row and in
Settings → Tools, with its own permission note. A tool either links out, embeds
a third-party page, or launches one of our own apps.

```ts
export const tools: ToolEntry[] = [
  // …
  {
    id: 'exif',
    name: 'EXIF viewer',
    description: 'Read camera metadata out of a JPEG without uploading it.',
    icon: 'camera',
    category: 'image',
    mode: 'native',
    appId: 'exif',          // must exist in src/apps/index.ts
    note: 'Parses the file in this tab with no network access.',
  },
];
```

| field | notes |
| --- | --- |
| `mode: 'native'` | needs `appId`, and the app must be registered — `tests/unit/tools.test.ts` fails if it is not |
| `mode: 'external'` | needs `url`; opens in a new tab. Set `thirdParty: true` so the UI can warn before a file leaves the device |
| `mode: 'embedded'` | needs `url`; rendered inside the Browser app's frame. The target must not send `X-Frame-Options`/`frame-ancestors` |
| `category` | `security` · `pdf` · `image` · `text` · `dev` — used for grouping |
| `note` | one sentence about what happens to the user's data. Write it; it is the honest part |

## Rules

1. **A tool is data, never logic.** Anything with behaviour belongs in an app
   (see `docs/ADDING_AN_APP.md`) and is pointed at with `appId`.
2. **Prefer native.** If the work can be done with a Web API or a small
   dependency (pdf-lib, SubtleCrypto, canvas), do it on-device: that is the
   promise this machine makes.
3. **Third-party needs consent.** `thirdParty: true` renders a visible warning
   and the file is never attached without a click.
4. Keep ids stable — they are stored in search history and desktop shortcuts.

## Check it

```bash
npm run typecheck && npm test
```

Then in the browser: `Ctrl/⌘+K` → `tool:exif`, and open it from Settings →
Tools. A native tool must launch its app in a normal window, and the window must
survive a reload.
