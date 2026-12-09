/* Page Tools: stamping panels. All go through one engine call (stampText),
   which draws Latin text as vector text and rasterizes complex-script lines,
   so Arabic and Hebrew stamps shape correctly instead of printing boxes. */

import { useState } from 'react';
import { Btn, ColorField, NeedsFile, NumSlider, OutputBar, RangeField, Seg, TextField, Toggle, ToolHead, fmtPages, pickDoc, usePageCount, useRunner, bytesToDoc, type Output, type PanelProps } from '../ui/common';
import { parseRanges, rangePages } from '../engine/ranges';
import { stampText } from '../engine/overlay';
import { makeResultName, pdfBlob } from '../engine/io';
import { ensurePageCount } from '../engine/render';
import type { Stamp } from '../engine/overlay';
import type { PdfDoc } from '../engine/types';

async function keep(p: PanelProps, o: Output) {
  const bytes = new Uint8Array(await o.blob.arrayBuffer());
  const d = await bytesToDoc(bytes, o.name);
  d.pages = await ensurePageCount(d).catch(() => null);
  p.setDocs([...p.docs.filter((x) => x.name !== o.name), d]);
}

const POS: Record<string, [number, number]> = {
  tl: [0.15, 0.95],
  tc: [0.5, 0.95],
  tr: [0.85, 0.95],
  ml: [0.5, 0.5],
  bl: [0.15, 0.055],
  bc: [0.5, 0.055],
  br: [0.85, 0.055],
};

function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [0.45, 0.45, 0.5];
}

interface StampOpts {
  text: string;
  size: number;
  opacity: number;
  rotate: number;
  pos: keyof typeof POS;
  color: string;
  pages: string;
  skipFirst: boolean;
}

const POS_LABELS: Record<string, string> = { tl: 'top left', tc: 'top', tr: 'top right', ml: 'center', bl: 'bottom left', bc: 'bottom', br: 'bottom right' };

function stampUi(o: StampOpts, set: (patch: Partial<StampOpts>) => void, total: number) {
  void set;
  const r = o.pages.trim() ? parseRanges(o.pages, total, true) : null;
  const pages1 = r?.ok ? rangePages(r.ranges) : [];
  return (
    <>
      <TextField label="Text ({page} {pages} {filename} {date} available)" value={o.text} onChange={(v) => set({ text: v })} />
      <NumSlider label="Size" value={o.size} min={8} max={140} unit=" pt" onChange={(v) => set({ size: v })} />
      <NumSlider label="Opacity" value={Math.round(o.opacity * 100)} min={4} max={100} unit="%" onChange={(v) => set({ opacity: v / 100 })} />
      <NumSlider label="Angle" value={o.rotate} min={-90} max={90} unit="°" onChange={(v) => set({ rotate: v })} />
      <Seg label="Position" value={o.pos} onChange={(v) => set({ pos: v as keyof typeof POS })} options={Object.keys(POS).map((k) => ({ value: k, label: POS_LABELS[k] ?? k }))} />
      <ColorField label="Colour" value={o.color} onChange={(v) => set({ color: v })} title="Stamp colour" />
      <RangeField total={total} value={o.pages} onChange={(v) => set({ pages: v })} label="Pages (empty = all)" />
      <Toggle label="Skip the first page" checked={o.skipFirst} onChange={(v) => set({ skipFirst: v })} />
      <p className="pdf-hint">Lands on: {r && !r.ok ? r.error : fmtPages(pages1, total)}</p>
    </>
  );
}

async function stampRun(doc: PdfDoc, o: StampOpts, filename: string): Promise<Uint8Array> {
  const [x, y] = POS[o.pos] ?? POS.bc;
  const stamp: Stamp = {
    pages: o.pages.trim() ? rangePages(parseRanges(o.pages, 1e9, true).ok ? parseRanges(o.pages, 1e9, true).ranges : []) : [],
    text: o.text,
    x,
    y,
    size: o.size,
    color: hexRgb(o.color),
    opacity: o.opacity,
    rotate: o.rotate,
    skipFirst: o.skipFirst,
  };
  return stampText(doc.bytes, stamp, filename.replace(/\.pdf$/i, ''));
}

