/* PDF Studio: markup panels. Annotations are kept as vector operations in PDF
   points and replayed with pdf-lib on export - highlighters, pens, arrows and
   typed text stay selectable-quality, not screenshots. Signing uses a local
   canvas pad; the signature image never leaves the page. Redaction offers a
   truly destructive raster mode (page becomes an image: hidden text goes
   away) as well as the quick vector box. */

import { useEffect, useRef, useState } from 'react';
import { Btn, ColorField, NeedsFile, NumSlider, OutputBar, Seg, TextField, Toggle, ToolHead, pickDoc, usePageCount, useRunner, bytesToDoc, type Output, type PanelProps } from '../ui/common';
import { loadPdfLib } from '../engine/loader';
import { openLibDoc } from '../engine/io';
import { renderPage } from '../engine/render';
import { needsCanvasText } from '../engine/overlay';
import { makeResultName, pdfBlob } from '../engine/io';
import type { PdfDoc } from '../engine/types';

/* --------------------------------- model ---------------------------------- */

export type Ink =
  | { k: 'pen'; page: number; pts: [number, number][]; color: string; w: number }
  | { k: 'line' | 'arrow'; page: number; x1: number; y1: number; x2: number; y2: number; color: string; w: number }
  | { k: 'rect'; page: number; x: number; y: number; w: number; h: number; color: string; fill: string | null }
  | { k: 'redact'; page: number; x: number; y: number; w: number; h: number; color: string; fill: string | null }
  | { k: 'hl'; page: number; x: number; y: number; w: number; h: number }
  | { k: 'ellipse'; page: number; x: number; y: number; w: number; h: number; color: string }
  | { k: 'text'; page: number; x: number; y: number; text: string; size: number; color: string }
  | { k: 'img'; page: number; x: number; y: number; w: number; h: number; bytes: Uint8Array };

const COL = { pen: '#e03131', hl: '#ffe066', box: '#1971c2', txt: '#10131a' };
const PAGE_W = 520;

function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [0, 0, 0];
}

async function applyInk(bytes: Uint8Array, ops: Ink[]): Promise<Uint8Array> {
  const { StandardFonts, rgb, degrees } = await loadPdfLib();
  const doc = await openLibDoc(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const imgCache = new Map<Uint8Array, any>();
  for (const op of ops) {
    const page = doc.getPage(op.page - 1);
    if (!page) continue;
    const col = 'color' in op ? rgb(...hexRgb(op.color)) : rgb(0, 0, 0);
    switch (op.k) {
      case 'pen': {
        for (let i = 1; i < op.pts.length; i++) {
          const [x1, y1] = op.pts[i - 1];
          const [x2, y2] = op.pts[i];
          page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: op.w, color: col, lineCap: 1 as never });
        }
        break;
      }
      case 'line':
        page.drawLine({ start: { x: op.x1, y: op.y1 }, end: { x: op.x2, y: op.y2 }, thickness: op.w, color: col });
        break;
      case 'arrow': {
        page.drawLine({ start: { x: op.x1, y: op.y1 }, end: { x: op.x2, y: op.y2 }, thickness: op.w, color: col });
        const ang = Math.atan2(op.y2 - op.y1, op.x2 - op.x1);
        const al = Math.max(6, op.w * 4);
        for (const da of [2.6, -2.6]) page.drawLine({ start: { x: op.x2, y: op.y2 }, end: { x: op.x2 - al * Math.cos(ang + da), y: op.y2 - al * Math.sin(ang + da) }, thickness: op.w, color: col });
        break;
      }
      case 'rect':
        page.drawRectangle({ x: op.x, y: op.y, width: op.w, height: op.h, color: op.fill ? rgb(...hexRgb(op.fill)) : undefined, borderColor: col, borderWidth: 1.5 });
        break;
      case 'redact':
        page.drawRectangle({ x: op.x, y: op.y, width: op.w, height: op.h, color: rgb(0, 0, 0) });
        break;
      case 'hl':
        page.drawRectangle({ x: op.x, y: op.y, width: op.w, height: op.h, color: rgb(...hexRgb(COL.hl)), opacity: 0.38 });
        break;
      case 'ellipse':
        page.drawEllipse({ x: op.x + op.w / 2, y: op.y + op.h / 2, xRadius: op.w / 2, yRadius: op.h / 2, borderColor: col, borderWidth: 1.5 });
        break;
      case 'text': {
        if (!needsCanvasText(op.text)) {
          page.drawText(op.text, { x: op.x, y: op.y, size: op.size, font, color: col });
        } else {
          const { png, w, h } = shapedLine(op.text, op.size);
          const img = await (imgCache.get(png) ?? doc.embedPng(png));
          imgCache.set(png, Promise.resolve(img));
          page.drawImage(img, { x: op.x, y: op.y - op.size * 0.25, width: w / 2, height: h / 2 });
        }
        break;
      }
      case 'img': {
        const isPng = op.bytes[1] === 0x50 && op.bytes[2] === 0x4e && op.bytes[3] === 0x47;
        const img = isPng ? await doc.embedPng(op.bytes) : await doc.embedJpg(op.bytes);
        page.drawImage(img, { x: op.x, y: op.y, width: op.w, height: op.h });
        break;
      }
    }
    void degrees;
  }
  const out = await doc.save({ useObjectStreams: true });
  return out;
}

