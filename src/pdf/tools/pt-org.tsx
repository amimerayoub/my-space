/* Page Tools: combine & arrange panels. Every op is pdf-lib vector surgery -
   nothing is rasterized here. Engine page lists are 0-based; the UI writes and
   reads 1-based range text through parseRanges. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Btn, NeedsFile, OutputBar, RangeField, Seg, Toggle, ToolHead, fmtPages, pickDoc, usePageCount, useRunner, bytesToDoc, type Output, type PanelProps } from '../ui/common';
import { mergeDocs, rotatePages, splitRanges, subsetPages } from '../engine/pages';
import { complementPages, parseRanges, rangePages } from '../engine/ranges';
import { interleave } from '../engine/impose';
import { makeResultName, pdfBlob } from '../engine/io';
import { ensurePageCount, pageThumb } from '../engine/render';
import type { PdfDoc } from '../engine/types';

function useRangeDoc(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  return { doc, total, busy, error, run, out, setOut };
}

function Shell({ p, children }: { p: PanelProps; children: React.ReactNode }) {
  return <ToolHead meta={p.meta}>{children}</ToolHead>;
}

const allPages = (t: number) => Array.from({ length: t }, (_, i) => i);

/** Parse UI range text to a 0-based page list ('' = all) or an error string. */
function sel(v: string, total: number): { pages: number[] } | { err: string } {
  if (!v.trim()) return { pages: allPages(total) };
  const r = parseRanges(v, total, true);
  return r.ok ? { pages: rangePages(r.ranges) } : { err: r.error ?? 'bad range' };
}

async function finish(p: PanelProps, bytes: Uint8Array, suffix: string, from: PdfDoc, setOut: (o: Output) => void) {
  const name = makeResultName(from.name, suffix);
  setOut({ name, blob: pdfBlob(bytes) });
  p.ctx.notify({ title: `${suffix.charAt(0).toUpperCase()}${suffix.slice(1)} done`, body: `${name} · ${(bytes.length / 1024).toFixed(0)} KB`, kind: 'success' });
}

async function keep(p: PanelProps, o: Output) {
  const bytes = new Uint8Array(await o.blob.arrayBuffer());
  const d = await bytesToDoc(bytes, o.name);
  d.pages = await ensurePageCount(d).catch(() => null);
  p.setDocs([...p.docs.filter((x) => x.name !== o.name), d]);
}

/* ---------------------------------- merge --------------------------------- */

