import { SCHEMA_VERSION, uid, type Doc, type Fill, type GroupLayer, type Layer, type Page, type ShapeLayer, type TextLayer, type ImageLayer, type DocSize } from './types';

/* ---------------------------------------------------------------------------
   Pure document operations. Every function returns a NEW doc/page/layer
   (structural sharing is fine because History diffs snapshots, and the
   renderer rebuilds its display list from identity changes).
 ------------------------------------------------------------------------- */

export function newPage(bg: Fill = { k: 'solid', c: '#ffffff' }): Page {
  return { id: uid('p'), bg, layers: [] };
}

export function createDoc(name: string, size: Partial<DocSize> = {}, kind = 'custom'): Doc {
  const s: DocSize = { w: size.w ?? 1240, h: size.h ?? 1748, unit: size.unit ?? 'px', dpi: size.dpi ?? 300 };
  return {
    id: uid('d'),
    name,
    schemaVersion: SCHEMA_VERSION,
    size: s,
    bleed: { t: 0, r: 0, b: 0, l: 0 },
    pages: [newPage()],
    assets: {},
    fonts: [],
    meta: { created: Date.now(), modified: Date.now(), kind },
  };
}

export function defaultText(partial: Partial<TextLayer> = {}): TextLayer {
  return {
    id: uid('t'), type: 'text', name: 'Text', x: 100, y: 100, w: 400, h: 80,
    rotation: 0, opacity: 1, blend: 'normal', locked: false, hidden: false, fx: [],
    runs: [{ text: 'Double-click to edit', font: 'inter', size: 32, weight: 600, italic: false, underline: false, strike: false, color: '#111111' }],
    align: 'left', lh: 1.25, ls: 0, dir: 'auto', vAlign: 'top', autoFit: false,
    ...partial,
  };
}

export function defaultShape(path: ShapeLayer['path'] = 'rect', partial: Partial<ShapeLayer> = {}): ShapeLayer {
  return {
    id: uid('s'), type: 'shape', name: path, x: 120, y: 120, w: 220, h: 220,
    rotation: 0, opacity: 1, blend: 'normal', locked: false, hidden: false, fx: [],
    path, fill: { k: 'solid', c: '#00e5ff' }, stroke: null, radius: path === 'rect' ? 8 : 0, sides: path === 'star' ? 5 : 6,
    ...partial,
  };
}

export function defaultImage(hash: string, w: number, h: number, partial: Partial<ImageLayer> = {}): ImageLayer {
  return {
    id: uid('i'), type: 'image', name: 'Image', x: 80, y: 80, w, h,
    rotation: 0, opacity: 1, blend: 'normal', locked: false, hidden: false, fx: [],
    hash, fit: 'fill', radius: 0, flipX: false, flipY: false,
    ...partial,
  };
}

export function newGroup(children: Layer[]): GroupLayer {
  const xs = children.map((c) => c.x);
  const ys = children.map((c) => c.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...children.map((c) => c.x + c.w));
  const y1 = Math.max(...children.map((c) => c.y + c.h));
  return {
    id: uid('g'), type: 'group', name: 'Group', x: x0, y: y0, w: x1 - x0, h: y1 - y0,
    rotation: 0, opacity: 1, blend: 'normal', locked: false, hidden: false, fx: [],
    children: children.map((c) => ({ ...c, x: c.x - x0, y: c.y - y0 })),
  };
}

/* ------------------------------- page edits ------------------------------ */

export function mapPage(doc: Doc, pageId: string, fn: (p: Page) => Page): Doc {
  return { ...doc, pages: doc.pages.map((p) => (p.id === pageId ? fn(p) : p)), meta: { ...doc.meta, modified: Date.now() } };
}

export function addLayer(doc: Doc, pageId: string, layer: Layer, at?: number): Doc {
  return mapPage(doc, pageId, (p) => {
    const layers = [...p.layers];
    layers.splice(at ?? layers.length, 0, layer);
    return { ...p, layers };
  });
}

export function updateLayer(doc: Doc, pageId: string, layerId: string, patch: Partial<Layer>): Doc {
  return mapPage(doc, pageId, (p) => ({ ...p, layers: p.layers.map((l) => (l.id === layerId ? ({ ...l, ...patch } as Layer) : l)) }));
}

export function removeLayers(doc: Doc, pageId: string, ids: Set<string>): Doc {
  return mapPage(doc, pageId, (p) => ({ ...p, layers: p.layers.filter((l) => !ids.has(l.id)) }));
}

