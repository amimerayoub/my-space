import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { getPack, themePacks } from '@/themes';

const dir = fileURLToPath(new URL('../../src/themes/packs', import.meta.url));

describe('theme packs', () => {
  it('every pack file is registered', () => {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    expect(themePacks.map((p) => p.id).sort()).toEqual(files);
  });

  it('packs only override tokens that exist in the design system', () => {
    const tokens = readFileSync(fileURLToPath(new URL('../../src/styles/tokens.css', import.meta.url)), 'utf8');
    const allowed = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const pack = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
      for (const mode of ['dark', 'light']) {
        for (const key of Object.keys(pack.tokens?.[mode] ?? {})) {
          expect(allowed.has(key), `${file} ${mode} ${key}`).toBe(true);
        }
      }
    }
  });

  it('unknown ids fall back to the default pack', () => {
    expect(getPack('definitely-not-a-theme').id).toBe(themePacks[0].id);
  });
});
