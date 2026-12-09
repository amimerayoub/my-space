/* PDF Convert: things TO pdf. Local writers only - images, text/markdown/
   html, basic Office conversion, and two honest compression modes. */

import { useState } from 'react';
import { Btn, NeedsFile, NumSlider, OutputBar, Seg, SizeEstimate, Toggle, ToolHead, pickDoc, useRunner, type Output, type PanelProps } from '../ui/common';
import { loadPdfLib } from '../engine/loader';
import { openLibDoc, makeResultName, pdfBlob } from '../engine/io';
import { htmlToPaper, markdownToPaper, paperToPdf, textToPaper } from '../engine/paper';
import { docxToPaper, pptxToPaper } from '../engine/office';
import { renderPage } from '../engine/render';
import { docBytes } from '../engine/io';

async function keepOut(p: PanelProps, o: Output) {
  const b = new Uint8Array(await o.blob.arrayBuffer());
  const { PDFDocument } = await loadPdfLib();
  const d = await PDFDocument.load(b.slice());
  p.setDocs([...p.docs.filter((x) => x.name !== o.name), { id: `pdf-out-${Math.random().toString(36).slice(2)}`, name: o.name, bytes: b, pages: d.getPageCount(), size: b.length, kind: 'pdf' }]);
}

/* ------------------------------ images to pdf ------------------------------ */

export function ImagesToPdf(p: PanelProps) {
  const imgs = p.docs.filter((d) => d.kind === 'image');
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [fit, setFit] = useState<'native' | 'a4'>('a4');
  const [landscape, setLandscape] = useState(false);
  if (!imgs.length) return <ToolHead meta={p.meta}><NeedsFile want="Drop images above (JPG, PNG, WebP, GIF...). Each one becomes a page." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">{imgs.length} image(s): {imgs.map((i) => i.name).slice(0, 5).join(', ')}{imgs.length > 5 ? ' …' : ''}</p>
      <Seg label="Page size" value={fit} onChange={setFit} options={[{ value: 'a4', label: 'Fit to A4' }, { value: 'native', label: 'Image size' }]} />
      {fit === 'a4' && <Toggle label="A4 landscape" checked={landscape} onChange={setLandscape} />}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const { PDFDocument } = await loadPdfLib();
        const doc = await PDFDocument.create();
        for (const im of imgs) {
          const bytes = await docBytes(im);
          let img: any;
          try {
            img = await (isPng(bytes) ? doc.embedPng(bytes) : doc.embedJpg(bytes));
          } catch {
            img = await rasterEmbed(doc, im);
          }
          if (fit === 'a4') {
            const [w, h] = landscape ? [841.89, 595.28] : [595.28, 841.89];
            const np = doc.addPage([w, h]);
            const s = Math.min((w - 48) / img.width, (h - 48) / img.height);
            np.drawImage(img, { x: (w - img.width * s) / 2, y: (h - img.height * s) / 2, width: img.width * s, height: img.height * s });
          } else {
            const np = doc.addPage([img.width, img.height]);
            np.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
          }
        }
        const bytes = await doc.save({ useObjectStreams: true });
        const name = makeResultName(imgs[0].name, 'pdf', 'pdf').replace('-pdf.pdf', '.pdf');
        setOut({ name, blob: pdfBlob(bytes) });
        p.ctx.notify({ title: 'PDF built', body: `${imgs.length} page(s) from images.`, kind: 'success' });
      })}>{busy ? 'Building…' : `Create PDF (${imgs.length} page${imgs.length > 1 ? 's' : ''})`}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keepOut(p, o)} />
    </ToolHead>
  );
}

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** WebP/GIF/BMP: rasterize through canvas to PNG, then embed. */
async function rasterEmbed(doc: any, d: { file?: File; bytes: Uint8Array; name: string }): Promise<any> {
  const blob = d.file ?? new Blob([d.bytes as unknown as BlobPart]);
  const bmp = await createImageBitmap(blob as Blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  const png = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));
  const bytes = new Uint8Array(await png.arrayBuffer());
  return doc.embedPng(bytes);
}

/* ------------------------- text / md / html to pdf ------------------------- */

