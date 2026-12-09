/* Page Tools: geometry panels - crop, resize to paper, add margins. */

import { useState } from 'react';
import { Btn, NeedsFile, NumSlider, OutputBar, Seg, ToolHead, pickDoc, usePageCount, useRunner, bytesToDoc, type Output, type PanelProps } from '../ui/common';
import { addMargins, cropPages, resizePages } from '../engine/pages';
import { makeResultName, pdfBlob } from '../engine/io';
import { ensurePageCount, pageThumb } from '../engine/render';
const PageSizes: Record<string, [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
  Legal: [612, 1008],
  A5: [419.53, 595.28],
  B5: [498.89, 708.75],
};

const MM = 72 / 25.4;

async function keep(p: PanelProps, o: Output) {
  const bytes = new Uint8Array(await o.blob.arrayBuffer());
  const d = await bytesToDoc(bytes, o.name);
  d.pages = await ensurePageCount(d).catch(() => null);
  p.setDocs([...p.docs.filter((x) => x.name !== o.name), d]);
}

export function Crop(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [top, setTop] = useState(0);
  const [bottom, setBottom] = useState(0);
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(0);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">Crop lines in millimetres from each edge, applied to all {total || '?'} pages. Content outside the box is hidden by the viewer frame; the page stays intact underneath.</p>
      <NumSlider label="Top (mm)" value={top} min={0} max={120} step={1} onChange={setTop} />
      <NumSlider label="Bottom (mm)" value={bottom} min={0} max={120} step={1} onChange={setBottom} />
      <NumSlider label="Left (mm)" value={left} min={0} max={160} step={1} onChange={setLeft} />
      <NumSlider label="Right (mm)" value={right} min={0} max={160} step={1} onChange={setRight} />
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        // cropPages takes a box in page points with origin at the PDF bottom-left
        const src = await cropSource(doc.bytes);
        const w = Math.max(20 * MM, src.w - (left + right) * MM);
        const h = Math.max(20 * MM, src.h - (top + bottom) * MM);
        const bytes = await cropPages(doc.bytes, { x: left * MM, y: bottom * MM, w, h }, []);
        setOut({ name: makeResultName(doc.name, 'cropped'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Cropped', body: 'All pages cropped locally.', kind: 'success' });
      })}>{busy ? 'Cropping…' : 'Crop pages'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </ToolHead>
  );
}

async function cropSource(bytes: Uint8Array): Promise<{ w: number; h: number }> {
  const { openLibDoc } = await import('../engine/io');
  const doc = await openLibDoc(bytes);
  const { width, height } = doc.getPage(0).getSize();
  return { w: width, h: height };
}

export function Resize(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [paper, setPaper] = useState<keyof typeof PageSizes>('A4');
  const [orient, setOrient] = useState<'portrait' | 'landscape'>('portrait');
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <Seg label="Target paper" value={paper} onChange={(v) => setPaper(v as keyof typeof PageSizes)} options={Object.entries(PageSizes).map(([k, v]) => ({ value: k, label: `${k} (${Math.round(v[0])}×${Math.round(v[1])})` }))} />
      <Seg label="Orientation" value={orient} onChange={setOrient} options={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} />
      <p className="pdf-hint">Pages are scaled to fit, centered, vector quality kept.</p>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const [w, h] = PageSizes[paper];
        const t: readonly [number, number] = orient === 'portrait' ? [w, h] : [h, w];
        const bytes = await resizePages(doc.bytes, t);
        setOut({ name: makeResultName(doc.name, paper.toLowerCase()), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Resized', body: `Pages now ${paper} ${orient}.`, kind: 'success' });
      })}>{busy ? 'Resizing…' : 'Resize pages'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </ToolHead>
  );
}

export function Margins(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [mm, setMm] = useState(15);
  const [preview, setPreview] = useState<string | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <NumSlider label="Margin" value={mm} min={2} max={60} step={1} unit=" mm" onChange={setMm} />
      {preview && <img className="pdf-preview" src={preview} alt="First page with new margins" decoding="async" />}
      {error && <p className="pdf-err">{error}</p>}
      <Btn onClick={() => void (async () => {
        try {
          const bytes = await addMargins(doc.bytes, mm * MM);
          const d = await bytesToDoc(bytes, 'preview.pdf');
          setPreview(await pageThumb(d, 1, 200));
        } catch (e) {
          p.ctx.notify({ title: 'Preview failed', body: String((e as Error).message ?? e), kind: 'error' });
        }
      })}>Preview</Btn>
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const bytes = await addMargins(doc.bytes, mm * MM);
        setOut({ name: makeResultName(doc.name, 'margins'), blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'Margins added', body: `${mm} mm on every page.`, kind: 'success' });
      })}>{busy ? 'Adding…' : `Add ${mm} mm margins`}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keep(p, o)} />
    </ToolHead>
  );
}
