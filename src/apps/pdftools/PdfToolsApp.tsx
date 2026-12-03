import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { AppProps } from '@/types';
import { Button, EmptyState, Icon } from '@/components/ui';
import { vfs } from '@/services/vfs';
import { useMachine } from '@/services/machine';
import { downloadBlob } from '@/services/backup';

/* ---------------------------------------------------------------------------
   PDF tools — merge, split, rotate, prune, stamp and edit metadata. Everything
   runs on the device with pdf-lib; no file is ever uploaded.
   ------------------------------------------------------------------------- */

interface Loaded {
  id: string;
  name: string;
  bytes: Uint8Array;
  pages: number;
  size: number;
}

type Action = 'merge' | 'pages' | 'rotate' | 'stamp' | 'info';

const parseRanges = (input: string, total: number): number[] => {
  const out: number[] = [];
  for (const part of input.split(',')) {
    const chunk = part.trim();
    if (!chunk) continue;
    const [from, to] = chunk.split('-').map((n) => Number(n.trim()));
    if (Number.isNaN(from)) continue;
    if (to === undefined || Number.isNaN(to)) {
      if (from >= 1 && from <= total) out.push(from - 1);
      continue;
    }
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) if (i >= 1 && i <= total) out.push(i - 1);
  }
  return out;
};

