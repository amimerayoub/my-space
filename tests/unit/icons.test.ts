import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import pack from '../../public/icons.json';
import { getIconSrcSet, getIconUrl, hasIcon, iconIds } from '@/icons/registry';
import { appRegistry } from '@/apps';
import { tools } from '@/services/tools';

/* The pack is data; the registry is the only code allowed to turn an app id
   into a file. These tests keep the two honest with each other. */

type Entry = { name: string; light: Record<string, string>; dark: Record<string, string> };
const entries = pack as unknown as { _rev: string } & Record<string, Entry>;

const sizesOf = (e: Entry, set: 'light' | 'dark') => Object.keys(e[set]).map(Number).sort((a, b) => a - b);

describe('icons.json', () => {
  it('carries a revision for cache busting', () => {
    expect(entries._rev).toMatch(/^\d+$/);
  });

  it('gives every id both sets and the same sizes in each', () => {
    for (const [id, entry] of Object.entries(entries)) {
      if (id.startsWith('_')) continue;
      expect(sizesOf(entry, 'light'), id).toEqual(sizesOf(entry, 'dark'));
      expect(sizesOf(entry, 'light'), id).toEqual([16, 32, 64, 128, 256]);
    }
  });

  it('ships the files it promises', () => {
    for (const [id, entry] of Object.entries(entries)) {
      if (id.startsWith('_')) continue;
      for (const set of ['light', 'dark'] as const) {
        for (const path of Object.values(entry[set])) {
          expect(existsSync(resolve('public', path)), `${id}/${set}/${path}`).toBe(true);
        }
      }
    }
  });
});

describe('getIconUrl', () => {
  it('picks the smallest file that covers slot × dpr', () => {
    // 64 px at 2x needs 128.
    expect(getIconUrl('browser', 'dark', 64, 2)).toMatch(/^\/icons\/dark\/browser-128\.png\?v=/);
    // 44 px at 1x is covered by 64.
    expect(getIconUrl('browser', 'dark', 44, 1)).toMatch(/browser-64\.png/);
    // 44 px at 3x = 132 → the next size up, never 128.
    expect(getIconUrl('browser', 'dark', 44, 3)).toMatch(/browser-256\.png/);
  });

  it('never upscales: a request beyond the pack returns the largest file', () => {
    expect(getIconUrl('files', 'light', 512, 2)).toMatch(/files-256\.png/);
  });

  it('follows the theme for normal slots', () => {
    expect(getIconUrl('notes', 'light', 56, 1)).toMatch(/^\/icons\/light\//);
    expect(getIconUrl('notes', 'dark', 56, 1)).toMatch(/^\/icons\/dark\//);
  });

  it('uses the white set for tiny chrome slots in both themes', () => {
    // smoked glass at 16 px on black is unreadable; the pack README says the same
    expect(getIconUrl('terminal', 'dark', 16, 1)).toMatch(/^\/icons\/light\/terminal-16\.png/);
    expect(getIconUrl('terminal', 'dark', 24, 2)).toMatch(/^\/icons\/light\/terminal-64\.png/);
  });

  it('returns null for an unknown id instead of a broken path', () => {
    expect(getIconUrl('does-not-exist', 'dark', 64, 1)).toBeNull();
    expect(hasIcon('does-not-exist')).toBe(false);
  });

  it('dedupes the srcset when two densities land on one file', () => {
    const set = getIconSrcSet('browser', 'dark', 16);
    expect(set.split(', ').length).toBeLessThanOrEqual(3);
    expect(set).toContain('1x');
  });
});

describe('registry coverage', () => {
  it('knows every id in the pack', () => {
    const fromPack = Object.keys(entries).filter((k) => !k.startsWith('_'));
    expect(iconIds().sort()).toEqual(fromPack.sort());
  });

  it('resolves an artwork id for every app', () => {
    for (const app of Object.values(appRegistry)) {
      const id = app.iconId ?? app.id;
      expect(hasIcon(id), `${app.id} → ${id}`).toBe(true);
    }
  });

  it('resolves an artwork id for every tool', () => {
    for (const tool of tools) {
      const id = tool.iconId ?? tool.appId;
      expect(id, tool.id).toBeTruthy();
      expect(hasIcon(id!), `${tool.id} → ${id}`).toBe(true);
    }
  });
});