export function reorderLayer(doc: Doc, pageId: string, id: string, to: number): Doc {
  return mapPage(doc, pageId, (p) => {
    const i = p.layers.findIndex((l) => l.id === id);
    if (i < 0) return p;
    const layers = [...p.layers];
    const [l] = layers.splice(i, 1);
    layers.splice(Math.max(0, Math.min(layers.length, to)), 0, l);
    return { ...p, layers };
  });
}

export function zOrder(doc: Doc, pageId: string, id: string, dir: 'front' | 'back' | 'forward' | 'backward'): Doc {
  return mapPage(doc, pageId, (p) => {
    const i = p.layers.findIndex((l) => l.id === id);
    if (i < 0) return p;
    const layers = [...p.layers];
    const [l] = layers.splice(i, 1);
    const at = dir === 'front' ? layers.length : dir === 'back' ? 0 : dir === 'forward' ? Math.min(layers.length, i + 1) : Math.max(0, i - 1);
    layers.splice(at, 0, l);
    return { ...p, layers };
  });
}

/* ---------------------------- group / ungroup ---------------------------- */

export function groupSelected(doc: Doc, pageId: string, ids: string[]): Doc {
  const p = doc.pages.find((x) => x.id === pageId);
  if (!p || ids.length < 2) return doc;
  const set = new Set(ids);
  const picked = p.layers.filter((l) => set.has(l.id));
  const first = p.layers.findIndex((l) => set.has(l.id));
  const rest = p.layers.filter((l) => !set.has(l.id));
  const g = newGroup(picked);
  const layers = [...rest];
  layers.splice(Math.min(first, layers.length), 0, g);
  return mapPage(doc, pageId, (pp) => ({ ...pp, layers }));
}

export function ungroup(doc: Doc, pageId: string, groupId: string): Doc {
  return mapPage(doc, pageId, (p) => {
    const i = p.layers.findIndex((l) => l.id === groupId && l.type === 'group');
    if (i < 0) return p;
    const g = p.layers[i] as GroupLayer;
    const kids = g.children.map((c) => ({ ...c, x: c.x + g.x, y: c.y + g.y }));
    const layers = [...p.layers.slice(0, i), ...kids, ...p.layers.slice(i + 1)];
    return { ...p, layers };
  });
}

/* --------------------------- align / distribute -------------------------- */

export type AlignKind = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

export function alignLayers(doc: Doc, pageId: string, ids: string[], kind: AlignKind, area: { w: number; h: number }): Doc {
  const p = doc.pages.find((x) => x.id === pageId);
  if (!p) return doc;
  const set = new Set(ids);
  const picked = p.layers.filter((l) => set.has(l.id));
  if (!picked.length) return doc;
  const moves = new Map<string, { x: number; y: number }>();
  for (const l of picked) {
    let x = l.x;
    let y = l.y;
    if (kind === 'left') x = Math.min(...picked.map((q) => q.x));
    if (kind === 'right') x = Math.max(...picked.map((q) => q.x + q.w)) - l.w;
    if (kind === 'hcenter') x = (area.w - l.w) / 2;
    if (kind === 'top') y = Math.min(...picked.map((q) => q.y));
    if (kind === 'bottom') y = Math.max(...picked.map((q) => q.y + q.h)) - l.h;
    if (kind === 'vcenter') y = (area.h - l.h) / 2;
    moves.set(l.id, { x, y });
  }
  return mapPage(doc, pageId, (pp) => ({ ...pp, layers: pp.layers.map((l) => (moves.has(l.id) ? ({ ...l, ...moves.get(l.id)! } as Layer) : l)) }));
}

export function distributeLayers(doc: Doc, pageId: string, ids: string[], axis: 'h' | 'v'): Doc {
  const p = doc.pages.find((x) => x.id === pageId);
  if (!p || ids.length < 3) return doc;
  const set = new Set(ids);
  const picked = p.layers.filter((l) => set.has(l.id)).sort((a, b) => (axis === 'h' ? a.x - b.x : a.y - b.y));
  const first = picked[0];
  const last = picked[picked.length - 1];
  const span = axis === 'h' ? last.x + last.w - first.x : last.y + last.h - first.y;
  const total = picked.reduce((s, l) => s + (axis === 'h' ? l.w : l.h), 0);
  const gap = (span - total) / (picked.length - 1);
  let cur = axis === 'h' ? first.x : first.y;
  const moves = new Map<string, { x: number; y: number }>();
  for (const l of picked) {
    moves.set(l.id, axis === 'h' ? { x: cur, y: l.y } : { x: l.x, y: cur });
    cur += (axis === 'h' ? l.w : l.h) + gap;
  }
  return mapPage(doc, pageId, (pp) => ({ ...pp, layers: pp.layers.map((l) => (moves.has(l.id) ? ({ ...l, ...moves.get(l.id)! } as Layer) : l)) }));
}

