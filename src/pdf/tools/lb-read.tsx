/* PDF Lab: the quick readers. Metadata in/out, page/version reports - all
   from the already-loaded bytes, no rendering, instant. */

import { useState } from 'react';
import { Btn, NeedsFile, OutputBar, ToolHead, pickDoc, useRunner, type Output, type PanelProps } from '../ui/common';
import { headerInfo, pageSizes, paperName, readInfo } from '../engine/inspect';
import { loadPdfLib } from '../engine/loader';
import { openLibDoc, pdfBlob, makeResultName } from '../engine/io';

const jsonOut = (name: string, data: unknown): Output => ({ name, blob: new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }) });

function Table({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <table className="pdf-table">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th scope="row">{k}</th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ------------------------------- metadata ---------------------------------- */

export function Metadata(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [info, setInfo] = useState<Record<string, string> | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to read its document properties." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      {busy && <p className="pdf-hint">Reading…</p>}
      {info && (
        <div data-testid="meta-table">
          <Table
            rows={[
              ...Object.entries(info).map((e) => e as [string, React.ReactNode]),
              ['PDF version', headerInfo(doc.bytes).version],
              ['Encrypted', headerInfo(doc.bytes).encrypted ? 'yes - open with PDF Studio after unlocking' : 'no'],
              ['File size', `${(doc.size / 1024).toFixed(1)} KB`],
            ]}
          />
        </div>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <div className="pdf-row">
        <Btn kind="accent" disabled={busy} onClick={() => run(async () => setInfo(await readInfo(doc.bytes)))}>{busy ? 'Reading…' : 'Read metadata'}</Btn>
        {info && <Btn onClick={() => setOut(jsonOut(makeResultName(doc.name, 'metadata', 'json'), info))}>Download JSON</Btn>}
      </div>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

export function RemoveMetadata(p: PanelProps) {
  const docs = p.docs.filter((d) => d.kind === 'pdf');
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  if (!docs.length) return <ToolHead meta={p.meta}><NeedsFile want="Drop PDFs above; author, title, dates and producer get zeroed. Batch-friendly." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">{docs.length} file(s) queued. Page content and forms are untouched.</p>
      {before && <p className="pdf-hint" data-testid="was-meta">Was: {before}</p>}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const first = docs[0];
        setBefore(JSON.stringify(await readInfo(first.bytes)));
        const results: { name: string; blob: Blob }[] = [];
        for (const d of docs) {
          const lib = await openLibDoc(d.bytes);
          lib.setTitle(undefined); lib.setAuthor(undefined); lib.setSubject(undefined);
          lib.setKeywords(undefined); lib.setCreator(undefined); lib.setProducer(undefined);
          try { lib.setCreationDate(undefined); lib.setModificationDate(undefined); } catch { /* some builds need null */ }
          const bytes = await lib.save({ useObjectStreams: true });
          results.push({ name: makeResultName(d.name, 'clean'), blob: pdfBlob(bytes) });
        }
        if (results.length === 1) setOut({ name: results[0].name, blob: results[0].blob });
        else setOut({ name: 'metadata-stripped.zip', blob: results[0].blob, files: results });
        p.ctx.notify({ title: 'Metadata removed', body: `${results.length} file(s) cleaned.`, kind: 'success' });
      })}>{busy ? 'Cleaning…' : `Strip metadata (${docs.length})`}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* ---------------------------- counter / version ---------------------------- */

export function PageCounter(p: PanelProps) {
  const docs = p.docs.filter((d) => d.kind === 'pdf');
  const { busy, error, run } = useRunner(p.ctx);
  const [rows, setRows] = useState<{ name: string; pages: number }[] | null>(null);
  if (!docs.length) return <ToolHead meta={p.meta}><NeedsFile want="Drop PDFs above - this counts pages across all of them." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      {rows && (
        <div data-testid="count-table">
          <Table rows={rows.map((r) => [r.name, String(r.pages)])} />
          <p className="pdf-hint"><strong>{rows.reduce((a, b) => a + b.pages, 0)}</strong> pages total · {rows.length} files.</p>
        </div>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const { PDFDocument } = await loadPdfLib();
        void PDFDocument;
        setRows(await Promise.all(docs.map(async (d) => ({ name: d.name, pages: (await openLibDoc(d.bytes)).getPageCount() }))));
      })}>{busy ? 'Counting…' : 'Count pages'}</Btn>
    </ToolHead>
  );
}

export function VersionChecker(p: PanelProps) {
  const docs = p.docs.filter((d) => d.kind === 'pdf');
  if (!docs.length) return <ToolHead meta={p.meta}><NeedsFile want="Drop PDFs above to check their spec versions." /></ToolHead>;
  const rows = docs.map((d) => {
    const h = headerInfo(d.bytes);
    return { d, h };
  });
  const oldest = rows.reduce((a, b) => (parseFloat(a.h.version) <= parseFloat(b.h.version) ? a : b), rows[0]);
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">The header version is what producers declare; feature-level truth can be higher (PDF 2.0 files often say 1.7).</p>
      <div data-testid="ver-table">
        <Table
          rows={rows.map(({ d, h }) => [
            d.name,
            <>
              PDF <strong>{h.version}</strong>
              {h.encrypted && ' · encrypted'}
              {h.linearized && ' · web-optimized'}
            </>,
          ])}
        />
      </div>
      <p className="pdf-hint">Most conservative file: {oldest.d.name} ({oldest.h.version}). Sharing with old readers? That one sets the bar.</p>
    </ToolHead>
  );
}

/* -------------------------- sizes & orientation ---------------------------- */

export function SizesOrientation(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [rows, setRows] = useState<{ w: number; h: number; rot: number }[] | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to measure every page." /></ToolHead>;
  const paper = rows ? [...new Set(rows.map((r) => paperName(Math.min(r.w, r.h), Math.max(r.w, r.h))))] : [];
  const mixed = rows ? new Set(rows.map((r) => `${Math.round(r.w)}x${Math.round(r.h)}`)).size > 1 : false;
  return (
    <ToolHead meta={p.meta}>
      {rows && (
        <div data-testid="orient">
          <p className="pdf-hint">{rows.length} pages · {paper.join(', ')} · {mixed ? <strong style={{ color: 'var(--warning, #ffb454)' }}>mixed page sizes detected</strong> : 'uniform'} · {rows.filter((r) => r.h >= r.w).length} portrait / {rows.filter((r) => r.w > r.h).length} landscape</p>
          <Table rows={rows.slice(0, 40).map((r, i) => [`page ${i + 1}`, `${Math.round(r.w)} × ${Math.round(r.h)} pt (${paperName(r.w, r.h)}, ${r.h >= r.w ? 'portrait' : 'landscape'}${r.rot ? `, rot ${r.rot}` : ''})`])} />
        </div>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <div className="pdf-row">
        <Btn kind="accent" disabled={busy} onClick={() => run(async () => setRows(await pageSizes(doc.bytes)))}>{busy ? 'Measuring…' : 'Measure pages'}</Btn>
        {rows && <Btn onClick={() => setOut(jsonOut(makeResultName(doc.name, 'page-sizes', 'json'), rows.map((r, i) => ({ page: i + 1, ...r, paper: paperName(r.w, r.h), orientation: r.h >= r.w ? 'portrait' : 'landscape' }))))}>Download JSON</Btn>}
      </div>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}
