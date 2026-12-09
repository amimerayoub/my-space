import { describe, expect, it } from 'vitest';
import { loadSuiteTools, rankSuiteTools, suiteTools } from '@/services/suiteTools';
import { routeDropped } from '@/apps/imagesuite/HubApp';

/* The merged search index: every collection's tools, deduped by slug.
   The image suite stays at its pinned 99; the PDF suite adds 62, of which
   two slugs (image-to-pdf, pdf-to-images) exist in both lists and merge
   into one row carrying both collections. */

describe('suite tools index', () => {
  it('ships 99 image tools + 62 pdf tools, merged to 159 unique rows', async () => {
    const tools = await loadSuiteTools();
    const img = tools.filter((t) => t.collections?.includes('image-suite'));
    const pdf = tools.filter((t) => t.collections?.includes('pdf-suite'));
    expect(img).toHaveLength(99);
    expect(pdf).toHaveLength(62);
    expect(tools).toHaveLength(159); // 99 + 62 - 2 shared
    expect(img.filter((t) => t.app === 'photo-studio')).toHaveLength(39);
    expect(img.filter((t) => t.app === 'convert-lab')).toHaveLength(34);
    expect(img.filter((t) => t.app === 'frame-studio')).toHaveLength(17);
    expect(img.filter((t) => t.app === 'image-lab')).toHaveLength(9);
    expect(pdf.filter((t) => t.app === 'pdf-studio')).toHaveLength(10);
    expect(pdf.filter((t) => t.app === 'page-tools')).toHaveLength(22);
    expect(pdf.filter((t) => t.app === 'pdf-lab')).toHaveLength(15);
    // 15 pdf-convert rows in its registry, 2 of them merged into convert-lab apps
    expect((await import('@/apps/pdfsuite/tools.json')).default.filter((t: any) => t.app === 'pdf-convert')).toHaveLength(15);
    expect(suiteTools()).toBe(tools);
    const slugs = new Set(tools.map((t) => t.slug));
    expect(slugs.size).toBe(159);
    const shared = tools.filter((t) => (t.collections?.length ?? 0) > 1);
    expect(shared.map((t) => t.slug).sort()).toEqual(['image-to-pdf', 'pdf-to-images']);
  });

  it('finds the spec example queries', async () => {
    await loadSuiteTools();
    const top = (q: string) => rankSuiteTools(q, suiteTools(), 1)[0];
    // 'compress' now matches Compress PDF (prefix) harder than Image Compressor
    // (substring): both must stay reachable, the image one in the top 3.
    const compressTop = rankSuiteTools('compress', suiteTools(), 3).map((x) => x.slug);
    expect(compressTop).toContain('image-compress');
    expect(compressTop).toContain('compress-pdf');
    expect(top('jpg to png').slug).toBe('jpg-to-png');
    expect(top('mockup').app).toBe('frame-studio');
    expect(top('palette').app).toBe('image-lab');
    expect(top('favicon').app).toBe('convert-lab');
    expect(top('exif').app).toBe('image-lab');
    expect(rankSuiteTools('nonsense-zzz', suiteTools(), 3)).toEqual([]);
    // the PDF suite joins search without displacing the image results
    expect(top('merge').app).toBe('page-tools');
    expect(top('merge').slug).toBe('merge-pdf');
    expect(top('bates').app).toBe('page-tools');
    expect(top('unlock').app).toBe('pdf-lab');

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
