import { describe, expect, it } from 'vitest';
import { applyPatches, History, invertPatches, type PatchOp } from '../../src/studio/model/patch';
import { addLayer, alignLayers, createDoc, defaultShape, defaultText, distributeLayers, groupSelected, migrate, newGroup, newPage, ungroup, zOrder } from '../../src/studio/model/doc';
import { fromPx, printMm, rasterPx, toPx } from '../../src/studio/model/units';
import { layoutText, registerFontFamily, textDir } from '../../src/studio/render/textlayout';
import { hitTest, resizeBox, rotateAngle, selectionBox, snapBox } from '../../src/studio/edit/geometry';

describe('patch undo', () => {
  it('round-trips set/del/add through apply + invert', () => {
    const before = { a: 1, arr: [1, 2, 3], obj: { x: 1 } };
    const after = { a: 2, arr: [1, 5], obj: { x: 1 }, added: true };
    const h = new History();
    h.commit('t', before, after);
    const r = h.undo(after)!;
    expect(r.next).toEqual(before);
    const r2 = h.redo(before)!;
    expect(r2.next).toEqual(after);
  });

  it('batches a gesture into one step', () => {
    const h = new History();
    let doc = { v: 0 };
    h.begin('drag', doc);
    for (let i = 1; i <= 20; i++) doc = { v: i };
    h.end(doc);
    expect(h.depth).toBe(1);
    expect(h.undo(doc)!.next).toEqual({ v: 0 });
  });

  it('caps history and clears redo on new commits', () => {
    const h = new History(3);
    let doc = { v: 0 };
    for (let i = 1; i <= 5; i++) {
      const next = { v: i };
      h.commit('c', doc, next);
      doc = next;
    }
    expect(h.depth).toBe(3);
    expect(h.canRedo).toBe(false);
  });

  it('add op keeps array order', () => {
    const before = { l: ['a', 'b'] };
    const after = { l: ['a', 'x', 'b'] };
    const ops: PatchOp[] = [{ p: ['l', 1], op: 'add', v: 'x', len: 3 }];
    expect(applyPatches(before, ops)).toEqual(after);
    expect(applyPatches(after, invertPatches(before, ops))).toEqual(before);
  });
});

describe('units', () => {
  it('converts px <-> in/mm at 96 dpi', () => {
    expect(toPx(1, 'in')).toBe(96);
    expect(fromPx(96, 'in')).toBe(1);
    expect(Math.round(toPx(25.4, 'mm'))).toBe(96);
  });
  it('physical size is dpi-independent; raster scales', () => {
    const mm = printMm({ w: 960, h: 480, unit: 'px', dpi: 300 });
    expect(Math.round(mm.w)).toBe(254); // 960px = 10in
    expect(rasterPx(960, 300)).toBe(3000);
  });
});

