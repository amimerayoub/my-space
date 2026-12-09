/* PDF Lab: deep inspectors (image weight, fonts, color spaces, structure,
   attachments, words) plus unlock and the honest engine-pack gate for the
   tier-3 security tools. */

import { useEffect, useState } from 'react';
import { Btn, NeedsFile, OutputBar, Seg, ToolHead, pickDoc, useRunner, type Output, type PanelProps } from '../ui/common';
import { colorSpaceInventory, fontInventory, imageWeight, structureReport, attachmentIndex } from '../engine/inspect';
import { pdfBlob, makeResultName } from '../engine/io';
import { extractText } from '../engine/text';
import { getJsDoc } from '../engine/render';
import { loadPdfLib } from '../engine/loader';
import { renderPage } from '../engine/render';
import { ENGINE_PACKS, onPackChange, packAutoAllowed, packStatus, downloadPack, removePack } from '../packs/manager';

const jsonOut = (name: string, data: unknown): Output => ({ name, blob: new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }) });

/* ------------------------------ size analyzer ------------------------------ */

export function SizeAnalyzer(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [res, setRes] = useState<{ total: number; images: Awaited<ReturnType<typeof imageWeight>> } | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to see what its bytes are made of." /></ToolHead>;
  const imgPct = res ? Math.round((res.images.total / Math.max(1, res.total)) * 100) : 0;
  return (
    <ToolHead meta={p.meta}>
      {busy && <p className="pdf-hint">Counting objects…</p>}
      {res && (
        <div data-testid="size-report">
          <p className="pdf-hint"><strong>{(res.total / 1024).toFixed(1)} KB</strong> file · {res.images.count} embedded image(s) weigh {(res.images.total / 1024).toFixed(1)} KB ({imgPct}%).</p>
          {imgPct > 70 && <p className="pdf-hint">Image-heavy: PDF Convert - Compress (medium) will shrink this a lot.</p>}
          {imgPct < 20 && res.images.count > 0 && <p className="pdf-hint">Mostly vector/text: gains here are modest; that also means text stays selectable after compression.</p>}
          {res.images.biggest && <p className="pdf-hint">Heaviest image: {res.images.biggest.name} · {(res.images.biggest.size / 1024).toFixed(1)} KB.</p>}
          <div className="pdf-bars">
            {res.images.perPage.slice(0, 60).map((b, i) => (
              <span key={i} className="pdf-bar" style={{ height: `${Math.max(4, Math.min(100, (b / Math.max(1, res.total)) * 100))}%` }} title={`page ${i + 1}: ${(b / 1024).toFixed(1)} KB image data`} />
            ))}
          </div>
        </div>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => setRes({ total: doc.size, images: await imageWeight(doc.bytes) }))}>{busy ? 'Analyzing…' : 'Analyze sizes'}</Btn>
    </ToolHead>
  );
}

/* ----------------------------- structure report ---------------------------- */

