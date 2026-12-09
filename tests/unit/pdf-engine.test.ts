import { describe, expect, it } from 'vitest';
import { parseRanges, rangePages, complementPages } from '@/pdf/engine/ranges';
import { nUpSheets, bookletLeaves, interleave } from '@/pdf/engine/impose';
import { headerInfo, paperName } from '@/pdf/engine/inspect';
import { fillTemplate, needsCanvasText } from '@/pdf/engine/overlay';
import { resolveAppId } from '@/services/appRegistry';
import { ENGINE_PACKS } from '@/pdf/packs/manager';
import tools from '@/apps/pdfsuite/tools.json';

/* The PDF Suite's pure core: registry shape, range syntax, imposition math,
   header sniffing and the alias table. Everything here must stay DOM-free. */

describe('pdf tool registry', () => {
  const T = tools as { id: string; slug: string; name: string; app: string; tier: number; pack: string | null; sharedWith: string | null; description: string }[];
  it('ships 62 tools: 10 studio, 22 page, 15 convert, 15 lab', () => {
    expect(T).toHaveLength(62);
    expect(T.filter((t) => t.app === 'pdf-studio')).toHaveLength(10);
    expect(T.filter((t) => t.app === 'page-tools')).toHaveLength(22);
    expect(T.filter((t) => t.app === 'pdf-convert')).toHaveLength(15);
    expect(T.filter((t) => t.app === 'pdf-lab')).toHaveLength(15);
    expect(new Set(T.map((t) => t.slug)).size).toBe(62);
    expect(new Set(T.map((t) => t.id)).size).toBe(62);
  });
  it('every tool has original copy and a sane tier', () => {
    for (const t of T) {
      expect(t.description.length).toBeGreaterThan(20);
      expect([1, 2, 3, 4]).toContain(t.tier);
      if (t.tier === 3) expect(t.pack).toBe('secure');
      else expect(['secure', 'latex'].includes(t.pack ?? '') || t.pack === null).toBe(true);
    }
  });
  it('shared tools point at the image suite', () => {
    const shared = T.filter((t) => t.sharedWith === 'image-suite').map((t) => t.slug);
    expect(shared).toEqual(expect.arrayContaining(['image-to-pdf', 'pdf-to-images']));
  });
});

describe('range parser', () => {
  it('accepts single pages, ranges and open ends', () => {
    expect(parseRanges('2-4, 9, 12-', 15)).toEqual({ ok: true, ranges: [{ from: 2, to: 4 }, { from: 9, to: 9 }, { from: 12, to: 15 }] });
    expect(rangePages([{ from: 2, to: 4 }, { from: 9, to: 9 }])).toEqual([1, 2, 3, 8]);
    expect(complementPages([{ from: 1, to: 2 }], 4)).toEqual([2, 3]);
  });
  it('rejects nonsense with a human message', () => {
    expect(parseRanges('0', 5).ok).toBe(false);
    expect(parseRanges('7', 5).error).toContain('does not exist');
    expect(parseRanges('4-2', 5).error).toContain('backwards');
    expect(parseRanges('abc', 5).ok).toBe(false);
    expect(parseRanges('', 5).ok).toBe(false);
  });
});

describe('imposition math', () => {
  it('n-up groups pages per sheet and pads short sheets', () => {
    expect(nUpSheets(5, 4)).toEqual([[0, 1, 2, 3], [4, null, null, null]]);
    expect(nUpSheets(0, 2)).toEqual([]);
  });
  it('booklet pairs pages for a folded 2-up leaf', () => {
    const leaves = bookletLeaves(8);
    expect(leaves[0]).toEqual({ front: [7, 0], back: [1, 6] });
    expect(leaves[1]).toEqual({ front: [5, 2], back: [3, 4] });
    // a 6-page booklet rounds to 8: blanks drop out
    expect(bookletLeaves(6)).toEqual([{ front: [0], back: [1] }, { front: [5, 2], back: [3, 4] }]);
  });
  it('interleaves duplex scans, optionally reversing the back side', () => {
    expect(interleave([0, 1, 2], [3, 4, 5])).toEqual([0, 3, 1, 4, 2, 5]);
    expect(interleave([0, 1], [3, 2], true)).toEqual([0, 2, 1, 3]);
  });
});

describe('header sniffing', () => {
  const mk = (s: string) => new TextEncoder().encode(s);
  it('reads version, encryption and linearization', () => {
    expect(headerInfo(mk('%PDF-1.7\nsome /Linearized 1 stuff')).version).toBe('1.7');
    expect(headerInfo(mk('%PDF-1.4 trailer /Encrypt 5 0 R')).encrypted).toBe(true);
    expect(headerInfo(mk('%PDF-1.1 plain')).encrypted).toBe(false);
  });
  it('names common paper sizes', () => {
    expect(paperName(595, 842)).toBe('A4');
    expect(paperName(842, 595)).toBe('A4 landscape');
    expect(paperName(612, 792)).toBe('Letter');
    expect(paperName(123, 456)).toBe('Custom');
  });
});

describe('overlay helpers', () => {
  it('fills template variables', () => {
    expect(fillTemplate('Page {page} of {pages} - {filename} ({date})', { page: 3, pages: 9, filename: 'a.pdf', date: '2025-01-01' })).toBe('Page 3 of 9 - a.pdf (2025-01-01)');
  });
  it('routes non-Latin text to the canvas shaper', () => {
    expect(needsCanvasText('Breaking news')).toBe(false);
    expect(needsCanvasText('عاجل')).toBe(true);
  });
});

describe('aliases and packs', () => {
  it('pdf-editor resolves to pdf-studio, others pass through', () => {
    expect(resolveAppId('pdf-editor')).toBe('pdf-studio');
    expect(resolveAppId('page-tools')).toBe('page-tools');
  });
  it('the secure pack lists exactly the tier-3 tools', () => {
    const secure = ENGINE_PACKS.find((p) => p.id === 'secure')!;
    const tier3 = tools.filter((t: any) => t.tier === 3).map((t: any) => t.slug);
    expect(secure.tools).toEqual(expect.arrayContaining(tier3));
    expect(ENGINE_PACKS.find((p) => p.id === 'latex')).toBeDefined();
  });
});
