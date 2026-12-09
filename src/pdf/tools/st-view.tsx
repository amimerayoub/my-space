/* PDF Studio: reading panels - page-by-page viewer, presentation mode,
   single-page PNG capture and side-by-side compare. All rasterization is
   pdf.js on the local machine; nothing is uploaded, nothing is cached. */

import { useEffect, useRef, useState } from 'react';
import { Btn, NeedsFile, OutputBar, Seg, ToolHead, pickDoc, usePageCount, useRunner, type Output, type PanelProps } from '../ui/common';
import { renderPage, renderPageBlob } from '../engine/render';
import { diffPages } from '../engine/render';
import { makeResultName } from '../engine/io';

const MAX_PREVIEW = 24;

/** Scrollable page list at a fixed preview DPI, rendered lazily per page. */
export function Viewer({ doc, page, onPage, zoom = 1, className = '', cap = MAX_PREVIEW }: { doc: NonNullable<ReturnType<typeof pickDoc>>; page: number; onPage: (n: number) => void; zoom?: number; className?: string; cap?: number }) {
  const total = usePageCount(doc) ?? 0;
  const host = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState<number[]>([]);
  useEffect(() => {
    let live = true;
    const pages = Array.from({ length: Math.min(total, cap) }, (_, i) => i + 1);
    (async () => {
      for (const n of pages) {
        if (!live) return;
        try {
          const c = await renderPage(doc, n, 110 * zoom);
          if (!live) return;
          const mount = host.current?.querySelector<HTMLCanvasElement>(`canvas[data-page="${n}"]`);
          if (mount) {
            mount.width = c.width;
            mount.height = c.height;
            mount.getContext('2d')!.drawImage(c, 0, 0);
          }
          setRendered((r) => (r.includes(n) ? r : [...r, n]));
        } catch {
          /* one page failing must not blank the rest */
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [doc, total, zoom]);
  return (
    <div className={`pdfv ${className}`} ref={host} data-testid="pdfv" onScroll={(e) => {
      const el = e.currentTarget;
      const kids = Array.from(el.querySelectorAll('[data-page]')) as HTMLElement[];
      const mid = el.scrollTop + el.clientHeight / 2;
      let best = 1;
      let bd = 1e9;
      for (const k of kids) {
        const d = Math.abs(k.offsetTop + k.offsetHeight / 2 - mid);
        if (d < bd) {
          bd = d;
          best = Number(k.dataset.page);
        }
      }
      if (best !== page) onPage(best);
    }}>
      {Array.from({ length: Math.min(total, cap) }, (_, i) => (
        <div key={i} className="pdfv__page" title={`page ${i + 1}`}>
          <canvas data-page={i + 1} className={rendered.includes(i + 1) ? 'pdfv__cv' : 'pdfv__cv is-waiting'} aria-label={`page ${i + 1}`} />
        </div>
      ))}
      {total > cap && <p className="pdf-hint">Preview shows the first {cap} pages; tools still process the whole file.</p>}
    </div>
  );
}

/* --------------------------------- viewer --------------------------------- */

export function PdfViewer(p: PanelProps) {
  const doc = p.docs.find((d) => d.kind === 'pdf');
  const total = usePageCount(doc) ?? 0;
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to read it. Every page renders on this device." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <div className="pdfv__bar">
        <Btn small disabled={page <= 1} onClick={() => setPage((n) => Math.max(1, n - 1))} ariaLabel="Previous page">‹</Btn>
        <span className="pdfv__count mono">{Math.min(page, total)} / {total || '…'}</span>
        <Btn small disabled={page >= total} onClick={() => setPage((n) => Math.min(total, n + 1))} ariaLabel="Next page">›</Btn>
        <span className="pdfv__spacer" />
        <Btn small onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))} ariaLabel="Zoom out">−</Btn>
        <span className="mono">{Math.round(zoom * 100)}%</span>
        <Btn small onClick={() => setZoom((z) => Math.min(2, z + 0.2))} ariaLabel="Zoom in">+</Btn>
      </div>
      <Viewer doc={doc} page={page} onPage={setPage} zoom={zoom} cap={p.ctx.lowResource ? 8 : MAX_PREVIEW} />
    </ToolHead>
  );
}

/* ------------------------------- present ---------------------------------- */

export function Present(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const [page, setPage] = useState(1);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!doc || !total) return;
    let live = true;
    void (async () => {
      try {
        const c = await renderPage(doc, page, p.ctx.lowResource ? 96 : 150);
        if (!live) return;
        setCanvas(c);
      } catch {
        /* stay on last good frame */
      }
    })();
    return () => {
      live = false;
    };
  }, [doc, page, total, p.ctx.lowResource]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!host.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') setPage((n) => Math.min(total, n + 1));
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') setPage((n) => Math.max(1, n - 1));
      if (e.key === 'Escape') host.current?.querySelector<HTMLElement>('[data-exit]')?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <div className="pdfp" ref={host} tabIndex={0} data-testid="pdf-present">
        <div className="pdfp__stage">{canvas && <img className="pdfp__img" src={canvas.toDataURL()} alt={`slide ${page}`} />}</div>
        <div className="pdfv__bar">
          <Btn small onClick={() => setPage((n) => Math.max(1, n - 1))} disabled={page <= 1} ariaLabel="Previous slide">‹ prev</Btn>
          <span className="mono">{page} / {total || '…'}</span>
          <Btn small onClick={() => setPage((n) => Math.min(total, n + 1))} disabled={page >= total} ariaLabel="Next slide">next ›</Btn>
          <span className="pdfv__spacer" />
          <Btn small data-exit="1" onClick={() => host.current?.blur()}>Stop (Esc)</Btn>
        </div>
      </div>
    </ToolHead>
  );
}