export function StructureInspector(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [rep, setRep] = useState<ReturnType<typeof structureReport> | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to inspect its skeleton." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      {rep && (
        <div data-testid="struct">
          <p className="pdf-hint">
            PDF {rep.version} · {rep.objectCount} objects · {rep.xrefStreams ? 'cross-reference streams (PDF 1.5+)' : 'classic xref table'} · {rep.linearized ? 'linearized (fast web view)' : 'not linearized'} · {rep.encrypted ? 'encrypted' : 'open'}
          </p>
          <p className="pdf-hint">startxref at byte {rep.startxref}{rep.producer ? ` · producer "${rep.producer}"` : ''}.</p>
          <p className="pdf-hint">{rep.objectCount < 40 ? 'Tiny document - probably one or two pages.' : rep.objectCount > 5000 ? 'Large object graph: expect slower opens on weak devices.' : 'Object count within normal range.'}</p>
        </div>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <div className="pdf-row">
        <Btn kind="accent" disabled={busy} onClick={() => run(async () => setRep(structureReport(doc.bytes)))}>{busy ? 'Scanning…' : 'Inspect structure'}</Btn>
        {rep && <Btn onClick={() => setOut(jsonOut(makeResultName(doc.name, 'structure', 'json'), rep))}>Download JSON</Btn>}
      </div>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* ------------------------------ fonts / colors ----------------------------- */

export function FontInspector(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof fontInventory>> | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to list its fonts." /></ToolHead>;
  const missing = rows?.filter((r) => !r.embedded) ?? [];
  return (
    <ToolHead meta={p.meta}>
      {rows && (
        <div data-testid="fonts">
          <ul className="pdf-list">
            {rows.map((f) => (
              <li key={f.base}>
                <span className="mono">{f.base}</span> · {f.subtype || 'unknown'} · on {f.pages} page(s) ·{' '}
                {f.embedded ? <span className="pdf-ok">embedded</span> : <span className="pdf-warn">NOT embedded - rendering depends on the reader's fonts</span>}
              </li>
            ))}
            {!rows.length && <li>No font resources found (image-only or unstyled text).</li>}
          </ul>
          {!!missing.length && <p className="pdf-hint">{missing.length} font(s) not embedded: if this file must render identically everywhere, print it to PDF from an environment that embeds them.</p>}
        </div>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <div className="pdf-row">
        <Btn kind="accent" disabled={busy} onClick={() => run(async () => setRows(await fontInventory(doc.bytes)))}>{busy ? 'Reading…' : 'List fonts'}</Btn>
        {rows && <Btn onClick={() => setOut(jsonOut(makeResultName(doc.name, 'fonts', 'json'), rows))}>Download JSON</Btn>}
      </div>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

export function ColorInspector(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof colorSpaceInventory>> | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to audit its color spaces (print prep)." /></ToolHead>;
  const cmyk = rows?.find((r) => /CMYK/i.test(r.name));
  return (
    <ToolHead meta={p.meta}>
      {rows && (
        <div data-testid="cs">
          <ul className="pdf-list">
            {rows.map((r) => (
              <li key={r.name}><span className="mono">{r.name}</span> on {r.pages} page(s)</li>
            ))}
          </ul>
          {cmyk && <p className="pdf-hint">CMYK in use - good for print. RGB-heavy file going to print? Expect color shifts at conversion; soft-proof before sending.</p>}
          {!cmyk && <p className="pdf-hint">No CMYK detected: everything is RGB-based - correct for screen, needs conversion for offset print.</p>}
        </div>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => setRows(await colorSpaceInventory(doc.bytes)))}>{busy ? 'Reading…' : 'Audit color spaces'}</Btn>
    </ToolHead>
  );
}

/* ------------------------------- attachments -------------------------------- */

export function Attachments(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [out, setOut] = useState<Output | null>(null);
  const [found, setFound] = useState<number | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above; embedded files (PDF/A attachments, spreadsheets) come out intact." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      {found === 0 && <p className="pdf-hint" data-testid="att-none">This PDF carries no embedded files.</p>}
      {found && found > 0 && !out && <p className="pdf-hint">{found} attachment(s) found.</p>}
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
        const list = await attachmentIndex(doc.bytes);
        setFound(list.length);
        const files: { name: string; blob: Blob }[] = [];
        for (const a of list) {
          const contents: Uint8Array | undefined = a.ref?.contents;
          if (contents) files.push({ name: a.name, blob: new Blob([contents], { type: 'application/octet-stream' }) });
        }
        if (!files.length) {
          p.ctx.notify({ title: 'Nothing to extract', body: 'No embedded files in this PDF.', kind: 'info' });
          return;
        }
        setOut(files.length === 1 ? { name: files[0].name, blob: files[0].blob } : { name: `${doc.name.replace(/\.pdf$/i, '')}-attachments.zip`, blob: files[0].blob, files });
      })}>{busy ? 'Checking…' : 'Look for attachments'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* ------------------------------- word counter ------------------------------ */

export function WordCounter(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [res, setRes] = useState<{ words: number; chars: number; pages: number } | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop a PDF above to count words across it." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      {res && (
        <p className="pdf-hint" data-testid="wordcount">
          <strong>{res.words.toLocaleString()}</strong> words · {res.chars.toLocaleString()} characters · {res.pages} pages · about {Math.max(1, Math.ceil(res.words / 220))} min read aloud.
        </p>
      )}
      {error && <p className="pdf-err">{error}</p>}
      <div className="pdf-row">
        <Btn kind="accent" disabled={busy} onClick={() => run(async () => {
          const t = await extractText(doc);
          const js = await getJsDoc(doc);
          setRes({ words: t.split(/\s+/).filter(Boolean).length, chars: t.length, pages: js.numPages });
        })}>{busy ? 'Reading…' : 'Count words'}</Btn>
        {res && <Btn onClick={() => setOut(jsonOut(makeResultName(doc.name, 'wordcount', 'json'), res))}>Download JSON</Btn>}
      </div>
      <OutputBar out={out} ctx={p.ctx} />
    </ToolHead>
  );
}

/* --------------------------------- unlock ---------------------------------- */

export function UnlockPdf(p: PanelProps) {
  const doc = pickDoc(p.docs);
  const { busy, error, run } = useRunner(p.ctx);
  const [pw, setPw] = useState('');
  const [dpi, setDpi] = useState<'150' | '220'>('150');
  const [out, setOut] = useState<Output | null>(null);
  if (!doc) return <ToolHead meta={p.meta}><NeedsFile want="Drop the locked PDF above plus its open password." /></ToolHead>;
  return (
    <ToolHead meta={p.meta}>
      <label className="img-field">Open password
        <input className="img-text" type="password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="unlock-pw" autoComplete="off" />
      </label>
      <Seg label="Fidelity" value={dpi} onChange={setDpi} options={[{ value: '150', label: '150 dpi (smaller)' }, { value: '220', label: '220 dpi (sharper)' }]} />
      <p className="pdf-hint">Method: the file is opened with your password via pdf.js, then rebuilt page-by-page. Output is unencrypted and printable; text becomes part of the page image (no copy-paste). Nothing is sent anywhere - the password stays in this tab only.</p>
      {error && <p className="pdf-err">{error}</p>}
      <Btn kind="accent" disabled={busy || !pw} onClick={() => run(async () => {
        let js: any;
        try {
          const lib = await import('../engine/loader').then((m) => m.loadPdfJs());
          const bytes = doc.bytes;
          js = await lib.getDocument({ data: bytes.slice(), password: pw, isEvalSupported: false }).promise;
        } catch (e) {
          const msg = String((e as Error).name ?? e);
          throw new Error(msg.includes('Password') ? 'Wrong password (or the file needs the owner password, not the open password).' : `Could not open: ${(e as Error).message}`);
        }
        const n = js.numPages as number;
        const { PDFDocument } = await loadPdfLib();
        const outDoc = await PDFDocument.create();
        for (let i = 1; i <= n; i++) {
          const page = await js.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          page.cleanup();
          const c = await renderPage(doc, i, Number(dpi));
          const jpg = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.8));
          const img = await outDoc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
          const np = outDoc.addPage([vp.width, vp.height]);
          np.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
        }
        const bytes2 = await outDoc.save({ useObjectStreams: true });
        setOut({ name: makeResultName(doc.name, 'unlocked'), blob: pdfBlob(bytes2) });
        p.ctx.notify({ title: 'Unlocked', body: `${n} page(s) rebuilt without protection.`, kind: 'success' });
      })}>{busy ? 'Rebuilding…' : 'Unlock & rebuild'}</Btn>
      <OutputBar out={out} ctx={p.ctx} />
      {busy && <p className="pdf-hint">Rendering page by page; big files take a moment.</p>}
      {error && null}
    </ToolHead>
  );
}