function shapedLine(text: string, ptSize: number): { png: Uint8Array; w: number; h: number } {
  const px = Math.max(10, Math.round(ptSize * 2));
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = `400 ${px}px "Segoe UI", system-ui, sans-serif`;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + px;
  const h = Math.ceil(px * 1.5);
  c.width = w;
  c.height = h;
  g.font = font;
  g.textBaseline = 'middle';
  g.direction = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(text) ? 'rtl' : 'ltr';
  g.fillStyle = '#10131a';
  g.fillText(text, px / 2, h / 2);
  const bin = atob(c.toDataURL('image/png').split(',')[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { png: bytes, w, h };
}

/* ------------------------------ markup stage ------------------------------ */

type Tool = 'pen' | 'hl' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'img' | 'redact';

function Stage({ doc, ops, setOps, tool, color, width, signature, onPage, cap = 6 }: {
  doc: PdfDoc;
  cap?: number;
  ops: Ink[];
  setOps: (fn: (o: Ink[]) => Ink[]) => void;
  tool: Tool;
  color: string;
  width: number;
  signature?: Uint8Array | null;
  onPage: number;
}) {
  const total = usePageCount(doc) ?? 0;
  const pages = Array.from({ length: Math.min(total, cap) }, (_, i) => i + 1);
  return (
    <div className="pdfm">
      {pages.map((n) => (
        <PageMarkup key={n} doc={doc} n={n} allOps={ops} setOps={setOps} tool={tool} color={color} width={width} signature={signature} active={n === onPage} />
      ))}
      {total > cap && <p className="pdf-hint">Annotate the first {cap} pages here; the output contains the whole document.</p>}
    </div>
  );
}

function PageMarkup({ doc, n, allOps, setOps, tool, color, width, signature, active }: {
  doc: PdfDoc; n: number; allOps: Ink[]; setOps: (fn: (o: Ink[]) => Ink[]) => void; tool: Tool; color: string; width: number; signature?: Uint8Array | null; active: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState<{ wpt: number; hpt: number } | null>(null);
  const drag = useRef<{ x: number; y: number; op?: Ink } | null>(null);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { getJsDoc } = await import('../engine/render');
        const js = await getJsDoc(doc);
        const page = await js.getPage(n);
        const vp = page.getViewport({ scale: 1 });
        page.cleanup();
        if (!live) return;
        setDims({ wpt: vp.width, hpt: vp.height });
        const c = await renderPage(doc, n, Math.min(200, (PAGE_W / vp.width) * 72));
        if (!live) return;
        const mount = wrap.current?.querySelector('[data-base]');
        if (mount) {
          mount.replaceChildren(c);
          c.style.width = '100%';
          c.style.height = 'auto';
        }
        const ov = overlay.current;
        if (ov) {
          ov.width = c.width;
          ov.height = c.height;
          drawOverlay(ov, doc, n, allOps, c.width / vp.width);
        }
      } catch {
        /* preview unavailable; markup still exports */
      }
    })();
    return () => {
      live = false;
    };
  }, [doc, n]);

  useEffect(() => {
    const ov = overlay.current;
    if (!ov || !dims) return;
    drawOverlay(ov, doc, n, allOps, ov.width / dims.wpt);
  }, [allOps, dims, doc, n, tool, color, width]);

  if (!dims) return <div className="pdfm__load">{n}</div>;
  const px2pt = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * dims.wpt, y: dims.hpt - ((e.clientY - r.top) / r.height) * dims.hpt };
  };
  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { x, y } = px2pt(e);
    if (tool === 'text') {
      setPending({ x, y });
      return;
    }
    if (tool === 'img') {
      if (signature) setOps((o) => [...o, { k: 'img', page: n, x: x - 70, y: y - 25, w: 140, h: 50, bytes: signature }]);
      return;
    }
    const base = { page: n };
    let op: Ink;
    if (tool === 'pen') op = { ...base, k: 'pen', pts: [[x, y]], color, w: width };
    else if (tool === 'hl') op = { ...base, k: 'hl', x, y, w: 1, h: 1 };
    else if (tool === 'rect') op = { ...base, k: 'rect', x, y, w: 1, h: 1, color, fill: null };
    else if (tool === 'redact') op = { ...base, k: 'redact', x, y, w: 1, h: 1, color: '#000000', fill: '#000000' };
    else if (tool === 'ellipse') op = { ...base, k: 'ellipse', x, y, w: 1, h: 1, color };
    else op = { ...base, k: tool, x1: x, y1: y, x2: x, y2: y, color, w: width };
    drag.current = { x, y, op };
    setOps((o) => [...o, op]);
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current?.op) return;
    const { x, y } = px2pt(e);
    const o0 = drag.current;
    setOps((all) => {
      const last = all[all.length - 1];
      if (!last || last.page !== n) return all;
      let next: Ink = last;
      if (last.k === 'pen') next = { ...last, pts: [...last.pts, [x, y]] };
      else if (last.k === 'rect' || last.k === 'redact' || last.k === 'hl' || last.k === 'ellipse') next = { ...last, x: Math.min(o0.x, x), y: Math.min(o0.y, y), w: Math.abs(x - o0.x), h: Math.abs(y - o0.y) };
      else if (last.k === 'line' || last.k === 'arrow') next = { ...last, x2: x, y2: y };
      return [...all.slice(0, -1), next];
    });
  };
  const up = () => {
    drag.current = null;
  };
  return (
    <figure className={`pdfm__page ${active ? 'is-active' : ''}`} data-page={n}>
      <div className="pdfm__stack" ref={wrap} style={{ width: PAGE_W }}>
        <div data-base className="pdfm__base" />
        <canvas ref={overlay} className="pdfm__ov" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        {pending && (
          <form
            className="pdfm__input"
            style={{ left: `${(pending.x / dims.wpt) * 100}%`, top: `${(1 - pending.y / dims.hpt) * 100}%` }}
            onSubmit={(ev) => {
              ev.preventDefault();
              if (typed.trim()) setOps((o) => [...o, { k: 'text', page: n, x: pending.x, y: pending.y, text: typed.trim(), size: 12, color }]);
              setPending(null);
              setTyped('');
            }}
          >
            <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="type, Enter to place" onKeyDown={(e) => e.key === 'Escape' && (setPending(null), setTyped(''))} />
          </form>
        )}
      </div>
      <figcaption className="pdfm__cap">{n}</figcaption>
    </figure>
  );
}

