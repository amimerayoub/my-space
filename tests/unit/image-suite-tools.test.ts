import { describe, expect, it } from 'vitest';
import { loadSuiteTools, rankSuiteTools, suiteTools } from '@/services/suiteTools';
import { routeDropped } from '@/apps/imagesuite/HubApp';

/* The 99-tool search index: names must cover the spec's example queries and
   the hub's drop-routing must be pure data. */

describe('suite tools index', () => {
  it('ships exactly 99 tools across 4 apps (39/34/17/9 per spec)', async () => {
    const tools = await loadSuiteTools();
    expect(tools).toHaveLength(99);
    expect(tools.filter((t) => t.app === 'photo-studio')).toHaveLength(39);
    expect(tools.filter((t) => t.app === 'convert-lab')).toHaveLength(34);
    expect(tools.filter((t) => t.app === 'frame-studio')).toHaveLength(17);
    expect(tools.filter((t) => t.app === 'image-lab')).toHaveLength(9);
    expect(suiteTools()).toBe(tools);
    const slugs = new Set(tools.map((t) => t.slug));
    expect(slugs.size).toBe(99);
  });

  it('finds the spec example queries', async () => {
    await loadSuiteTools();
    const top = (q: string) => rankSuiteTools(q, suiteTools(), 1)[0];
    expect(top('compress').app).toBe('convert-lab');
    expect(top('jpg to png').slug).toBe('jpg-to-png');
    expect(top('mockup').app).toBe('frame-studio');
    expect(top('palette').app).toBe('image-lab');
    expect(top('favicon').app).toBe('convert-lab');
    expect(top('exif').app).toBe('image-lab');
    expect(rankSuiteTools('nonsense-zzz', suiteTools(), 3)).toEqual([]);
  });

  it('matches without spaces, e.g. "jpgtopng"', async () => {
    await loadSuiteTools();
    expect(rankSuiteTools('jpgtopng', suiteTools(), 1)[0].slug).toBe('jpg-to-png');
  });
});

describe('hub drop routing', () => {
  const img = (name: string, w?: number, h?: number) => ({ name, type: 'image/png', w, h });
  it('routes a single image to Photo Studio', () => {
    expect(routeDropped([img('cat.png')])).toBe('photo-studio');
  });
  it('routes many images to Convert Lab', () => {
    expect(routeDropped([img('a.png'), img('b.png')])).toBe('convert-lab');
  });
  it('routes screenshot-sized images to Frame Studio', () => {
    const shotLike = routeDropped([{ name: 'Screenshot 2026-01.png', type: 'image/png' }]);
    const bySize = routeDropped([{ name: 'table.png', type: 'image/jpeg', w: 2560, h: 1440 }]);
    expect(shotLike).toBe('frame-studio');
    expect(bySize).toBe('frame-studio');
  });
  it('routes pdf to Convert Lab, oddities to Image Lab, nothing to no app', () => {
    expect(routeDropped([{ name: 'spec.pdf', type: 'application/pdf' }])).toBe('convert-lab');
    expect(routeDropped([{ name: 'book.epub', type: '' }])).toBe('image-lab');
    expect(routeDropped([])).toBeNull();
  });
});