/* --------------------- tier-3 security tools (pack gate) ------------------- */

export function ProtectPdf(p: PanelProps) {
  return <SecurePanel p={p} what="Encrypt with a user password and set copy/print/modify permissions (AES-256, PDF 2.0)." />;
}
export function ChangePassword(p: PanelProps) {
  return <SecurePanel p={p} what="Re-encrypt with a new password: enter the current one, pick the new one. Permissions are kept." />;
}
export function RestrictPermissions(p: PanelProps) {
  return <SecurePanel p={p} what="Toggle printing, copy, annotate and form-fill flags (permissions int) and keep read access open." />;
}

function SecurePanel({ p, what }: { p: PanelProps; what: string }) {
  const pack = ENGINE_PACKS.find((x) => x.id === 'secure');
  const st = packStatus('secure');
  const [, bump] = useState(0);
  useEffect(() => onPackChange(() => bump((n) => n + 1)), []);
  const allowed = packAutoAllowed();
  return (
    <ToolHead meta={p.meta}>
      <p className="pdf-hint">{what}</p>
      <div className="pdf-pack">
        <div className="pdf-pack__head">
          <strong>Secure engine pack</strong>
          <span className={`pdf-pack__state is-${st.state}`}>{st.state}</span>
        </div>
        {st.state === 'absent' && (
          <>
            <p className="pdf-hint">
              Encryption is not part of the base build (it needs {pack ? `${(pack.sizeBytes / 1024 / 1024).toFixed(1)} MB` : 'an extra engine'} of vetted crypto code).
              It downloads only when you click, is checksum-verified and cached for offline use. {allowed ? '' : 'Right now your data-saver / low-resource setting blocks even that click.'}
            </p>
            <p className="pdf-hint">This build has no released pack file yet - when the pack ships, this button activates. No fake password prompts are shown in the meantime.</p>
            <Btn disabled={!pack || !allowed} onClick={() => pack && void downloadPack(pack, () => undefined).catch(() => undefined)}>
              {pack && allowed ? 'Download secure engine pack' : 'Pack not available yet'}
            </Btn>
          </>
        )}
        {st.state === 'downloading' && <p className="pdf-hint">Downloading… {Math.round(st.progress * 100)}%</p>}
        {st.state === 'error' && (
          <>
            <p className="pdf-err">{st.error ?? 'Download or checksum failed.'}</p>
            <Btn onClick={() => pack && void downloadPack(pack).catch(() => undefined)}>Retry</Btn>
          </>
        )}
        {st.state === 'ready' && (
          <>
            <p className="pdf-hint">Engine installed and verified. Protect / change-password / restrict activate on the next suite update.</p>
            <Btn kind="danger" onClick={() => void removePack('secure')}>Remove pack</Btn>
          </>
        )}
      </div>
      <p className="pdf-hint">Already locked and need it open? Use Unlock PDF (works today with the open password).</p>
    </ToolHead>
  );
}
