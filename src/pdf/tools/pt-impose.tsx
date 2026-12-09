/* Page Tools: imposition - N-up sheets and booklet signatures, all vector. */

import { useState } from 'react';
import { Btn, NeedsFile, OutputBar, Seg, Toggle, ToolHead, pickDoc, usePageCount, useRunner, bytesToDoc, type Output, type PanelProps } from '../ui/common';
import { bookletLeaves, nUpSheets } from '../engine/impose';
import { makeResultName, openLibDoc, pdfBlob } from '../engine/io';
import { loadPdfLib } from '../engine/loader';
import { ensurePageCount } from '../engine/render';

async function keep(p: PanelProps, o: Output) {
  const bytes = new Uint8Array(await o.blob.arrayBuffer());
  const d = await bytesToDoc(bytes, o.name);
  d.pages = await ensurePageCount(d).catch(() => null);
  p.setDocs([...p.docs.filter((x) => x.name !== o.name), d]);
}

/** Build one combined PDF placing given 0-based page groups per sheet. */
async function buildSheets(srcBytes: Uint8Array, sheetPageSets: (number | null)[][], opts: { cols: number; rows: number; gap: number; perSheetLabel: string }): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const src = await openLibDoc(srcBytes);
  const out = await PDFDocument.create();
  const embeds = await out.embedPdf(src, src.getPageCount.call ? Array.from({ length: src.getPageCount() as number }, (_, i) => i) : []);
  const base = src.getPage(0).getSize();
  const cw = (base.width - opts.gap * (opts.cols + 1)) / opts.cols;
  const ch = (base.height - opts.gap * (opts.rows + 1)) / opts.rows;
  for (const set of sheetPageSets) {
    const np = out.addPage([base.width, base.height]);
    set.forEach((idx, slot) => {
      if (idx == null) return;
      const ep = embeds[idx];
      const col = slot % opts.cols;
      const row = Math.floor(slot / opts.cols);
      const scale = Math.min(cw / ep.width, ch / ep.height);
      const dw = ep.width * scale;
      const dh = ep.height * scale;
      const x = opts.gap + col * (cw + opts.gap) + (cw - dw) / 2;
      const y = base.height - opts.gap - (row + 1) * ch - row * opts.gap + (ch - dh) / 2;
      np.drawPage(ep, { x, y, width: dw, height: dh });
    });
  }
  const bytes = await out.save({ useObjectStreams: true });
  return bytes;
}

const GRID: Record<string, [number, number]> = { '2': [2, 1], '4': [2, 2], '6': [3, 2], '9': [3, 3] };

export function NUp(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [per, setPer] = useState<'2' | '4' | '6' | '9'>('2');
  const [flip, setFlip] = useState(true);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  const [cols, rows] = GRID[per];
  const sheets = nUpSheets(total, Number(per));
  return (
    <ToolHead meta={p.meta}>
      <Seg label="Pages per sheet" value={per} onChange={setPer} options={[{ value: '2', label: '2-up' }, { value: '4', label: '4-up' }, { value: '6', label: '6-up' }, { value: '9', label: '9-up' }]} />
      <Toggle label="Read across rows (1 2 / 3 4)" checked={flip} onChange={setFlip} />
      <p className="pdf-hint">{total || '?'} pages → {sheets.length || '?'} sheets of {per} ({cols}×{rows}). Vector quality, not screenshots.</p>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !total} onClick={() => run(async () => {
        const sets = sheets.map((set) => {
          if (flip || rows < 2) return set;
          const out: (number | null)[] = [];
          for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) out.push(set[r * cols + c] ?? null);
          return out;
        });
        const bytes = await buildSheets(doc.bytes, sets, { cols, rows, gap: 10, perSheetLabel: per });
        setOut({ name: makeResultName(doc.name, `${per}-up`), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Imposed', body: `${sheets.length} sheets built.`, kind: 'success' });
      })}>{busy ? 'Imposing…' : `Create ${per}-up`}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </ToolHead>
  );
}

export function Booklet(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  const leaves = bookletLeaves(total);
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">Saddle-stitch layout: {leaves.length} leaf (sheet){leaves.length === 1 ? '' : 's'}, 2 pages per side. Print duplex, fold, staple. Pages pad to a multiple of 4.</p>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !total} onClick={() => run(async () => {
        const sets: (number | null)[][] = [];
        for (const leaf of leaves) sets.push(leaf.front);
        for (const leaf of leaves) sets.push(leaf.back);
        const bytes = await buildSheets(doc.bytes, sets, { cols: 2, rows: 1, gap: 8, perSheetLabel: 'book' });
        setOut({ name: makeResultName(doc.name, 'booklet'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Booklet ready', body: `${sets.length} sheets · front sides first, then backs.`, kind: 'success' });
      })}>{busy ? 'Folding…' : 'Make booklet'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </ToolHead>
  );
}