/* ------------------------------ pages ops -------------------------------- */

export function insertPage(doc: Doc, at: number, page: Page): Doc {
  const pages = [...doc.pages];
  pages.splice(at, 0, page);
  return { ...doc, pages, meta: { ...doc.meta, modified: Date.now() } };
}

export function duplicatePage(doc: Doc, pageId: string): { doc: Doc; newId: string } {
  const i = doc.pages.findIndex((p) => p.id === pageId);
  const src = doc.pages[i];
  const copy: Page = JSON.parse(JSON.stringify(src));
  copy.id = uid('p');
  const reId = (l: Layer): void => {
    l.id = uid(l.type[0]);
    if (l.type === 'group') l.children.forEach(reId);
  };
  copy.layers.forEach(reId);
  const pages = [...doc.pages];
  pages.splice(i + 1, 0, copy);
  return { doc: { ...doc, pages }, newId: copy.id };
}

export function deletePage(doc: Doc, pageId: string): Doc {
  if (doc.pages.length <= 1) return doc;
  return { ...doc, pages: doc.pages.filter((p) => p.id !== pageId) };
}

export function movePage(doc: Doc, from: number, to: number): Doc {
  const pages = [...doc.pages];
  const [p] = pages.splice(from, 1);
  pages.splice(Math.max(0, Math.min(pages.length, to)), 0, p);
  return { ...doc, pages };
}

/* ------------------------------- guides ---------------------------------- */

export function addGuide(doc: Doc, pageId: string, axis: 'h' | 'v', pos: number): Doc {
  return mapPage(doc, pageId, (p) => ({ ...p, guides: [...(p.guides ?? []), { axis, pos: Math.round(pos) }] }));
}

export function setGuide(doc: Doc, pageId: string, index: number, pos: number): Doc {
  return mapPage(doc, pageId, (p) => {
    const g = p.guides ?? [];
    if (index < 0 || index >= g.length) return p;
    return { ...p, guides: g.map((x, i) => (i === index ? { ...x, pos: Math.round(pos) } : x)) };
  });
}

export function removeGuide(doc: Doc, pageId: string, index: number): Doc {
  return mapPage(doc, pageId, (p) => ({ ...p, guides: (p.guides ?? []).filter((_, i) => i !== index) }));
}

/** Topmost guide (h or v) within tol px of a doc point, in z-iteration order. */
export function guideAt(page: Page, x: number, y: number, tol: number): { axis: 'h' | 'v'; idx: number; pos: number } | null {
  const g = page.guides ?? [];
  let best: { axis: 'h' | 'v'; idx: number; pos: number; d: number } | null = null;
  for (let i = 0; i < g.length; i++) {
    const gu = g[i]!;
    const d = Math.abs((gu.axis === 'h' ? y : x) - gu.pos);
    if (d <= tol && (!best || d < best.d)) best = { axis: gu.axis, idx: i, pos: gu.pos, d };
  }
  return best;
}

/* ------------------------------ serialization ---------------------------- */

export function serializeDoc(doc: Doc): string {
  return JSON.stringify(doc);
}

/** Validate + migrate an unknown JSON blob into a v1 doc. Throws on junk. */
export function migrate(input: unknown): Doc {
  if (!input || typeof input !== 'object') throw new Error('not a document');
  const d = input as Doc;
  if (!Array.isArray(d.pages) || !d.pages.length || !d.size) throw new Error('not an emu Studio document');
  const v = d.schemaVersion ?? 0;
  const out: Doc = {
    ...d,
    schemaVersion: SCHEMA_VERSION,
    bleed: d.bleed ?? { t: 0, r: 0, b: 0, l: 0 },
    assets: d.assets ?? {},
    fonts: d.fonts ?? [],
    meta: d.meta ?? { created: Date.now(), modified: Date.now() },
  };
  if (v < 1) {
    // future migrations chain here; v0 (hand-written json) gets defaults
    for (const p of out.pages) {
      p.id = p.id || uid('p');
      p.bg = p.bg ?? { k: 'solid', c: '#ffffff' };
      p.layers = (p.layers ?? []).map(migrateLayer);
    }
  }
  return out;
}

function migrateLayer(l: Layer): Layer {
  l.fx = l.fx ?? [];
  l.blend = l.blend ?? 'normal';
  l.opacity = l.opacity ?? 1;
  if (l.type === 'group') l.children = l.children.map(migrateLayer);
  return l;
}

/** Walk all layers (flattened, depth-first, z-order). */
export function* walkLayers(layers: Layer[]): Generator<Layer> {
  for (const l of layers) {
    yield l;
    if (l.type === 'group') yield* walkLayers(l.children);
  }
}