export default function PdfToolsApp({ props, setTitle }: AppProps) {
  const [docs, setDocs] = useState<Loaded[]>([]);
  const [action, setAction] = useState<Action>('merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ranges, setRanges] = useState('1-3');
  const [drop, setDrop] = useState('');
  const [rotation, setRotation] = useState(90);
  const [stamp, setStamp] = useState({ text: 'Reviewed', size: 48, opacity: 20, rotate: 30 });
  const [meta, setMeta] = useState({ title: '', author: '' });
  const [info, setInfo] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => setTitle('PDF tools'), [setTitle]);

  const addFiles = async (files: FileList | File[]) => {
    setError('');
    const next: Loaded[] = [];
    for (const file of Array.from(files)) {
      if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
        setError(`"${file.name}" is not a PDF.`);
        continue;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        next.push({ id: `pdf-${++seq.current}`, name: file.name, bytes, pages: doc.getPageCount(), size: file.size });
      } catch (err) {
        setError(`"${file.name}" could not be opened: ${(err as Error).message}`);
      }
    }
    if (next.length) setDocs((list) => [...list, ...next]);
  };

  // Files / the terminal can hand us a document directly.
  useEffect(() => {
    const nodeId = typeof props.nodeId === 'string' ? props.nodeId : null;
    if (!nodeId) return;
    void vfs.readBlob(nodeId).then(async (blob) => {
      if (!blob) return;
      const file = new File([blob], vfs.get(nodeId)?.name ?? 'document.pdf', { type: 'application/pdf' });
      await addFiles([file]);
    });
  }, [props.nodeId]);

  const total = useMemo(() => docs.reduce((sum, d) => sum + d.pages, 0), [docs]);

  const output = async (make: (out: PDFDocument) => Promise<void> | void) => {
    const out = await PDFDocument.create();
    await make(out);
    return new Uint8Array(await out.save());
  };

  const deliver = async (bytes: Uint8Array, name: string) => {
    const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
    downloadBlob(blob, name);
    const downloads = vfs.children('root').find((n) => n.name === 'Downloads');
    await vfs.createFile(downloads?.id ?? 'root', new File([blob], name, { type: 'application/pdf' }));
    useMachine.getState().notify({ title: 'PDF ready', body: `${name} — downloaded and saved to Downloads.`, kind: 'success' });
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const merge = () =>
    run(async () => {
      const bytes = await output(async (out) => {
        for (const d of docs) {
          const src = await PDFDocument.load(d.bytes, { ignoreEncryption: true });
          const copied = await out.copyPages(src, src.getPageIndices());
          copied.forEach((p) => out.addPage(p));
        }
      });
      await deliver(bytes, docs.length > 1 ? `merged-${docs.length}-documents.pdf` : 'merged.pdf');
    });

  const extract = () =>
    run(async () => {
      const src = await PDFDocument.load(docs[0].bytes, { ignoreEncryption: true });
      const picked = parseRanges(ranges, src.getPageCount());
      if (!picked.length) throw new Error('No pages matched that range.');
      const bytes = await output(async (out) => {
        (await out.copyPages(src, picked)).forEach((p) => out.addPage(p));
      });
      await deliver(bytes, docs[0].name.replace(/\.pdf$/i, '') + `-pages-${ranges.replace(/\s+/g, '')}.pdf`);
    });

  const prune = () =>
    run(async () => {
      const src = await PDFDocument.load(docs[0].bytes, { ignoreEncryption: true });
      const remove = new Set(parseRanges(drop, src.getPageCount()));
      if (!remove.size) throw new Error('Type the pages to remove, e.g. 2 or 5-7.');
      const keep = src.getPageIndices().filter((i) => !remove.has(i));
      if (!keep.length) throw new Error('That would remove every page.');
      const bytes = await output(async (out) => {
        (await out.copyPages(src, keep)).forEach((p) => out.addPage(p));
      });
      await deliver(bytes, docs[0].name.replace(/\.pdf$/i, '') + '-trimmed.pdf');
    });

  const rotate = () =>
    run(async () => {
      const src = await PDFDocument.load(docs[0].bytes, { ignoreEncryption: true });
      src.getPages().forEach((p) => p.setRotation(degrees((p.getRotation().angle + rotation) % 360)));
      await deliver(new Uint8Array(await src.save()), docs[0].name.replace(/\.pdf$/i, '') + `-rotated-${rotation}.pdf`);
    });

  const stampPdf = () =>
    run(async () => {
      const src = await PDFDocument.load(docs[0].bytes, { ignoreEncryption: true });
      const font = await src.embedFont(StandardFonts.HelveticaBold);
      src.getPages().forEach((page) => {
        const { width, height } = page.getSize();
        page.drawText(stamp.text || ' ', {
          x: width * 0.5 - stamp.text.length * stamp.size * 0.28,
          y: height * 0.45,
          size: stamp.size,
          font,
          opacity: stamp.opacity / 100,
          rotate: degrees(stamp.rotate),
          color: rgb(0.55, 0.1, 0.1),
        });
      });
      await deliver(new Uint8Array(await src.save()), docs[0].name.replace(/\.pdf$/i, '') + '-stamped.pdf');
    });

  const readInfo = () =>
    run(async () => {
      const src = await PDFDocument.load(docs[0].bytes, { ignoreEncryption: true });
      setInfo([
        `Pages: ${src.getPageCount()}`,
        `Title: ${src.getTitle() ?? '—'}`,
        `Author: ${src.getAuthor() ?? '—'}`,
        `Creator: ${src.getCreator() ?? '—'}`,
        `Producer: ${src.getProducer() ?? '—'}`,
        `Created: ${src.getCreationDate()?.toISOString() ?? '—'}`,
        `Modified: ${src.getModificationDate()?.toISOString() ?? '—'}`,
        `Encrypted: ${src.isEncrypted ? 'yes (opened with the password-free reader)' : 'no'}`,
      ]);
      setMeta({ title: src.getTitle() ?? '', author: src.getAuthor() ?? '' });
    });

  const writeMeta = () =>
    run(async () => {
      const src = await PDFDocument.load(docs[0].bytes, { ignoreEncryption: true });
      if (meta.title) src.setTitle(meta.title);
      if (meta.author) src.setAuthor(meta.author);
      src.setModificationDate(new Date());
      await deliver(new Uint8Array(await src.save()), docs[0].name.replace(/\.pdf$/i, '') + '-meta.pdf');
    });

  const single = docs[0];

  return (
    <div className="app pdftools">
      <header className="app__bar">
        <Button size="sm" icon="upload" onClick={() => inputRef.current?.click()}>
          Add PDFs
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <span className="text-xs muted">
          {docs.length} document{docs.length === 1 ? '' : 's'} · {total} pages ·{' '}
          {(docs.reduce((s, d) => s + d.size, 0) / 1024 / 1024).toFixed(1)} MB
        </span>
        <span className="spacer" />
        {docs.length > 0 && (
          <Button size="sm" variant="ghost" icon="trash" onClick={() => setDocs([])}>
            Clear
          </Button>
        )}
      </header>

      {docs.length === 0 ? (
        <div
          className="pdftools__drop"
          onDragOver={(e) => {
            e.preventDefault();
            e.currentTarget.dataset.over = '1';
          }}
          onDragLeave={(e) => delete e.currentTarget.dataset.over}
          onDrop={(e) => {
            e.preventDefault();
            delete e.currentTarget.dataset.over;
            void addFiles(e.dataTransfer.files);
          }}
        >
          <EmptyState
            icon="book"
            title="Drop PDFs here"
            body="Merging, splitting, rotating, stamping and metadata all happen on this device — pdf-lib never sends anything anywhere."
          />
        </div>
      ) : (
        <div className="pdftools__body">
          <aside className="pdftools__list scroll">
            {docs.map((d, i) => (
              <div key={d.id} className="pdftools__row" data-first={i === 0 && action !== 'merge' ? '1' : undefined}>
                <Icon name="file-text" size={15} />
                <span className="grow truncate" title={d.name}>
                  {d.name}
                </span>
                <span className="mono text-xs muted">{d.pages}p</span>
                {i > 0 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Remove ${d.name}`}
                    onClick={() => setDocs((list) => list.filter((x) => x.id !== d.id))}
                  >
                    <Icon name="close" size={12} />
                  </button>
                )}
              </div>
            ))}
          </aside>

          <div className="pdftools__main scroll">
            <div className="pdftools__tabs" role="tablist" aria-label="Operation">
              {(
                [
                  ['merge', 'Merge', 'merge'],
                  ['pages', 'Pages', 'scissors'],
                  ['rotate', 'Rotate', 'rotate-cw'],
                  ['stamp', 'Stamp', 'pin'],
                  ['info', 'Metadata', 'info'],
                ] as [Action, string, string][]
              ).map(([id, label, icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={action === id}
                  className={`chip ${action === id ? 'is-active' : ''}`}
                  onClick={() => setAction(id)}
                >
                  <Icon name={icon} size={13} /> {label}
                </button>
              ))}
            </div>

            {error && <p className="pdftools__error">{error}</p>}

            {action === 'merge' && (
              <p className="pdftools__note">
                {docs.length < 2
                  ? 'Add at least two documents to merge; with one, this re-saves it as a clean copy.'
                  : `Writes ${docs.length} documents into one, in the order listed. ${total} pages total.`}
                <br />
                <Button variant="primary" icon="merge" loading={busy} disabled={busy} onClick={() => void merge()}>
                  Merge {docs.length} into one PDF
                </Button>
              </p>
            )}

            {action === 'pages' && (
              <div className="pdftools__form">
                <label>
                  Keep pages from {single.name}
                  <input className="input mono" value={ranges} onChange={(e) => setRanges(e.target.value)} aria-label="Pages to keep" />
                </label>
                <Button icon="download" loading={busy} onClick={() => void extract()}>
                  Extract as a new PDF
                </Button>
                <hr className="pdftools__rule" />
                <label>
                  Remove pages
                  <input className="input mono" value={drop} placeholder="e.g. 1 or 4-6" onChange={(e) => setDrop(e.target.value)} aria-label="Pages to remove" />
                </label>
                <Button icon="scissors" loading={busy} onClick={() => void prune()}>
                  Remove and save
                </Button>
              </div>
            )}

            {action === 'rotate' && (
              <div className="pdftools__form">
                <span className="text-sm">Rotate every page of {single.name}</span>
                <div className="row">
                  {[90, 180, 270].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      className={`chip ${rotation === deg ? 'is-active' : ''}`}
                      onClick={() => setRotation(deg)}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
                <Button icon="rotate-cw" loading={busy} onClick={() => void rotate()}>
                  Apply {rotation}°
                </Button>
              </div>
            )}

            {action === 'stamp' && (
              <div className="pdftools__form">
                <label>
                  Text
                  <input className="input" value={stamp.text} onChange={(e) => setStamp((s) => ({ ...s, text: e.target.value }))} aria-label="Stamp text" />
                </label>
                <div className="row wrap">
                  <label className="pdftools__mini">
                    Size {stamp.size}
                    <input
                      className="slider"
                      type="range"
                      min={12}
                      max={120}
                      value={stamp.size}
                      aria-label="Stamp size"
                      onChange={(e) => setStamp((s) => ({ ...s, size: Number(e.target.value) }))}
                    />
                  </label>
                  <label className="pdftools__mini">
                    Opacity {stamp.opacity}%
                    <input
                      className="slider"
                      type="range"
                      min={5}
                      max={100}
                      value={stamp.opacity}
                      aria-label="Stamp opacity"
                      onChange={(e) => setStamp((s) => ({ ...s, opacity: Number(e.target.value) }))}
                    />
                  </label>
                  <label className="pdftools__mini">
                    Angle {stamp.rotate}°
                    <input
                      className="slider"
                      type="range"
                      min={-90}
                      max={90}
                      value={stamp.rotate}
                      aria-label="Stamp angle"
                      onChange={(e) => setStamp((s) => ({ ...s, rotate: Number(e.target.value) }))}
                    />
                  </label>
                </div>
                <Button icon="pin" loading={busy} onClick={() => void stampPdf()}>
                  Stamp every page
                </Button>
              </div>
            )}

            {action === 'info' && (
              <div className="pdftools__form">
                <Button icon="info" onClick={() => void readInfo()}>
                  Read metadata
                </Button>
                {info.length > 0 && (
                  <pre className="pdftools__info mono">{info.join('\n')}</pre>
                )}
                <hr className="pdftools__rule" />
                <label>
                  Title
                  <input className="input" value={meta.title} onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))} aria-label="Document title" />
                </label>
                <label>
                  Author
                  <input className="input" value={meta.author} onChange={(e) => setMeta((m) => ({ ...m, author: e.target.value }))} aria-label="Document author" />
                </label>
                <Button icon="save" loading={busy} onClick={() => void writeMeta()}>
                  Save with new metadata
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
