import type { Doc, Fill, GroupLayer, ImageLayer, Layer, Page, ShapeLayer, TextLayer } from '../model/types';
import { layoutText, fontFamilyStack } from '../render/textlayout';
import { srcCrop } from '../render/renderer';
import { getAssetBlob, getAssetRef } from '../model/assets';

/* ---------------------------------------------------------------------------
   SVG export: shapes become true vector paths, text stays selectable text
   (with the family stack referenced, not outlined - honest trade-off for
   logos meant to be re-edited elsewhere), images embed as data URIs with
   their adjustment stack ported to SVG filters. One <g> per layer keeps the
   output inspectable.
 ------------------------------------------------------------------------- */

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function shapeD(s: ShapeLayer): string {
  const { w, h } = s;
  const n = Math.max(3, s.sides);
  const pts: [number, number][] = [];
  switch (s.path) {
    case 'ellipse':
      return `M ${w / 2} 0 A ${w / 2} ${h / 2} 0 1 0 ${w / 2} ${h} A ${w / 2} ${h / 2} 0 1 0 ${w / 2} 0 Z`;
    case 'triangle':
      return `M ${w / 2} 0 L ${w} ${h} L 0 ${h} Z`;
    case 'diamond':
      return `M ${w / 2} 0 L ${w} ${h / 2} L ${w / 2} ${h} L 0 ${h / 2} Z`;
    case 'line':
      return `M 0 ${h / 2} L ${w} ${h / 2}`;
    case 'arrow': {
      const a = s.stroke?.w ? s.stroke.w * 3 + 4 : 12;
      return `M 0 ${h / 2} L ${w} ${h / 2} M ${w} ${h / 2} L ${w - a} ${h / 2 - a / 2} M ${w} ${h / 2} L ${w - a} ${h / 2 + a / 2}`;
    }
    case 'star':
    case 'polygon': {
      const steps = s.path === 'star' ? n * 2 : n;
      for (let i = 0; i < steps; i++) {
        const ang = (Math.PI * i) / n - Math.PI / 2;
        const rr = s.path === 'star' && i % 2 ? 0.42 : 1;
        pts.push([w / 2 + Math.cos(ang) * (w / 2) * rr, h / 2 + Math.sin(ang) * (h / 2) * rr]);
      }
      return `M ${pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L ')} Z`;
    }
    case 'heart':
      return `M ${w / 2} ${h * 0.9} C ${w * 1.1} ${h * 0.5} ${w * 0.85} 0 ${w / 2} ${h * 0.28} C ${w * 0.15} 0 ${-w * 0.1} ${h * 0.5} ${w / 2} ${h * 0.9} Z`;
    default:
      return '';
  }
}

let defsId = 0;

function fillMarkup(f: Fill, w: number, h: number, defs: string[]): string {
  switch (f.k) {
    case 'none':
      return 'none';
    case 'solid':
      return esc(f.c);
    case 'linear': {
      const a = ((f.a - 90) * Math.PI) / 180;
      const len = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
      const id = `g${defsId++}`;
      defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${(w / 2 - (Math.cos(a) * len) / 2).toFixed(1)}" y1="${(h / 2 - (Math.sin(a) * len) / 2).toFixed(1)}" x2="${(w / 2 + (Math.cos(a) * len) / 2).toFixed(1)}" y2="${(h / 2 + (Math.sin(a) * len) / 2).toFixed(1)}">${f.s
        .map((c, i) => `<stop offset="${f.s.length === 1 ? 0 : (i / (f.s.length - 1)) * 100}%" stop-color="${esc(c)}"/>`)
        .join('')}</linearGradient>`);
      return `url(#${id})`;
    }
    case 'radial': {
      const id = `g${defsId++}`;
      defs.push(
        `<radialGradient id="${id}" cx="50%" cy="50%" r="50%">${f.s
          .map((c, i) => `<stop offset="${f.s.length === 1 ? 0 : (i / (f.s.length - 1)) * 100}%" stop-color="${esc(c)}"/>`)
          .join('')}</radialGradient>`,
      );
      return `url(#${id})`;
    }
    default:
      return 'none';
  }
}