describe('doc operations', () => {
  const doc0 = createDoc('t', { w: 100, h: 100 });
  const page = doc0.pages[0]!;

  it('add / z-order', () => {
    let d = addLayer(doc0, page.id, defaultText({ id: 'a' }));
    d = addLayer(d, page.id, defaultShape('rect', { id: 'b' }));
    d = zOrder(d, page.id, 'a', 'front');
    expect(d.pages[0]!.layers.map((l) => l.id)).toEqual(['b', 'a']);
    d = zOrder(d, page.id, 'a', 'back');
    expect(d.pages[0]!.layers.map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('group keeps absolute positions on ungroup', () => {
    let d = addLayer(doc0, page.id, defaultText({ id: 'a', x: 10, y: 10, w: 20, h: 20 }));
    d = addLayer(d, page.id, defaultShape('rect', { id: 'b', x: 50, y: 40, w: 30, h: 30 }));
    d = groupSelected(d, page.id, ['a', 'b']);
    const g = d.pages[0]!.layers[0]!;
    expect(g.type).toBe('group');
    d = ungroup(d, page.id, g.id);
    expect(d.pages[0]!.layers.map((l) => l.id).sort()).toEqual(['a', 'b']);
    const a = d.pages[0]!.layers.find((l) => l.id === 'a')!;
    expect([a.x, a.y]).toEqual([10, 10]);
  });

  it('align centers and distributes gaps', () => {
    let d = doc0;
    d = addLayer(d, page.id, defaultText({ id: 'a', x: 0, y: 0, w: 10, h: 10 }));
    d = addLayer(d, page.id, defaultText({ id: 'b', x: 40, y: 0, w: 10, h: 10 }));
    d = addLayer(d, page.id, defaultText({ id: 'c', x: 50, y: 0, w: 10, h: 10 }));
    d = alignLayers(d, page.id, ['a', 'b', 'c'], 'hcenter', { w: 100, h: 100 });
    for (const l of d.pages[0]!.layers) expect(l.x).toBe(45);
    d = addLayer(doc0, page.id, defaultText({ id: 'x', x: 0, y: 0, w: 10, h: 10 }));
    d = addLayer(d, page.id, defaultText({ id: 'y', x: 45, y: 0, w: 10, h: 10 }));
    d = addLayer(d, page.id, defaultText({ id: 'z', x: 90, y: 0, w: 10, h: 10 }));
    d = distributeLayers(d, page.id, ['x', 'y', 'z'], 'h');
    expect(d.pages[0]!.layers.map((l) => l.x)).toEqual([0, 45, 90]); // equal 35px gaps
  });

  it('newGroup bounds children', () => {
    const g = newGroup([defaultText({ id: 'a', x: 10, y: 10, w: 20, h: 5 }), defaultShape('rect', { id: 'b', x: 0, y: 0, w: 5, h: 5 })]);
    expect([g.x, g.y, g.w, g.h]).toEqual([0, 0, 30, 15]);
    expect(g.children.map((c) => [c.x, c.y])).toEqual([[10, 10], [0, 0]]);
  });
});

describe('migration', () => {
  it('fills defaults for hand-written v0 docs and rejects junk', () => {
    const d = migrate({ name: 'old', size: { w: 10, h: 10, unit: 'px', dpi: 72 }, pages: [{ layers: [{ id: 'a', type: 'shape', path: 'rect', x: 0, y: 0, w: 1, h: 1 }] }] });
    expect(d.schemaVersion).toBe(1);
    expect(d.pages[0]!.bg).toEqual({ k: 'solid', c: '#ffffff' });
    expect((d.pages[0]!.layers[0] as { fx?: unknown }).fx).toEqual([]);
    expect(() => migrate({ nope: 1 })).toThrow();
    expect(() => migrate(null)).toThrow();
  });
});

describe('text layout', () => {
  registerFontFamily('inter', 'Inter');
  const layer = () =>
    defaultText({
      w: 200,
      h: 100,
      runs: [{ text: 'alpha beta gamma delta epsilon zeta eta', font: 'inter', size: 20, weight: 400, italic: false, underline: false, strike: false, color: '#000' }],
    });

  it('wraps into multiple lines inside the box', () => {
    const lay = layoutText(layer(), 120);
    expect(lay.lines.length).toBeGreaterThan(2);
    for (const l of lay.lines) expect(l.w).toBeLessThanOrEqual(121);
  });

  it('caches by style hash', () => {
    const a = layoutText(layer(), 150);
    const b = layoutText(layer(), 150);
    expect(a).toBe(b);
  });

  it('detects Arabic as rtl and keeps shaping text intact', () => {
    const l = layer();
    l.runs[0]!.text = 'مرحبا بالعالم';
    expect(textDir(l)).toBe('rtl');
    const lay = layoutText(l, 200);
    expect(lay.dir).toBe('rtl');
    expect(lay.lines.flatMap((x) => x.frags.map((f) => f.text)).join(' ')).toContain('مرحبا');
  });
});

describe('selection geometry', () => {
  const pg = newPage();
  pg.layers = [defaultShape('rect', { id: 'r', x: 10, y: 10, w: 50, h: 50 }), defaultText({ id: 't', x: 100, y: 100, w: 40, h: 20 })];

  it('hitTest picks the topmost and respects locks', () => {
    expect(hitTest(pg, 20, 20)!.l.id).toBe('r');
    pg.layers[0]!.locked = true;
    expect(hitTest(pg, 20, 20)).toBeNull();
    pg.layers[0]!.locked = false;
  });

  it('rotated layer still hits at center', () => {
    pg.layers[0]!.rotation = 45;
    expect(hitTest(pg, 35, 35)!.l.id).toBe('r');
    pg.layers[0]!.rotation = 0;
  });

  it('resize keeps the anchor edge', () => {
    const b = resizeBox({ x: 10, y: 10, w: 50, h: 50 }, 'se', 20, -10, false);
    expect(b).toEqual({ x: 10, y: 10, w: 70, h: 40 });
    const n = resizeBox({ x: 10, y: 10, w: 50, h: 50 }, 'nw', 5, 5, false);
    expect([n.x, n.y, n.w, n.h]).toEqual([15, 15, 45, 45]);
  });

  it('rotation snaps to 15 degrees', () => {
    expect(rotateAngle(0, 0, 10, 0, true)).toBe(90);
    expect(rotateAngle(0, 0, 10, 2, false)).toBeGreaterThan(90);
  });

  it('snap pulls to page center and stops when disabled', () => {
    const r = snapBox({ x: 96, y: 4, w: 10, h: 10 }, { page: { w: 200, h: 200 }, others: [], guides: [[], []], tol: 6, disabled: false });
    expect(r.x).toBe(95);
    expect(r.y).toBe(0);
    const off = snapBox({ x: 96, y: 4, w: 10, h: 10 }, { page: { w: 200, h: 200 }, others: [], guides: [[], []], tol: 6, disabled: true });
    expect([off.x, off.y]).toEqual([96, 4]);
  });

  it('selection box unions rotated layers', () => {
    const b = selectionBox([{ ...defaultShape('rect', { x: 0, y: 0, w: 10, h: 10 }), rotation: 90 }])!;
    expect(b.w).toBeCloseTo(10, 0);
    expect(b.h).toBeCloseTo(10, 0);
  });
});

/* ---------------------------- phase 2: templates --------------------------- */

describe('templates', () => {
  it('every template builds a valid, migratable doc with layers', async () => {
    const { TEMPLATES, docFromTemplate } = await import('@/studio/model/templates');
    const { migrate } = await import('@/studio/model/doc');
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(6);
    for (const tpl of TEMPLATES) {
      const doc = docFromTemplate(tpl.id, 'x');
      expect(doc.pages[0]!.layers.length, tpl.id).toBeGreaterThan(1);
      const back = migrate(JSON.parse(JSON.stringify(doc)));
      expect(back.pages[0]!.layers.length).toBe(doc.pages[0]!.layers.length);
      expect(doc.size.w).toBeGreaterThan(0);
      expect(doc.size.h).toBeGreaterThan(0);
      expect(doc.meta.kind).toBe(tpl.kind);
      for (const l of doc.pages[0]!.layers) {
        expect(l.w, `${tpl.id} layer w`).toBeGreaterThan(0);
        expect(l.h, `${tpl.id} layer h`).toBeGreaterThan(0);
        expect(Number.isFinite(l.x + l.y)).toBe(true);
      }
    }
  });
  it('unknown template id degrades to a blank doc', async () => {
    const { docFromTemplate } = await import('@/studio/model/templates');
    const doc = docFromTemplate('nope', 'x');
    expect(doc.pages[0]!.layers).toHaveLength(0);
    expect(doc.meta.kind).toBe('custom');
  });
});

/* ----------------------------- phase 3: guides ----------------------------- */

describe('guides', () => {
  it('add / move / delete roundtrip and guideAt proximity pick', async () => {
    const { createDoc, newPage, insertPage, addGuide, setGuide, removeGuide } = await import('@/studio/model/doc');
    const { guideAt } = await import('@/studio/model/doc');
    let doc = createDoc('g');
    doc = addGuide(doc, doc.pages[0]!.id, 'v', 120);
    doc = addGuide(doc, doc.pages[0]!.id, 'h', 340.6);
    expect(doc.pages[0]!.guides).toEqual([{ axis: 'v', pos: 120 }, { axis: 'h', pos: 341 }]);
    doc = setGuide(doc, doc.pages[0]!.id, 1, 360);
    expect(doc.pages[0]!.guides![1]!.pos).toBe(360);
    doc = setGuide(doc, doc.pages[0]!.id, 9, 0); // out of range: no-op
    expect(doc.pages[0]!.guides).toHaveLength(2);
    const page = doc.pages[0]!;
    expect(guideAt(page, 121, 0, 6)).toMatchObject({ axis: 'v', idx: 0 });
    expect(guideAt(page, 0, 362, 6)).toMatchObject({ axis: 'h', idx: 1 });
    expect(guideAt(page, 0, 12, 6)).toBeNull();
    doc = removeGuide(doc, doc.pages[0]!.id, 0);
    expect(doc.pages[0]!.guides).toHaveLength(1);
    void newPage;
    void insertPage;
  });
  it('snapBox honors custom guides', async () => {
    const { snapBox } = await import('@/studio/edit/geometry');
    const r = snapBox(
      { x: 114, y: 50, w: 10, h: 10 },
      { page: { w: 500, h: 500 }, others: [], guides: [[120], []], tol: 8, disabled: false },
    );
    expect(r.x).toBe(115); // guide wins against the CLOSEST feature: midpoint 119 -> rides 120
    expect(r.guides.some((g) => g.axis === 'v' && g.pos === 120)).toBe(true);
  });
});

/* ----------------------------- phase 4: crop ------------------------------ */

describe('srcCrop', () => {
  it('clamps insets and keeps a usable rect', async () => {
    const { srcCrop } = await import('@/studio/render/renderer');
    expect(srcCrop(200, 100)).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(srcCrop(200, 100, { l: 0.25, t: 0, r: 0.25, b: 0.5 })).toEqual({ x: 50, y: 0, w: 100, h: 50 });
    const c = srcCrop(100, 100, { l: 0.95, t: -1, r: 0, b: 2 });
    expect(c.x).toBe(90); // clamped to 0.9
    expect(c.y).toBe(0); // clamped to 0
    expect(c.w).toBeGreaterThanOrEqual(1);
    expect(c.h).toBeGreaterThanOrEqual(1);
  });
});


/* --------------------------- phase 11: multi-run --------------------------- */

describe('multi-run text', () => {
  it('styleRange splits, styles and merges runs back cleanly', async () => {
    const { styleRange, mergeRuns, flattenRuns } = await import('@/studio/model/text');
    const run = (text: string, over: object = {}): any => ({ text, font: 'inter', size: 20, weight: 400, italic: false, underline: false, strike: false, color: '#000', ...over });
    let runs = [run('Hello brave world')];
    runs = styleRange(runs, 6, 11, { weight: 800 });
    expect(flattenRuns(runs)).toBe('Hello brave world');
    expect(runs.length).toBe(3);
    expect(runs[1]).toMatchObject({ text: 'brave', weight: 800 });
    // styling the same span again with the same style must NOT grow the run list
    runs = styleRange(runs, 6, 11, { weight: 800 });
    expect(runs.length).toBe(3);
    // styling a span that bridges a boundary re-splits correctly
    runs = styleRange(runs, 9, 13, { color: '#f00' });
    expect(flattenRuns(runs)).toBe('Hello brave world');
    const red = runs.filter((r: any) => r.color === '#f00').map((r: any) => r.text).join('');
    expect(red).toBe('ve w'); // absolute offsets 9..13 in 'Hello brave world'
    expect(mergeRuns([run('ab', { size: 9 }), run('c', { size: 9 })])).toHaveLength(1);
  });

  it('layout measures and fragments per run style', async () => {
    const { layoutText } = await import('@/studio/render/textlayout');
    const { defaultText } = await import('@/studio/model/doc');
    const l = defaultText({ id: 'x' });
    l.runs = [
      { text: 'thin ', font: 'inter', size: 20, weight: 400, italic: false, underline: false, strike: false, color: '#000' },
      { text: 'HUGE', font: 'inter', size: 40, weight: 800, italic: false, underline: false, strike: false, color: '#00e5ff' },
    ];
    l.w = 400;
    const lay = layoutText(l, 400);
    expect(lay.dir).toBe('ltr');
    const frags = lay.lines[0]!.frags;
    expect(frags.length).toBe(2);
    expect(frags.map((f) => f.text).join('')).toBe('thin HUGE');
    expect(frags[1]!.w).toBeGreaterThan(frags[0]!.w); // 40px bold beats 20px regular in width
  });
});

/* ---------------------------- phase 14: themes ---------------------------- */

describe('themes', () => {
  const run = (text: string, size: number): any => ({ text, font: 'inter', size, weight: 700, italic: false, underline: false, strike: false, color: '#111111' });
  it('applies idempotently, recolors headings and body', async () => {
    const { applyTheme, isThemeDeco } = await import('@/studio/model/themes');
    const { createDoc, defaultText } = await import('@/studio/model/doc');
    const doc = createDoc('t', {}, 'blank');
    const pg = doc.pages[0]!;
    pg.layers = [defaultText({ id: 'h', runs: [run('Title', 40)] }), defaultText({ id: 'b', runs: [run('small', 12)] }), defaultText({ id: 'm', runs: [run('body', 20)] })];
    const once = applyTheme(doc, pg.id, 'midnight');
    const twice = applyTheme(once, pg.id, 'midnight');
    const l1 = once.pages[0]!.layers;
    const l2 = twice.pages[0]!.layers;
    expect(l2).toHaveLength(l1.length); // second apply swaps deco, never stacks
    expect(l1.filter(isThemeDeco).length).toBeGreaterThan(0);
    const get = (ls: typeof l1, id: string): any => ls.find((l) => l.id === id);
    expect(get(l1, 'h').runs[0].color).toBe('#00e5ff'); // >=28 -> accent
    expect(get(l1, 'b').runs[0].color).toBe('#9aa1af'); // <16 -> sub
    expect(get(l1, 'm').runs[0].color).toBe('#e8eaf0'); // body -> ink
    expect(twice.pages[0]!.bg).toEqual({ k: 'solid', c: '#0b0e14' });
    expect(get(l2, 'h').runs[0].text).toBe('Title'); // content untouched
  });
});