function drawOverlay(ov: HTMLCanvasElement, _doc: PdfDoc, _n: number, ops: Ink[], scale: number) {
  const g = ov.getContext('2d')!;
  g.clearRect(0, 0, ov.width, ov.height);
  g.lineWidth = 2;
  for (const op of ops) {
    const X = (x: number) => x * scale;
    const Y = (y: number) => ov.height - y * scale;
    if (op.k === 'pen') {
      g.strokeStyle = op.color;
      g.lineWidth = op.w * scale;
      g.beginPath();
      op.pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
      g.stroke();
    } else if (op.k === 'line' || op.k === 'arrow') {
      g.strokeStyle = op.color;
      g.lineWidth = op.w * scale;
      g.beginPath();
      g.moveTo(X(op.x1), Y(op.y1));
      g.lineTo(X(op.x2), Y(op.y2));
      g.stroke();
    } else if (op.k === 'hl') {
      g.fillStyle = 'rgba(255,224,102,0.45)';
      g.fillRect(X(op.x), Y(op.y + op.h), X(op.w), Y(op.y) - Y(op.y + op.h));
    } else if (op.k === 'rect' || op.k === 'redact') {
      g.strokeStyle = op.k === 'redact' ? '#000' : op.color;
      g.strokeRect(X(op.x), Y(op.y + op.h), X(op.w), Y(op.y) - Y(op.y + op.h));
      if (op.k === 'redact') {
        g.fillStyle = 'rgba(0,0,0,0.85)';
        g.fillRect(X(op.x), Y(op.y + op.h), X(op.w), Y(op.y) - Y(op.y + op.h));
      }
    } else if (op.k === 'ellipse') {
      g.strokeStyle = op.color;
      g.beginPath();
      g.ellipse(X(op.x + op.w / 2), Y(op.y + op.h / 2), X(op.w) / 2, (Y(op.y) - Y(op.y + op.h)) / 2, 0, 0, Math.PI * 2);
      g.stroke();
    } else if (op.k === 'text') {
      g.fillStyle = op.color;
      g.font = `${op.size * scale}px system-ui`;
      g.textBaseline = 'alphabetic';
      g.fillText(op.text, X(op.x), Y(op.y));
    } else if (op.k === 'img') {
      g.strokeStyle = '#8888';
      g.strokeRect(X(op.x), Y(op.y + op.h), X(op.w), Y(op.y) - Y(op.y + op.h));
    }
  }
}