export function Merge(p: PanelProps) {
  const pdfs = p.docs.filter((d) => d.kind === 'pdf');
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const list = order.length === pdfs.length && order.every((id, i) => pdfs[i]?.id === id) ? order : pdfs.map((d) => d.id);
  const move = (i: number, dir: -1 | 1) => {
    const next = [...list];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  };
  if (!pdfs.length) return <Shell p={p}><NeedsFile want="Drop two or more PDFs above, in merge order." /></Shell>;
  return (
    <Shell p={p}>
      <ol className="pt-order">
        {list.map((id, i) => {
          const d = pdfs.find((x) => x.id === id)!;
          return (
            <li key={id}>
              <span className="pt-order__n">{i + 1}</span>
              <span className="pt-order__name">{d.name}</span>
              <Btn small onClick={() => move(i, -1)} ariaLabel="Move up" disabled={i === 0 || busy}>↑</Btn>
              <Btn small onClick={() => move(i, 1)} ariaLabel="Move down" disabled={i === list.length - 1 || busy}>↓</Btn>
            </li>
          );
        })}
      </ol>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || list.length < 2} onClick={() => run(async () => {
        const bytes = await mergeDocs(list.map((id) => ({ bytes: pdfs.find((d) => d.id === id)!.bytes })));
        await finish(p, bytes, 'merged', pdfs.find((d) => d.id === list[0]) ?? pdfs[0], setOut);
      })}>
        {list.length < 2 ? 'Add another PDF first' : busy ? 'Merging…' : `Merge ${list.length} PDFs`}
      </Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

/* ---------------------------------- split --------------------------------- */

export function Split(p: PanelProps) {
  const h = useRangeDoc(p);
  const [mode, setMode] = useState<'pages' | 'ranges' | 'halves'>('pages');
  const [ranges, setRanges] = useState('1-2, 3');
  if (!h.doc) return <Shell p={p}><NeedsFile want="Drop a PDF above." /></Shell>;
  const cuts = (): [number, number][] => {
    if (mode === 'pages') return Array.from({ length: h.total }, (_, i) => [i + 1, i + 1] as [number, number]);
    if (mode === 'halves') {
      const mid = Math.ceil(h.total / 2);
      return ([[1, mid], [mid + 1, h.total]] as [number, number][]).filter(([a, b]) => a <= b);
    }
    const r = parseRanges(ranges, h.total, false);
    return r.ok ? (r.ranges.map((x) => [x.from, x.to]) as [number, number][]) : [];
  };
  return (
    <Shell p={p}>
      <Seg label="Split mode" value={mode} onChange={setMode} options={[{ value: 'pages', label: 'Every page' }, { value: 'ranges', label: 'At ranges' }, { value: 'halves', label: 'In half' }]} />
      {mode === 'ranges' && <RangeField total={h.total} value={ranges} onChange={setRanges} label="Pieces" />}
      {h.error && <p className="pdf-err">{h.error}</p>}
      <Btn kind="accent" disabled={h.busy || !h.total} onClick={() => h.run(async () => {
        const parts = await splitRanges(h.doc!.bytes, cuts());
        const stem = h.doc!.name.replace(/\.pdf$/i, '') || 'document';
        const files = parts.map((b, i) => ({ name: `${stem}-part${String(i + 1).padStart(2, '0')}.pdf`, blob: pdfBlob(b) }));
        h.setOut({ name: `${stem}-parts.zip`, blob: files[0]?.blob ?? new Blob(), files });
        p.ctx.notify({ title: 'Split done', body: `${parts.length} files · all local`, kind: 'success' });
      })}>{h.busy ? 'Splitting…' : 'Split PDF'}</Btn>
      <OutputBar out={h.out} ctx={p.ctx} />
    </Shell>
  );
}

/* ----------------------- extract / delete / remove-range -------------------- */

function RangeSubset({ p, mode }: { p: PanelProps; mode: 'keep' | 'drop' }) {
  const h = useRangeDoc(p);
  const [v, setV] = useState('');
  if (!h.doc) return <Shell p={p}><NeedsFile want="Drop a PDF above." /></Shell>;
  const s = sel(v, h.total);
  const order = 'pages' in s ? (mode === 'keep' ? s.pages : complementPages(v.trim() ? parseRanges(v, h.total, true).ranges ?? [] : [{ from: 1, to: h.total }], h.total)) : [];
  return (
    <Shell p={p}>
      <RangeField total={h.total} value={v} onChange={setV} label={mode === 'keep' ? 'Pages to keep' : 'Pages to delete'} />
      <p className="pdf-hint">{mode === 'keep' ? 'Keep' : 'Delete'}: {'pages' in s ? fmtPages(order, h.total) : s.err}</p>
      {h.error && <p className="pdf-err">{h.error}</p>}
      <Btn kind="accent" disabled={h.busy || !h.total || !('pages' in s)} onClick={() => h.run(async () => {
        if (!order.length) throw new Error('nothing left to write');
        const bytes = await subsetPages(h.doc!.bytes, order);
        await finish(p, bytes, mode === 'keep' ? 'extracted' : 'cleaned', h.doc!, h.setOut);
      })}>{h.busy ? 'Working…' : mode === 'keep' ? 'Extract pages' : 'Delete pages'}</Btn>
      <OutputBar out={h.out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

export const ExtractPages = (p: PanelProps) => RangeSubset({ p, mode: 'keep' });
export const DeletePages = (p: PanelProps) => RangeSubset({ p, mode: 'drop' });
export const RemoveByRange = (p: PanelProps) => RangeSubset({ p, mode: 'drop' });

export function OddEven(p: PanelProps) {
  const h = useRangeDoc(p);
  const [side, setSide] = useState<'odd' | 'even'>('odd');
  if (!h.doc) return <Shell p={p}><NeedsFile want="Drop a PDF above." /></Shell>;
  const pages = allPages(h.total).filter((i) => (side === 'odd' ? i % 2 === 0 : i % 2 === 1));
  return (
    <Shell p={p}>
      <Seg label="Keep" value={side} onChange={setSide} options={[{ value: 'odd', label: 'Odd pages' }, { value: 'even', label: 'Even pages' }]} />
      <p className="pdf-hint">{fmtPages(pages, h.total)} of {h.total || '?'}.</p>
      {h.error && <p className="pdf-err">{h.error}</p>}
      <Btn kind="accent" disabled={h.busy || !pages.length} onClick={() => h.run(async () => {
        const bytes = await subsetPages(h.doc!.bytes, pages);
        await finish(p, bytes, side, h.doc!, h.setOut);
      })}>{h.busy ? 'Working…' : `Extract ${side} pages`}</Btn>
      <OutputBar out={h.out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

/* ------------------------------- front/back ------------------------------- */

export function FrontBack(p: PanelProps) {
  const pdfs = p.docs.filter((d) => d.kind === 'pdf');
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [flip, setFlip] = useState(true);
  if (pdfs.length < 2) return <Shell p={p}><NeedsFile want="Drop the front-scan PDF first, then the back-scan PDF." /></Shell>;
  const [front, back] = pdfs;
  return (
    <Shell p={p}>
      <p className="pdf-hint">Front: <strong>{front.name}</strong> · Back: <strong>{back.name}</strong>. Back pages are paired face-to-face.</p>
      <Toggle label="Back side was scanned last page first" checked={flip} onChange={setFlip} />
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const nf = await ensurePageCount(front);
        const nb = await ensurePageCount(back);
        const order = interleave(Array.from({ length: nf }, (_, i) => i + 1), Array.from({ length: nb }, (_, i) => i + 1), flip);
        const items: { bytes: Uint8Array; pages?: number[] }[] = [];
        for (const n of order) items.push(n <= nf ? { bytes: front.bytes, pages: [n - 1] } : { bytes: back.bytes, pages: [n - nf - 1] });
        const bytes = await mergeDocs(items);
        await finish(p, bytes, 'duplex', front, setOut);
      })}>{busy ? 'Interleaving…' : 'Merge scans'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

/* ------------------------- reorder / reverse / duplicate ------------------ */

function PageList({ p, build, cta, suffix }: { p: PanelProps; build: (t: number) => number[]; cta: string; suffix: string }) {
  const h = useRangeDoc(p);
  if (!h.doc) return <Shell p={p}><NeedsFile want="Drop a PDF above." /></Shell>;
  const preview = h.total ? build(h.total) : [];
  return (
    <Shell p={p}>
      <p className="pdf-hint">{h.total ? `${h.total} pages · new order: ${preview.slice(0, 24).map((n) => n + 1).join(', ')}${preview.length > 24 ? ' …' : ''}` : 'counting pages…'}</p>
      {h.error && <p className="pdf-err">{h.error}</p>}
      <Btn kind="accent" disabled={h.busy || !h.total} onClick={() => h.run(async () => {
        const bytes = await subsetPages(h.doc!.bytes, build(h.total));
        await finish(p, bytes, suffix, h.doc!, h.setOut);
      })}>{h.busy ? 'Working…' : cta}</Btn>
      <OutputBar out={h.out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

export const ReversePages = (p: PanelProps) => PageList({ p, build: (t) => allPages(t).reverse(), cta: 'Reverse order', suffix: 'reversed' });

export function DuplicateWithChoice(p: PanelProps) {
  const h = useRangeDoc(p);
  const [times, setTimes] = useState(2);
  if (!h.doc) return <Shell p={p}><NeedsFile want="Drop a PDF above." /></Shell>;
  return (
    <Shell p={p}>
      <Seg label="Copies per page" value={String(times)} onChange={(v) => setTimes(Number(v))} options={[2, 3, 4].map((n) => ({ value: String(n), label: `${n}x` }))} />
      {h.error && <p className="pdf-err">{h.error}</p>}
      <Btn kind="accent" disabled={h.busy || !h.total} onClick={() => h.run(async () => {
        const bytes = await subsetPages(h.doc!.bytes, Array.from({ length: h.total * times }, (_, i) => Math.floor(i / times)));
        await finish(p, bytes, `x${times}`, h.doc!, h.setOut);
      })}>{h.busy ? 'Working…' : `Duplicate ${h.total} pages x${times}`}</Btn>
      <OutputBar out={h.out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

export function Reorder(p: PanelProps) {
  const h = useRangeDoc(p);
  const [seq, setSeq] = useState<number[]>([]);
  if (!h.doc) return <Shell p={p}><NeedsFile want="Drop a PDF above." /></Shell>;
  const list = seq.length === h.total && h.total ? seq : allPages(h.total);
  const move = (i: number, dir: -1 | 1) => {
    const next = [...list];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setSeq(next);
  };
  return (
    <Shell p={p}>
      <p className="pdf-hint">Nudge pages into the order you want, then apply.</p>
      <ol className="pt-order pt-order--tight">
        {list.map((n, i) => (
          <li key={`${n}-${i}`}>
            <span className="pt-order__n">{i + 1}</span>
            <span className="pt-order__name">page {n + 1}</span>
            <Btn small onClick={() => move(i, -1)} disabled={i === 0} ariaLabel={`Move up page ${n + 1}`}>↑</Btn>
            <Btn small onClick={() => move(i, 1)} disabled={i === list.length - 1} ariaLabel={`Move down page ${n + 1}`}>↓</Btn>
          </li>
        ))}
      </ol>
      {h.error && <p className="pdf-err">{h.error}</p>}
      <Btn kind="accent" disabled={h.busy || !h.total} onClick={() => h.run(async () => {
        const bytes = await subsetPages(h.doc!.bytes, list);
        await finish(p, bytes, 'reordered', h.doc!, h.setOut);
      })}>{h.busy ? 'Working…' : 'Apply order'}</Btn>
      <OutputBar out={h.out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

/* --------------------------------- rotate --------------------------------- */

export function RotateAll(p: PanelProps) {
  const h = useRangeDoc(p);
  const [deg, setDeg] = useState<'90' | '180' | '270'>('90');
  const [v, setV] = useState('');
  if (!h.doc) return <Shell p={p}><NeedsFile want="Drop a PDF above." /></Shell>;
  const s = sel(v, h.total);
  const pages = 'pages' in s ? s.pages : [];
  return (
    <Shell p={p}>
      <Seg label="Turn" value={deg} onChange={setDeg} options={[{ value: '90', label: '90° right' }, { value: '180', label: '180°' }, { value: '270', label: '90° left' }]} />
      <RangeField total={h.total} value={v} onChange={setV} label="Pages (empty = all)" />
      <p className="pdf-hint">{fmtPages(pages, h.total)}</p>
      {h.error && <p className="pdf-err">{h.error}</p>}
      <Btn kind="accent" disabled={h.busy || !pages.length || !('pages' in s)} onClick={() => h.run(async () => {
        const bytes = await rotatePages(h.doc!.bytes, pages, Number(deg));
        await finish(p, bytes, 'rotated', h.doc!, h.setOut);
      })}>{h.busy ? 'Turning…' : `Rotate ${pages.length} page${pages.length > 1 ? 's' : ''}`}</Btn>
      <OutputBar out={h.out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

/* -------------------------------- organizer ------------------------------- */

interface OrgPlan {
  order: number[];
  rot: Record<number, number>;
  hidden: number[];
}

export function Organizer(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [plan, setPlan] = useState<OrgPlan | null>(null);
  const total = usePageCount(doc) ?? 0;
  const state = useMemo(() => plan ?? { order: allPages(total), rot: {}, hidden: [] }, [plan, total]);
  const loading = useRefLoad(doc, setThumbs);
  if (!doc) return <Shell p={p}><NeedsFile want="Drop a PDF above to see its pages." /></Shell>;
  const turn = (page: number, dir: -1 | 1) => setPlan({ ...state, rot: { ...state.rot, [page]: ((state.rot[page] ?? 0) + dir * 90 + 360) % 360 } });
  const hide = (page: number) => setPlan({ ...state, hidden: [...state.hidden, page], order: state.order });
  const unhide = () => setPlan(state.hidden.length ? { ...state, hidden: state.hidden.slice(0, -1) } : state);
  const nudge = (idx: number, dir: -1 | 1) => {
    const o = [...state.order];
    const j = idx + dir;
    if (j < 0 || j >= o.length) return;
    [o[idx], o[j]] = [o[j], o[idx]];
    setPlan({ ...state, order: o });
  };
  const visible = state.order.filter((n) => !state.hidden.includes(n));
  return (
    <Shell p={p}>
      <p className="pdf-hint">{loading ? 'Rendering page previews locally…' : 'Turn pages, remove what is not needed, nudge the order. Nothing leaves your device.'}</p>
      <div className="pt-grid" data-testid="pt-grid">
        {state.order.map((n, i) => {
          const off = state.hidden.includes(n);
          return (
            <figure key={n} className={`pt-thumb ${off ? 'is-off' : ''}`} aria-label={`page ${n + 1}`}>
              {thumbs[n] ? <img src={thumbs[n]} alt={`page ${n + 1}`} loading="lazy" decoding="async" style={{ transform: `rotate(${off ? 0 : state.rot[n] ?? 0}deg)` }} /> : <span className="pt-thumb__ph">{n + 1}</span>}
              <figcaption>
                <span>{n + 1}</span>
                <span className="pt-thumb__tools">
                  <button type="button" title="Turn left" onClick={() => turn(n, -1)}>⟲</button>
                  <button type="button" title="Turn right" onClick={() => turn(n, 1)}>⟳</button>
                  <button type="button" title="Move earlier" onClick={() => nudge(i, -1)}>‹</button>
                  <button type="button" title="Move later" onClick={() => nudge(i, 1)}>›</button>
                  <button type="button" title={off ? 'Put back' : 'Remove'} onClick={() => (off ? unhide() : hide(n))}>{off ? '+' : '×'}</button>
                </span>
              </figcaption>
            </figure>
          );
        })}
      </div>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !visible.length} onClick={() => run(async () => {
        let bytes = await subsetPages(doc.bytes, visible);
        for (const [pageStr, deg] of Object.entries(state.rot)) {
          const page = Number(pageStr);
          if (!deg || state.hidden.includes(page)) continue;
          const pos = visible.indexOf(page);
          if (pos >= 0) bytes = await rotatePages(bytes, [pos], deg);
        }
        await finish(p, bytes, 'organized', doc, setOut);
      })}>{busy ? 'Building…' : `Apply (${visible.length} of ${state.order.length} pages)`}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </Shell>
  );
}

/* one-time thumbnail fill per doc, respecting doc identity */
function useRefLoad(doc: PdfDoc | undefined, setThumbs: (fn: (t: Record<number, string>) => Record<number, string>) => void) {
  const [loading, setLoading] = useState(false);
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!doc || done.current === doc.id) return;
    let live = true;
    done.current = doc.id;
    setLoading(true);
    void (async () => {
      try {
        const n = await ensurePageCount(doc);
        for (let i = 1; i <= Math.min(n, 60); i++) {
          const url = await pageThumb(doc, i);
          if (!live) return;
          setThumbs((t) => ({ ...t, [i - 1]: url }));
        }
      } catch {
        /* thumbnails are an assist; the tool still works without them */
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [doc, setThumbs]);
  return loading;
}
