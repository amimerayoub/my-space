/* PDF Convert: things FROM pdf. Rendering paths go through pdf.js locally;
   embedded-image extraction pulls the original streams out of the file, so
   the JPG that was put in is the JPG that comes out. */

import { useState } from 'react';
import { Btn, NeedsFile, OutputBar, RangeField, Seg, ToolHead, fmtPages, pickDoc, usePageCount, useRunner, type Output, type PanelProps } from '../ui/common';
import { renderPageBlob } from '../engine/render';
import { parseRanges, rangePages } from '../engine/ranges';
import { openLibDoc } from '../engine/io';
import { loadPdfLib } from '../engine/loader';
import { extractText } from '../engine/text';
import { inflateSync } from 'fflate';

type ImgFmt = 'png' | 'jpg' | 'webp';
const MIME: Record<ImgFmt, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/* ------------------------------ pdf to images ------------------------------ */

export function PdfToImages(p: PanelProps, fixed?: ImgFmt) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [fmt, setFmt] = useState<ImgFmt>(fixed ?? 'png');
  const [dpi, setDpi] = useState<'96' | '150' | '300'>('150');
  const [pages, setPages] = useState('');
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want={fixed ? `Drop a PDF above; pages export as ${fixed.toUpperCase()}.` : 'Drop a PDF above.'} /></ToolHead>;
  const r = pages.trim() ? parseRanges(pages, total, true) : null;
  const want = r?.ok ? rangePages(r.ranges) : Array.from({ length: total }, (_, i) => i);
  const max = p.ctx.lowResource ? 20 : 100;
  return (
    <ToolHead meta={p.meta}>
      {!fixed && (
        <Seg label="Format" value={fmt} onChange={setFmt} options={[{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }]} />
      )}
      <Seg label="Resolution" value={dpi} onChange={setDpi} options={[{ value: '96', label: 'Screen' }, { value: '150', label: 'Print draft' }, { value: '300', label: 'High (300 dpi)' }]} />
      <RangeField total={total} value={pages} onChange={setPages} />
      <p className="pdf-hint">{fmtPages(want, total)} of {total || '?'} pages → {want.length} file(s){want.length > max ? ` (cap ${max} in this mode, split the rest with Page Tools)` : ''}.</p>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !total} onClick={() => run(async () => {
        const stem = doc.name.replace(/\.pdf$/i, '') || 'page';
        const list = want.slice(0, max);
        const files: { name: string; blob: Blob }[] = [];
        for (const i of list) {
          const { blob } = await renderPageBlob(doc, i + 1, MIME[fmt] as any, Number(dpi), fmt === 'png' ? undefined : 0.92);
          files.push({ name: `${stem}-p${String(i + 1).padStart(2, '0')}.${fmt === 'webp' ? 'webp' : fmt}`, blob });
        }
        const name = files.length === 1 ? files[0].name : `${stem}-images.zip`;
        setOut({ name, blob: files[0].blob, files: files.length > 1 ? files : undefined });
        p.ctx.notify({ title: 'Exported', body: `${files.length} image(s) rendered locally.`, kind: 'success' });
      })}>{busy ? 'Rendering…' : 'Export images'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

export const PdfToJpg = (p: PanelProps) => PdfToImages(p, 'jpg');
export const PdfToPng = (p: PanelProps) => PdfToImages(p, 'png');
export const PdfToWebp = (p: PanelProps) => PdfToImages(p, 'webp');

/* ------------------------------- pdf to text/ html ------------------------------- */

export function PdfToText(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [progress, setProgress] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above. Scanned (image-only) PDFs have no text to extract." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      {busy && <p className="pdf-hint">Reading {Math.round(progress * 100)}%</p>}
      {text != null && (
        <>
          <p className="pdf-hint" data-testid="txt-stats">{text.split(/\s+/).filter(Boolean).length} words · {text.length} characters · plain text, page breaks kept.</p>
          <textarea className="pdf-txtout mono" readOnly value={text.slice(0, 20000)} aria-label="Extracted text preview" />
        </>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <div className="pdf-row">
        <Btn kind="accent" disabled={busy || !total} onClick={() => run(async () => {
          setProgress(0);
          const t = await extractText(doc, (d, n) => setProgress(d / n));
          setText(t);
          const name = doc.name.replace(/\.pdf$/i, '') + '.txt';
          setOut({ name, blob: new Blob([t], { type: 'text/plain' }) });
        })}>{busy ? 'Extracting…' : 'Extract text'}</Btn>
        {text && <Btn onClick={() => void p.ctx.copy(new Blob([text], { type: 'text/plain' }), 'text')}>Copy</Btn>}
      </div>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function PdfToHtml(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const total = usePageCount(doc) ?? 0;
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">A clean, readable HTML file: text blocks as paragraphs, one section per page, inline CSS. Not a pixel-exact replica - a document to reflow and edit.</p>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !total} onClick={() => run(async () => {
        const t = await extractText(doc);
        const pagesHtml = t.split('\f').map((pg) => `<section>\n${pg.split('\n').map((ln) => `<p>${esc(ln)}</p>`).join('\n')}\n</section>`).join('\n');
        const html = `<!doctype html>\n<meta charset="utf-8">\n<title>${esc(doc.name)}</title>\n<style>body{max-width:48em;margin:2em auto;font:15px/1.6 system-ui;color:#14161a}section{page-break-after:always;border-bottom:1px solid #ddd;margin-bottom:2em}p{margin:.35em 0}</style>\n<h1>${esc(doc.name.replace(/\.pdf$/i, ''))}</h1>\n${pagesHtml}\n`;
        setOut({ name: doc.name.replace(/\.pdf$/i, '') + '.html', blob: new Blob([html], { type: 'text/html' }) });
      })}>{busy ? 'Building…' : 'Create HTML'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* --------------------------- embedded image pull --------------------------- */

export function ExtractImages(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [report, setReport] = useState<{ kept: number; skipped: number } | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above; its embedded photos come out byte-identical when possible." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">JPEGs and JP2s are pulled from the file untouched. Flate-compressed bitmaps are rebuilt as PNG. Masks and exotic color spaces are skipped and counted.</p>
      {report && <p className="pdf-hint" data-testid="extract-report">{report.kept} image(s) extracted · {report.skipped} skipped (masks/other color spaces)</p>}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const lib = await loadPdfLib();
        const { PDFName } = lib as any;
        const d = await openLibDoc(doc.bytes);
        const files: { name: string; blob: Blob }[] = [];
        let skipped = 0;
        const stem = doc.name.replace(/\.pdf$/i, '') || 'pdf';
        for (let pi = 0; pi < d.getPageCount(); pi++) {
          const page = d.getPage(pi);
          const res = page.node?.lookup?.(PDFName.of('Resources'));
          const xobjs = res?.lookup?.(PDFName.of('XObject'));
          if (!xobjs?.keys) continue;
          for (const key of xobjs.keys()) {
            const obj = xobjs.get(key);
            const img = d.context?.lookup?.(obj) ?? obj;
            try {
              const subtype = String(img.lookup?.(PDFName.of('Subtype')) ?? '');
              if (subtype !== '/Image') continue;
              const filter = String(img.lookup?.(PDFName.of('Filter')) ?? '');
              const contents: Uint8Array | undefined = img.contents;
              if (!contents) {
                skipped += 1;
                continue;
              }
              if (filter.includes('/DCTDecode')) files.push({ name: `${stem}-p${pi + 1}-${files.length + 1}.jpg`, blob: new Blob([contents], { type: 'image/jpeg' }) });
              else if (filter.includes('/JPXDecode')) files.push({ name: `${stem}-p${pi + 1}-${files.length + 1}.jp2`, blob: new Blob([contents], { type: 'image/jp2' }) });
              else if (filter.includes('/FlateDecode')) {
                const rebuilt = await flateImageToPng(img, contents);
                if (rebuilt) files.push({ name: `${stem}-p${pi + 1}-${files.length + 1}.png`, blob: rebuilt });
                else skipped += 1;
              } else skipped += 1;
            } catch {
              skipped += 1;
            }
          }
        }
        setReport({ kept: files.length, skipped });
        if (!files.length) {
          p.ctx.notify({ title: 'No extractable images', body: 'This PDF draws shapes or embeds unsupported filters; try PDF to PNG (renders pages instead).', kind: 'info' });
          return;
        }
        const name = files.length === 1 ? files[0].name : `${stem}-images.zip`;
        setOut({ name, blob: files[0].blob, files: files.length > 1 ? files : undefined });
      })}>{busy ? 'Extracting…' : 'Extract embedded images'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

async function flateImageToPng(img: any, contents: Uint8Array): Promise<Blob | null> {
  const { PDFName } = (await loadPdfLib()) as any;
  const w = Number(img.lookup?.(PDFName.of('Width'))?.toString?.() ?? 0);
  const h = Number(img.lookup?.(PDFName.of('Height'))?.toString?.() ?? 0);
  const bpc = Number(img.lookup?.(PDFName.of('BitsPerComponent'))?.toString?.() ?? 8);
  const cs = String(img.lookup?.(PDFName.of('ColorSpace')) ?? '');
  if (!w || !h || w * h > 64e6) return null;
  let raw: Uint8Array;
  try {
    raw = inflateSync(contents);
  } catch {
    return null;
  }
  const chans = cs.includes('/DeviceRGB') ? 3 : cs.includes('/DeviceGray') ? 1 : 0;
  if (!chans || bpc !== 8) return null;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    if (chans === 3) {
      rgba[i * 4] = raw[i * 3];
      rgba[i * 4 + 1] = raw[i * 3 + 1];
      rgba[i * 4 + 2] = raw[i * 3 + 2];
    } else {
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = raw[i];
    }
    rgba[i * 4 + 3] = 255;
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.putImageData(new ImageData(rgba, w, h), 0, 0);
  return new Promise<Blob | null>((res) => c.toBlob((b) => res(b), 'image/png'));
}