export function DocsToPdf(p: PanelProps) {
  const files = p.docs.filter((d) => d.kind === 'text');
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [size, setSize] = useState(11);
  const [paper, setPaper] = useState<'a4' | 'letter'>('a4');
  if (!files.length) return <ToolHead meta={p.meta}><NeedsFile want="Drop .txt, .md or .html files above. Each becomes its own PDF." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">{files.map((f) => f.name).slice(0, 6).join(', ')}{files.length > 6 ? ' …' : ''}</p>
      <NumSlider label="Body size" value={size} min={8} max={16} unit=" pt" onChange={setSize} />
      <Seg label="Paper" value={paper} onChange={setPaper} options={[{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }]} />
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const [w, h] = paper === 'a4' ? [595.28, 841.89] : [612, 792];
        const many = files.length > 1;
        const filesOut: { name: string; blob: Blob }[] = [];
        for (const f of files) {
          const raw = await (f.file ? f.file.text() : new TextDecoder().decode(f.bytes));
          const blocks = /\.html?$/i.test(f.name) || /<html[\s>]/i.test(raw.slice(0, 400)) ? htmlToPaper(raw) : /\.(md|markdown)$/i.test(f.name) ? markdownToPaper(raw) : textToPaper(raw);
          const bytes = await paperToPdf(blocks, { w, h, size });
          const name = (f.name.replace(/\.[^.]+$/, '') || 'document') + '.pdf';
          filesOut.push({ name, blob: pdfBlob(bytes) });
        }
        if (!many) setOut({ name: filesOut[0].name, blob: filesOut[0].blob });
        else setOut({ name: 'converted.zip', blob: filesOut[0].blob, files: filesOut });
        p.ctx.notify({ title: 'Converted', body: `${filesOut.length} PDF(s) typeset locally.`, kind: 'success' });
      })}>{busy ? 'Typesetting…' : 'Convert to PDF'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={manyGuard((o) => void keepOut(p, o))} />
    </ToolHead>
  );
}

function manyGuard(fn: (o: Output) => void) {
  return (o: Output) => {
    if (o.files) return;
    fn(o);
  };
}

/* ------------------------------ office to pdf ------------------------------ */

export function OfficeToPdf(p: PanelProps, kind: 'word' | 'ppt') {
  const want = kind === 'word' ? /\.docx$/i : /\.pptx$/i;
  const files = p.docs.filter((d) => want.test(d.name));
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  if (!files.length) return <ToolHead meta={p.meta}><NeedsFile want={kind === 'word' ? 'Drop .docx files above (legacy .doc is not readable in a browser).' : 'Drop .pptx files above (legacy .ppt is not readable in a browser).'} /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <div className="pdf-note" role="note">
        <strong>Basic conversion.</strong> Text, headings, lists and embedded images come over; tables, columns, charts and exact positioning do not. For layout-perfect files, export PDF from your office suite and use Compress instead.
      </div>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const first = files[0];
        const bytes = await docBytes(first);
        const blocks = kind === 'word' ? docxToPaper(bytes) : pptxToPaper(bytes);
        const pdf = await paperToPdf(blocks, {});
        setOut({ name: (first.name.replace(/\.(docx|pptx)$/i, '') || 'document') + '.pdf', blob: pdfBlob(pdf) });
        p.ctx.notify({ title: 'Converted', body: `${blocks.length} blocks typeset from ${first.name}.`, kind: 'success' });
      })}>{busy ? 'Converting…' : 'Convert to PDF'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keepOut(p, o)} />
    </ToolHead>
  );
}

export const WordToPdf = (p: PanelProps) => OfficeToPdf(p, 'word');
export const PowerPointToPdf = (p: PanelProps) => OfficeToPdf(p, 'ppt');

/* ------------------------------- compress --------------------------------- */

export function Compress(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [mode, setMode] = useState<'light' | 'medium'>('light');
  const [before, setBefore] = useState<number | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <Seg label="Mode" value={mode} onChange={setMode} options={[{ value: 'light', label: 'Light (keep text)' }, { value: 'medium', label: 'Medium (re-render 150 dpi)' }]} />
      <p className="pdf-hint">{mode === 'light' ? 'Re-saves with object streams and drops dead references: vector text and search survive. Modest gains on already-optimized files.' : 'Every page becomes a 150 dpi image page: small files, but text stops being selectable/searchable.'}</p>
      {before != null && out && <SizeEstimate before={before} after={out.blob.size} />}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        setBefore(doc.size);
        let bytes: Uint8Array;
        if (mode === 'light') {
          const lib = await openLibDoc(doc.bytes);
          bytes = await lib.save({ useObjectStreams: true });
        } else {
          const { PDFDocument } = await loadPdfLib();
          const src = await openLibDoc(doc.bytes);
          const outDoc = await PDFDocument.create();
          const n = src.getPageCount() as number;
          for (let i = 0; i < n; i++) {
            const { width, height } = src.getPage(i).getSize();
            const c = await renderPage(doc, i + 1, 150);
            const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.72));
            const img = await outDoc.embedJpg(new Uint8Array(await png.arrayBuffer()));
            const np = outDoc.addPage([width, height]);
            np.drawImage(img, { x: 0, y: 0, width, height });
          }
          bytes = await outDoc.save({ useObjectStreams: true });
        }
        const name = makeResultName(doc.name, 'compressed');
        setOut({ name, blob: pdfBlob(bytes) });
      })}>{busy ? 'Compressing…' : 'Compress PDF'}</Btn>
      <OutputBar out={out} ctx={p.ctx} onKeep={(o) => void keepOut(p, o)} />
    </ToolHead>
  );
}
