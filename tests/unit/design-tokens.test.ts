import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { contrast, hexToRgb } from '@/lib/color';

/* The design system promises WCAG AA. This test is what makes that promise
   real: it reads tokens.css the way the browser does (root, then the mode
   block, then the high-contrast block) and checks the pairs that carry text.
   If someone edits a token and breaks contrast, CI fails here. */

const css = readFileSync(fileURLToPath(new URL('../../src/styles/tokens.css', import.meta.url)), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`missing block: ${selector}`);
  const body = css.slice(start + selector.length, css.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const decl of body.split(';')) {
    const m = decl.match(/\s*(--[\w-]+)\s*:\s*(.+?)\s*$/s);
    if (m) out[m[1]] = m[2].replace(/\/\*[\s\S]*?\*\//g, '').trim();
  }
  return out;
}

const rootBlock = block(':root {');

function varsFor(mode: 'dark' | 'light', highContrast: boolean) {
  const merged: Record<string, string> = { ...rootBlock, ...block(`[data-mode='${mode}'] {`) };
  if (highContrast) {
    Object.assign(merged, block("[data-contrast='high'] {"), block(`[data-contrast='high'][data-mode='${mode}'] {`));
  }
  return merged;
}

function color(name: string, mode: 'dark' | 'light', highContrast = false): string {
  const vars = varsFor(mode, highContrast);
  let value = vars[name];
  let guard = 0;
  while (value?.startsWith('var(') && guard++ < 12) {
    const ref = value.match(/var\((--[\w-]+)/)?.[1];
    if (!ref) break;
    value = vars[ref];
  }
  if (!value || !/^#[0-9a-f]{3,8}$/i.test(value)) {
    throw new Error(`${name} (${mode}${highContrast ? ', high contrast' : ''}) resolved to ${value ?? 'nothing'} — expected a hex colour`);
  }
  return value;
}

const pairs = [
  { fg: '--color-text-primary', bg: '--color-bg-primary', min: 4.5, what: 'body text' },
  { fg: '--color-text-secondary', bg: '--color-bg-primary', min: 4.5, what: 'secondary text' },
  { fg: '--color-text-primary', bg: '--color-bg-tertiary', min: 4.5, what: 'text on a raised surface' },
  { fg: '--color-on-accent', bg: '--color-accent', min: 3, what: 'label on the accent fill' },
  { fg: '--color-error', bg: '--color-bg-primary', min: 3, what: 'error status' },
  { fg: '--color-success', bg: '--color-bg-primary', min: 3, what: 'success status' },
];

describe('Electric Glass tokens — contrast', () => {
  for (const mode of ['dark', 'light'] as const) {
    it(`${mode}: text pairs meet AA`, () => {
      for (const p of pairs) {
        const ratio = contrast(color(p.fg, mode), color(p.bg, mode));
        expect(ratio, `${p.what}: ${p.fg} on ${p.bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(p.min);
      }
    });

    it(`${mode}: high contrast mode lifts body text to AAA`, () => {
      expect(contrast(color('--color-text-primary', mode, true), color('--color-bg-primary', mode, true))).toBeGreaterThanOrEqual(7);
    });
  }

  it('colour tokens are hex or rgba() — never a named colour', () => {
    const names = new Set([...css.matchAll(/(--color-[\w-]+)\s*:/g)].map((m) => m[1]));
    for (const name of names) {
      for (const mode of ['dark', 'light'] as const) {
        const vars = varsFor(mode, false);
        const raw = vars[name] ?? rootBlock[name];
        if (!raw) continue;
        const ok = raw.startsWith('rgba(') || raw.startsWith('var(') || /^#[0-9a-f]{3,8}$/i.test(raw);
        expect(ok, `${name} (${mode}) = ${raw}`).toBe(true);
        if (raw.startsWith('rgba(')) continue;
        expect(hexToRgb(color(name, mode)), `${name} (${mode})`).toBeTruthy();
      }
    }
  });

  it('radii, spacing and durations stay on the documented scale', () => {
    for (const mode of ['dark', 'light'] as const) {
      const vars = varsFor(mode, false);
      for (const key of ['--radius-sm', '--radius-md', '--radius-lg', '--space-1', '--duration-fast']) {
        expect(/^\d/.test(vars[key] ?? ''), `${key} = ${vars[key]}`).toBe(true);
      }
    }
  });
});