export function Watermark(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [o, setO] = useState<StampOpts>({ text: 'CONFIDENTIAL', size: 52, opacity: 0.16, rotate: 45, pos: 'ml', color: '#808088', pages: '', skipFirst: false });
  const set = (patch: Partial<StampOpts>) => setO((x) => ({ ...x, ...patch }));
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      {stampUi(o, set, total)}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !o.text.trim()} onClick={() => run(async () => {
        const bytes = await stampRun(doc, o, doc.name);
        setOut({ name: makeResultName(doc.name, 'watermarked'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Watermark added', body: 'Vector stamp, text stays selectable.', kind: 'success' });
      })}>{busy ? 'Stamping…' : 'Add watermark'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(x) => void keep(p, x)} />
    </ToolHead>
  );
}

export function PageNumbers(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [style, setStyle] = useState<'n' | 'nOfN' | 'pageN'>('nOfN');
  const [o, setO] = useState<StampOpts>({ text: '', size: 10, opacity: 1, rotate: 0, pos: 'bc', color: '#44444c', pages: '', skipFirst: false });
  const set = (patch: Partial<StampOpts>) => setO((x) => ({ ...x, ...patch }));
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  const text = style === 'n' ? '{page}' : style === 'pageN' ? 'Page {page}' : '{page} / {pages}';
  return (
    <ToolHead meta={p.meta}>
      <Seg label="Style" value={style} onChange={setStyle} options={[{ value: 'n', label: '1' }, { value: 'nOfN', label: '1 / 12' }, { value: 'pageN', label: 'Page 1' }]} />
      {stampUi({ ...o, text }, set, total)}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const bytes = await stampRun(doc, { ...o, text }, doc.name);
        setOut({ name: makeResultName(doc.name, 'numbered'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Numbers added', kind: 'success', body: text.replace('{page}', '1') + ' …' });
      })}>{busy ? 'Numbering…' : 'Add page numbers'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(x) => void keep(p, x)} />
    </ToolHead>
  );
}

export function HeaderFooter(p: PanelProps) {
  const doc = pickDoc(p.docs);
  usePageCount(doc);
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [head, setHead] = useState('');
  const [foot, setFoot] = useState('');
  const [size, setSize] = useState(9);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <TextField label="Header (empty = none; {page} {pages} {filename} {date})" value={head} onChange={setHead} />
      <TextField label="Footer" value={foot} onChange={setFoot} />
      <NumSlider label="Text size" value={size} min={6} max={18} unit=" pt" onChange={setSize} />
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || (!head.trim() && !foot.trim())} onClick={() => run(async () => {
        let bytes = doc.bytes;
        const one = (t: string, y: number): Stamp => ({ pages: [], text: t, x: 0.5, y, size, color: hexRgb('#3a3a44'), opacity: 1, rotate: 0 });
        if (head.trim()) bytes = await stampText(bytes, one(head, 0.955), doc.name);
        if (foot.trim()) bytes = await stampText(bytes, one(foot, 0.045), doc.name);
        setOut({ name: makeResultName(doc.name, 'headfoot'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Header & footer added', kind: 'success' });
      })}>{busy ? 'Stamping…' : 'Apply header & footer'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(x) => void keep(p, x)} />
    </ToolHead>
  );
}

function fmtDate(style: string): string {
  const d = new Date();
  if (style === 'iso') return d.toISOString().slice(0, 10);
  if (style === 'eu') return d.toLocaleDateString('de-DE');
  if (style === 'us') return d.toLocaleDateString('en-US');
  return d.toLocaleDateString('en-GB', { dateStyle: 'long' });
}

export function AddDate(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [style, setStyle] = useState<'long' | 'iso' | 'us' | 'eu'>('iso');
  const [o, setO] = useState<StampOpts>({ text: '', size: 11, opacity: 1, rotate: 0, pos: 'tr', color: '#5a5a66', pages: '', skipFirst: false });
  const set = (patch: Partial<StampOpts>) => setO((x) => ({ ...x, ...patch }));
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <Seg label="Format" value={style} onChange={setStyle} options={[{ value: 'iso', label: '2026-12-09' }, { value: 'us', label: '12/09/2026' }, { value: 'eu', label: '09.12.2026' }, { value: 'long', label: '9 December 2026' }]} />
      {stampUi({ ...o, text: o.text || 'Printed: {date}' }, set, total)}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const text = (o.text || 'Printed: {date}').replaceAll('{date}', fmtDate(style));
        const bytes = await stampRun(doc, { ...o, text }, doc.name);
        setOut({ name: makeResultName(doc.name, 'dated'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Date stamped', body: text.replace('{date}', fmtDate(style)), kind: 'success' });
      })}>{busy ? 'Stamping…' : 'Add date'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(x) => void keep(p, x)} />
    </ToolHead>
  );
}

export function Bates(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [prefix, setPrefix] = useState('DOC');
  const [pad, setPad] = useState(6);
  const [start, setStart] = useState(1);
  const [pos, setPos] = useState<keyof typeof POS>('br');
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  const sample = `${prefix}-${String(start).padStart(pad, '0')}`;
  return (
    <ToolHead meta={p.meta}>
      <TextField label="Prefix" value={prefix} onChange={setPrefix} mono />
      <NumSlider label="Digits" value={pad} min={1} max={9} onChange={setPad} />
      <NumSlider label="Start number" value={start} min={1} max={999999} onChange={setStart} />
      <Seg label="Position" value={pos} onChange={(v) => setPos(v as keyof typeof POS)} options={Object.keys(POS).map((k) => ({ value: k, label: POS_LABELS[k] ?? k }))} />
      <p className="pdf-hint">Page 1 becomes <strong>{sample}</strong>, page 2 becomes <strong>{prefix}-{String(start + 1).padStart(pad, '0')}</strong>.</p>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !total} onClick={() => run(async () => {
        const text = `${prefix}{page:${pad}+${start - 1}}`;
        const [x, y] = POS[pos];
        const bytes = await stampText(doc.bytes, { pages: [], text, x, y, size: 9, color: hexRgb('#000000'), opacity: 1, rotate: 0 }, doc.name);
        setOut({ name: makeResultName(doc.name, 'bates'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Bates numbered', body: `${total} pages from ${sample}.`, kind: 'success' });
      })}>{busy ? 'Numbering…' : 'Apply Bates numbers'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(x) => void keep(p, x)} />
    </ToolHead>
  );
}