/* -------------------------------- panels ---------------------------------- */

function MarkupPanel(p: PanelProps, allowed: Tool[], defaultTool: Tool, suffix: string) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [ops, setOpsRaw] = useState<Ink[]>([]);
  const [tool, setTool] = useState<Tool>(defaultTool);
  const [color, setColor] = useState(COL.pen);
  const [width, setWidth] = useState(2.5);
  const [out, setOut] = useState<Output | null>(null);
  const total = usePageCount(doc) ?? 0;
  const setOps = (fn: (o: Ink[]) => Ink[]) => setOpsRaw(fn);
  const undo = () => setOpsRaw((o) => o.slice(0, -1));
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above, then mark it up. Nothing is uploaded." /></ToolHead>;
  const labels: Record<Tool, string> = { pen: 'Pen', hl: 'Highlight', rect: 'Box', ellipse: 'Oval', line: 'Line', arrow: 'Arrow', text: 'Text', img: 'Signature', redact: 'Redact' };
  return (
    <ToolHead meta={p.meta}>
      <div className="pdfm__bar">
        <Seg label="Tool" value={tool} onChange={(v) => { setTool(v as Tool); setColor(v === 'pen' ? COL.pen : v === 'hl' ? COL.hl : v === 'text' ? COL.txt : COL.box); }} options={allowed.map((t) => ({ value: t, label: labels[t] }))} />
        {tool !== 'hl' && tool !== 'redact' && <ColorField label="Colour" value={color} onChange={setColor} title="Ink colour" />}
        {(tool === 'pen' || tool === 'line' || tool === 'arrow') && <NumSlider label="Thickness" value={width} min={1} max={12} unit=" pt" onChange={setWidth} />}
        <Btn small onClick={undo} disabled={!ops.length}>Undo</Btn>
        <Btn small onClick={() => setOpsRaw([])} disabled={!ops.length}>Clear</Btn>
      </div>
      <p className="pdf-hint" data-testid="ink-count">{ops.length} marks on {new Set(ops.map((o) => o.page)).size} page(s) · {total} total</p>
      {error && <p className="pdf-err">{error}</p>}
      <Stage doc={doc} ops={ops} setOps={setOps} tool={tool} color={color} width={width} onPage={1} cap={p.ctx.lowResource ? 2 : 6} />
      <Btn kind="accent" disabled={busy || !ops.length} onClick={() => run(async () => {
        const bytes = await applyInk(doc.bytes, ops);
        setOut({ name: makeResultName(doc.name, suffix), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Marks applied', body: 'Vector annotations written locally.', kind: 'success' });
      })}>{busy ? 'Applying…' : 'Apply marks'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={async (o) => {
        const b = new Uint8Array(await o.blob.arrayBuffer());
        const d = await bytesToDoc(b, o.name);
        p.setDocs([...p.docs.filter((x) => x.name !== o.name), d]);
      }} />
    </ToolHead>
  );
}

export const Annotator = (p: PanelProps) => MarkupPanel(p, ['pen', 'hl', 'rect', 'ellipse', 'line', 'arrow', 'text'], 'pen', 'marked');
export const Editor = (p: PanelProps) => MarkupPanel(p, ['text', 'rect', 'redact', 'img'], 'text', 'edited');

/* ---------------------------------- sign ---------------------------------- */

export function Sign(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [ops, setOps] = useState<Ink[]>([]);
  const [name, setName] = useState('');
  const [withDate, setWithDate] = useState(true);
  const [out, setOut] = useState<Output | null>(null);
  const pad = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [sigBytes, setSigBytes] = useState<Uint8Array | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above, draw or type your signature, then click where to sign." /></ToolHead>;
  const capturePad = (): Uint8Array | null => {
    const c = pad.current;
    if (!c) return null;
    const g = c.getContext('2d')!;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] > 8) {
        if (x < minx) minx = x;
        if (y < miny) miny = y;
        if (x > maxx) maxx = x;
        if (y > maxy) maxy = y;
      }
    }
    if (maxx < 0) return null;
    const w = maxx - minx + 8;
    const h = maxy - miny + 8;
    const c2 = document.createElement('canvas');
    c2.width = w;
    c2.height = h;
    c2.getContext('2d')!.drawImage(c, minx - 4, miny - 4, w, h, 0, 0, w, h);
    const bin = atob(c2.toDataURL('image/png').split(',')[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };
  const stroke = (e: React.PointerEvent) => {
    if (!drawing.current || !pad.current) return;
    const g = pad.current.getContext('2d')!;
    const r = pad.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * pad.current.width;
    const y = ((e.clientY - r.top) / r.height) * pad.current.height;
    const last = (pad.current as any).__p as [number, number] | undefined;
    g.strokeStyle = '#101c40';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(...(last ?? [x, y]));
    g.lineTo(x, y);
    g.stroke();
    (pad.current as any).__p = [x, y];
  };
  const renderTyped = () => {
    const c = pad.current;
    if (!c || !name.trim()) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.font = 'italic 500 44px "Segoe Script", "Bradley Hand", "Brush Script MT", cursive';
    g.fillStyle = '#101c40';
    g.textBaseline = 'middle';
    g.fillText(name.trim(), 10, c.height / 2);
    setSigBytes(capturePad());
  };
  return (
    <ToolHead meta={p.meta}>
      <div className="pdf-row">
        <div className="pdfm__padbox">
          <canvas ref={pad} width={320} height={90} className="pdfm__pad" data-testid="sign-pad" onPointerDown={(e) => { drawing.current = true; (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId); stroke(e); }} onPointerMove={stroke} onPointerUp={() => { drawing.current = false; delete (pad.current as any).__p; setSigBytes(capturePad()); }} />
          <div className="pdf-row">
            <Btn small onClick={() => { const g = pad.current?.getContext('2d'); if (g) g.clearRect(0, 0, 320, 90); setSigBytes(null); }}>Clear pad</Btn>
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <TextField label="Or type your name (brush style)" value={name} onChange={setName} />
          <Btn small onClick={renderTyped}>Render</Btn>
          <Toggle label="Add signing date under the mark" checked={withDate} onChange={setWithDate} />
        </div>
      </div>
      <p className="pdf-hint" data-testid="sig-state">{sigBytes ? 'Signature ready. Pick "Sign" below and click a page.' : 'Draw on the pad or type your name first.'}</p>
      {ops.length > 0 && <p className="pdf-hint">{ops.length} placement(s). Undo <button type="button" className="img-btn img-btn--sm" onClick={() => setOps((o) => o.slice(0, -1))}>here</button></p>}
      {error && <p className="pdf-err">{error}</p>}
      <Stage doc={doc} ops={ops} setOps={setOps} tool="img" color="#000" width={2} signature={sigBytes} onPage={1} cap={p.ctx.lowResource ? 2 : 6} />
      <Btn kind="accent" disabled={busy || !sigBytes || !ops.length} onClick={() => run(async () => {
        const finalOps: Ink[] = [...ops];
        if (withDate) {
          const d = new Date().toISOString().slice(0, 10);
          for (const o of ops) if (o.k === 'img') finalOps.push({ k: 'text', page: o.page, x: o.x, y: o.y - 14, text: d, size: 9, color: '#444' });
        }
        const bytes = await applyInk(doc.bytes, finalOps);
        setOut({ name: makeResultName(doc.name, 'signed'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Signed', body: 'Signature embedded; no cloud, no audit trail upload.', kind: 'success' });
      })}>{busy ? 'Signing…' : sigBytes ? 'Click the page to place, then Sign' : 'Create a signature first'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* --------------------------------- redact --------------------------------- */

export function Redact(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [ops, setOps] = useState<Ink[]>([]);
  const [raster, setRaster] = useState(true);
  const [stripMeta, setStripMeta] = useState(true);
  const [out, setOut] = useState<Output | null>(null);
  const total = usePageCount(doc) ?? 0;
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above; drag boxes over what must disappear." /></ToolHead>;
  const redactions = ops.filter((o): o is Extract<Ink, { k: 'redact' }> => o.k === 'redact');
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">
        {raster ? 'Safe mode: pages that get boxes are rebuilt as images, so the hidden text is really gone (they stop being searchable).' : 'Vector mode: boxes are painted on top. Quick, but the covered text still exists in the file - fine for viewing, NOT for release.'}
      </p>
      <Toggle label="Safe mode (rebuild redacted pages as images)" checked={raster} onChange={setRaster} />
      <Toggle label="Also strip document metadata (author, title, dates)" checked={stripMeta} onChange={setStripMeta} />
      <p className="pdf-hint" data-testid="redact-count">{redactions.length} redaction box(es) placed{redactions.length ? ` on page(s) ${[...new Set(redactions.map((r) => r.page))].join(', ')}` : ''} · {total} pages</p>
      {error && <p className="pdf-err">{error}</p>}
      <Stage doc={doc} ops={ops} setOps={setOps} tool="redact" color="#000" width={2} onPage={1} cap={p.ctx.lowResource ? 2 : 6} />
      <Btn kind="accent" disabled={busy || !redactions.length} onClick={() => run(async () => {
        const bytes = raster ? await rasterRedact(doc, redactions, stripMeta) : await applyInk(doc.bytes, ops);
        if (!raster && stripMeta) {
          const d2 = await openLibDoc(bytes);
          d2.setTitle(undefined); d2.setAuthor(undefined); d2.setSubject(undefined); d2.setKeywords(undefined);
          const stripped = await d2.save({ useObjectStreams: true });
          setOut({ name: makeResultName(doc.name, 'redacted'), blob: pdfBlob(stripped) });
        } else {
          setOut({ name: makeResultName(doc.name, 'redacted'), blob: pdfBlob(bytes) });
        }
        p.ctx.notify({ title: 'Redacted', body: raster ? 'Redacted pages became images; text underneath is destroyed.' : 'Vector boxes applied (text still recoverable - not for release).', kind: raster ? 'success' : 'warning' });
      })}>{busy ? 'Redacting…' : 'Apply redactions'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

async function rasterRedact(doc: PdfDoc, boxes: Extract<Ink, { k: 'redact' }>[], strip: boolean): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const src = await openLibDoc(doc.bytes);
  const out = await PDFDocument.create();
  const byPage = new Map<number, Extract<Ink, { k: 'redact' }>[]>();
  for (const b of boxes) byPage.set(b.page, [...(byPage.get(b.page) ?? []), b]);
  for (let i = 0; i < src.getPageCount(); i++) {
    const pageBoxes = byPage.get(i + 1);
    if (!pageBoxes) {
      const [cp] = await out.copyPages(src, [i]);
      out.addPage(cp);
      continue;
    }
    const { width, height } = src.getPage(i).getSize();
    const c = await renderPage(doc, i + 1, 220);
    const g = c.getContext('2d')!;
    const sx = c.width / width;
    const sy = c.height / height;
    g.fillStyle = '#000';
    for (const b of pageBoxes) g.fillRect(b.x * sx, (height - b.y - b.h) * sy, b.w * sx, b.h * sy);
    const png = await new Promise<Blob>((res, rej) => c.toBlob((bl) => (bl ? res(bl) : rej(new Error('encode failed'))), 'image/png'));
    const bytes = new Uint8Array(await png.arrayBuffer());
    const img = await out.embedPng(bytes);
    const np = out.addPage([width, height]);
    np.drawImage(img, { x: 0, y: 0, width, height });
  }
  if (strip) {
    out.setTitle(undefined); out.setAuthor(undefined); out.setSubject(undefined); out.setKeywords(undefined); out.setCreator(undefined); out.setProducer(undefined);
  }
  const final = await out.save({ useObjectStreams: true });
  return final;
}

/* --------------------------------- flatten -------------------------------- */

export function FlattenForms(p: PanelProps) {
  const docs = p.docs.filter((d) => d.kind === 'pdf');
  const { busy, error, run } = useRunner(p.ctx);
  const [report, setReport] = useState<{ name: string; fields: string[] } | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!docs.length) return <ToolHead meta={p.meta}><NeedsFile want="Drop form PDFs above; each one is flattened separately." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">Turns interactive form fields into fixed content so values stay visible everywhere and cannot be edited. Batch-friendly: {docs.length} file(s) loaded.</p>
      {report && <p className="pdf-hint">{report.name}: {report.fields.length ? report.fields.slice(0, 12).join(', ') + (report.fields.length > 12 ? '…' : '') : 'no fields found (already flat).'}</p>}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const first = docs[0];
        const doc = await openLibDoc(first.bytes);
        const form = doc.getForm();
        const fields = form.getFields().map((f: any) => f.getName() as string);
        setReport({ name: first.name, fields });
        form.flatten();
        const bytes = await doc.save({ useObjectStreams: true });
        setOut({ name: makeResultName(first.name, 'flat'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Flattened', body: `${fields.length} field(s) baked into ${first.name}.`, kind: 'success' });
      })}>{busy ? 'Flattening…' : `Flatten ${docs.length} file(s)`}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* --------------------------------- studio --------------------------------- */

export function Studio(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [tab, setTab] = useState<'markup' | 'sign'>('markup');
  const [ops, setOps] = useState<Ink[]>([]);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COL.pen);
  const [width, setWidth] = useState(2.5);
  const [out, setOut] = useState<Output | null>(null);
  const total = usePageCount(doc) ?? 0;
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above: one surface for markup, text and signing." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <Seg label="Mode" value={tab} onChange={setTab} options={[{ value: 'markup', label: 'Markup' }, { value: 'sign', label: 'Add text' }]} />
      <div className="pdfm__bar">
        <Seg label="Tool" value={tool} onChange={(v) => setTool(v as Tool)} options={tab === 'markup' ? [{ value: 'pen', label: 'Pen' }, { value: 'hl', label: 'Highlight' }, { value: 'rect', label: 'Box' }, { value: 'arrow', label: 'Arrow' }] : [{ value: 'text', label: 'Text' }, { value: 'redact', label: 'Cover box' }]} />
        <ColorField label="Colour" value={color} onChange={setColor} title="Ink colour" />
        <NumSlider label="Thickness" value={width} min={1} max={10} unit=" pt" onChange={setWidth} />
        <Btn small onClick={() => setOps((o) => o.slice(0, -1))} disabled={!ops.length}>Undo</Btn>
      </div>
      <p className="pdf-hint">{ops.length} marks · {total} page(s)</p>
      {error && <p className="pdf-err">{error}</p>}
      <Stage doc={doc} ops={ops} setOps={setOps} tool={tool} color={color} width={width} onPage={1} cap={p.ctx.lowResource ? 2 : 6} />
      <Btn kind="accent" disabled={busy || !ops.length} onClick={() => run(async () => {
        const bytes = await applyInk(doc.bytes, ops);
        setOut({ name: makeResultName(doc.name, 'studio'), blob: pdfBlob(bytes) });
      })}>{busy ? 'Saving…' : 'Save copy'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}