function fxFilter(l: Layer, defs: string[]): string {
  const sh = l.fx.find((f) => f.k === 'shadow') ?? l.fx.find((f) => f.k === 'glow');
  if (!sh) return '';
  const id = `f${defsId++}`;
  if (sh.k === 'shadow') defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${sh.x}" dy="${sh.y}" stdDeviation="${sh.b / 2}" flood-color="${esc(sh.c)}"/></filter>`);
  else if (sh.k === 'glow') defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="${sh.b / 2}" flood-color="${esc(sh.c)}"/></filter>`);
  return ` filter="url(#${id})"`;
}

function adjFilters(l: ImageLayer, defs: string[]): string {
  const a = l.adj;
  if (!a) return '';
  const prims: string[] = [];
  if (a.ga) prims.push(`<feColorMatrix type="saturate" values="${Math.max(0, 1 - Math.min(1, a.ga))}"/>`);
  else if (a.sa != null && a.sa !== 1) prims.push(`<feColorMatrix type="saturate" values="${a.sa}"/>`);
  const slope = (a.br ?? 1) * (a.co ?? 1);
  const intercept = 0.5 * (1 - (a.co ?? 1));
  if (slope !== 1 || intercept !== 0) prims.push(`<feComponentTransfer><feFuncR type="linear" slope="${slope}" intercept="${intercept.toFixed(3)}"/><feFuncG type="linear" slope="${slope}" intercept="${intercept.toFixed(3)}"/><feFuncB type="linear" slope="${slope}" intercept="${intercept.toFixed(3)}"/></feComponentTransfer>`);
  if (a.bl) prims.push(`<feGaussianBlur stdDeviation="${(a.bl / 2).toFixed(2)}"/>`);
  if (!prims.length) return '';
  const id = `i${defsId++}`;
  defs.push(`<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%">${prims.join('')}</filter>`);
  return ` filter="url(#${id})"`;
}