/* ------------------------------- screenshot -------------------------------- */

export function Screenshot(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [page, setPage] = useState(1);
  const [dpi, setDpi] = useState<'96' | '150' | '300'>('150');
  const [preview, setPreview] = useState<string | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <div className="pdf-row">
        <label className="img-field">Page
          <input className="img-text" type="number" min={1} max={Math.max(1, total)} value={page} onChange={(e) => setPage(Math.min(Math.max(1, Number(e.target.value)), total || 1))} />
        </label>
        <Seg label="Resolution" value={dpi} onChange={setDpi} options={[{ value: '96', label: '96 dpi' }, { value: '150', label: '150 dpi' }, { value: '300', label: '300 dpi' }]} />
      </div>
      {preview && <img className="pdf-preview" src={preview} alt="Page preview" decoding="async" />}
      {error && <p className="pdf-err">{error}</p>}
      <div className="pdf-row">
        <Btn disabled={busy} onClick={() => void run(async () => {
          const c = await renderPage(doc, page, 96);
          setPreview(c.toDataURL());
        })}>Preview</Btn>
        <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
          const { blob } = await renderPageBlob(doc, page, 'image/png', Number(dpi));
          const name = makeResultName(doc.name, `p${page}`, 'png');
          setOut({ name, blob });
        })}>{busy ? 'Rendering…' : `Capture page ${page}`}</Btn>
        {out && (
          <Btn onClick={() => void p.ctx.copy(out.blob, out.name)}>Copy PNG</Btn>
        )}
      </div>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* -------------------------------- compare --------------------------------- */

export function Compare(p: PanelProps) {
  const pdfs = p.docs.filter((d) => d.kind === 'pdf');
  const { busy, error, run } = useRunner(p.ctx);
  const [page, setPage] = useState(1);
  const [imgs, setImgs] = useState<{ a: string; b: string; diff: string; pct: number } | null>(null);
  const [view, setView] = useState<'side' | 'wipe' | 'diff'>('side');
  if (pdfs.length < 2) return <ToolHead meta={p.meta}><NeedsFile want="Drop two PDFs above; their pages are compared one by one." /></ToolHead>;
  const [a, b] = pdfs;
  return (
    <ToolHead meta={p.meta}>
      <div className="pdf-row">
        <span className="pdf-hint">A: <strong>{a.name}</strong> vs B: <strong>{b.name}</strong></span>
        <Btn small disabled={page <= 1} onClick={() => { setImgs(null); setPage((n) => n - 1); }} ariaLabel="Previous page">‹</Btn>
        <span className="mono">page {page}</span>
        <Btn small disabled={busy} onClick={() => { setImgs(null); setPage((n) => n + 1); }} ariaLabel="Next page">›</Btn>
        <Seg label="View" value={view} onChange={setView} options={[{ value: 'side', label: 'Side by side' }, { value: 'diff', label: 'Changed pixels' }]} />
      </div>
      {busy && <p className="pdf-hint">Rendering and diffing locally…</p>}
      {error && <p className="pdf-err">{error}</p>}
      {imgs && (
        <>
          <p className="pdf-hint" data-testid="compare-pct">{(imgs.pct * 100).toFixed(2)}% of sampled pixels differ.</p>
          {view === 'side' ? (
            <div className="pdfc__pair">
              <img src={imgs.a} alt="document A" /><img src={imgs.b} alt="document B" />
            </div>
          ) : (
            <img className="pdf-preview" src={imgs.diff} alt="diff overlay" />
          )}
        </>
      )}
      {!imgs && !busy && (
        <Btn kind="accent" onClick={() => run(async () => {
          const dpi = p.ctx.lowResource ? 72 : 96;
          const d = await diffPages(a, b, page, dpi);
          const ca = await renderPage(a, page, dpi);
          const cb = await renderPage(b, page, dpi);
          setImgs({ a: ca.toDataURL(), b: cb.toDataURL(), diff: d.canvas.toDataURL(), pct: d.fraction });
        })}>Compare page {page}</Btn>
      )}
    </ToolHead>
  );
}
