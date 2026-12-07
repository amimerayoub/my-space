# emu-os

Image Suite (collections + Convert Lab / Photo Studio / Image Lab / Frame Studio) is being built in phases.

**Before touching this repo, read `PROJECT_STATE.md` at this root** — it holds the shipped/live-tool inventory, the gate commands, architecture decisions and what's next.

Always keep green: `npm run build` · `npx tsc -b --force` · `npx eslint src tests` · `npx vitest run` · `npx playwright test` (run `npm run build` before Playwright — the suite uses `vite preview`) · `npx size-limit`.