async function layerMarkup(l: Layer, doc: Doc, defs: string[], blobUrl: (hash: string) => Promise<string>): Promise<string> {
  if (l.hidden) return '';
  const open =
    `<g transform="translate(${l.x} ${l.y})${l.rotation ? ` rotate(${l.rotation} ${l.w / 2} ${l.h / 2})` : ''}" opacity="${l.opacity}"${l.blend !== 'normal' ? ` style="mix-blend-mode:${l.blend}"` : ''}${fxFilter(l, defs)}>`;
  if (l.type === 'group') {
    const kids = await Promise.all((l as GroupLayer).children.map((c) => layerMarkup(c, doc, defs, blobUrl)));
    return `${open}${kids.join('')}</g>`;
  }
  if (l.type === 'shape') {
    const fill = fillMarkup(l.fill, l.w, l.h, defs);
    const stroke = l.stroke ? ` stroke="${esc(l.stroke.c)}" stroke-width="${l.stroke.w}"` : '';
    if (l.path === 'rect') {
      const r = Math.min(l.radius, l.w / 2, l.h / 2);
      return `${open}<rect width="${l.w}" height="${l.h}"${r > 0 ? ` rx="${r}"` : ''} fill="${fill}"${stroke}/></g>`;
    }
    return `${open}<path d="${shapeD(l)}" fill="${fill}"${stroke}${l.stroke ? ' stroke-linecap="round"' : ''}/></g>`;
  }
  if (l.type === 'image') {
    const href = await blobUrl(l.hash);
    const filt = adjFilters(l, defs);
    const clip = l.radius > 0 ? ` clip-path="url(#c${defsId})"` : '';
    if (l.radius > 0) defs.push(`<clipPath id="c${defsId++}"><rect width="${l.w}" height="${l.h}" rx="${Math.min(l.radius, l.w / 2, l.h / 2)}"/></clipPath>`);
    const ref = doc.assets[l.hash];
    const mar = l.fit === 'stretch' ? 'none' : l.fit === 'fill' ? 'xMidYMid slice' : 'xMidYMid meet';
    if (l.crop && ref?.w && ref?.h) {
      const s = srcCrop(ref.w, ref.h, l.crop);
      return `${open}<svg x="0" y="0" width="${l.w}" height="${l.h}" viewBox="${s.x} ${s.y} ${s.w} ${s.h}" preserveAspectRatio="${mar}"><image href="${href}" x="0" y="0" width="${ref.w}" height="${ref.h}"${filt}/></svg></g>`;
    }
    return `${open}<image href="${href}" x="0" y="0" width="${l.w}" height="${l.h}" preserveAspectRatio="${mar}"${filt}${clip}/></g>`;
  }
  const t = l as TextLayer;
  const lay = layoutText(t, t.w);
  const base = t.runs[0];
  if (!base) return '';
  const anchor = t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : lay.dir === 'rtl' ? 'end' : 'start';
  const lineH = lay.lineH * lay.scale;
  let y = t.vAlign === 'middle' ? (t.h - lay.lines.length * lineH) / 2 + Math.max(4, base.size * lay.scale) * 0.85 : t.vAlign === 'bottom' ? t.h - lay.lines.length * lineH + Math.max(4, base.size * lay.scale) * 0.85 : Math.max(4, base.size * lay.scale) * 0.85;
  const spans: string[] = [];
  const hl = t.fx.find((f) => f.k === 'highlight');
  const ol = t.fx.find((f) => f.k === 'outline');
  for (const line of lay.lines) {
    const lw = line.w * lay.scale;
    const x = t.align === 'center' ? (t.w - lw) / 2 : t.align === 'right' || lay.dir === 'rtl' ? t.w - lw : 0;
    let fx = x;
    for (const fr of line.frags) {
      const r = t.runs[fr.run] ?? base;
      const size = Math.max(4, r.size * lay.scale);
      const fw = fr.w * lay.scale;
      const ls = t.ls ? ` letter-spacing="${t.ls}"` : '';
      if (hl && hl.k === 'highlight') spans.push(`<rect x="${fx.toFixed(1)}" y="${(y - size * 0.9).toFixed(1)}" width="${fw.toFixed(1)}" height="${(size * 1.15).toFixed(1)}" fill="${esc(hl.c)}"/>`);
      const anchorHere = anchor === 'middle' || anchor === 'end' ? 'start' : 'start'; // we position per-fragment ourselves
      void anchorHere;
      spans.push(
        `<text x="${fx.toFixed(1)}" y="${y.toFixed(1)}" font-family="${esc(fontFamilyStack(r.font))}" font-size="${size}" font-weight="${r.weight}"${r.italic ? ' font-style="italic"' : ''} fill="${esc(r.color)}" text-anchor="start" direction="${lay.dir}"${ls}${ol && ol.k === 'outline' ? ` stroke="${esc(ol.c)}" stroke-width="${ol.w}" paint-order="stroke"` : ''}>${esc(fr.text)}</text>`,
      );
      fx += fw;
    }
    y += lineH;
  }
  return `${open}${spans.join('')}</g>`;
}

export async function docToSvg(doc: Doc, pageId: string): Promise<Blob> {
  const page: Page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0]!;
  const defs: string[] = [];
  const urlCache = new Map<string, Promise<string>>();
  const blobUrl = (hash: string) => {
    let pr = urlCache.get(hash);
    if (!pr) {
      pr = Promise.all([getAssetBlob(hash), getAssetRef(hash)]).then(async ([b, ref]) => {
        if (!b) return '';
        const buf = new Uint8Array(await b.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
        return `data:${ref?.mime || 'image/png'};base64,${btoa(bin)}`;
      });
      urlCache.set(hash, pr);
    }
    return pr;
  };
  const bg = fillMarkup(page.bg, doc.size.w, doc.size.h, defs);
  const groups = await Promise.all(page.layers.map((l) => layerMarkup(l, doc, defs, blobUrl)));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${doc.size.w}" height="${doc.size.h}" viewBox="0 0 ${doc.size.w} ${doc.size.h}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<rect width="${doc.size.w}" height="${doc.size.h}" fill="${bg}"/>${groups.join('')}</svg>`;
  return new Blob([svg], { type: 'image/svg+xml' });
}
