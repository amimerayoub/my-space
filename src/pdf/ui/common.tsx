/* ---------------------------------------------------------------------------
   Shared building blocks for every PDF tool panel: running state with human
   errors, option forms in the same visual language as the Image Suite kit,
   result bars, and the lazy panel resolver each app passes to PdfShell.
   ------------------------------------------------------------------------- */

import { lazy, useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Btn, NumSlider, Seg, TextField, Toggle, SizeEstimate, ColorField } from '../../image/ui/kit';
import type { PdfToolPanelProps } from './shell';
import type { PdfDoc } from '../engine/types';
import { pdfErrorMessage } from '../engine/errors';
import { pageCount } from '../engine/io';

export type PanelProps = PdfToolPanelProps;

export function useRunner(ctx: PanelProps['ctx']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
      } catch (err) {
        const msg = pdfErrorMessage(err);
        setError(msg);
        ctx.notify({ title: 'Could not finish', body: msg, kind: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [ctx],
  );
  return { busy, error, run, setError };
}

export function ToolHead({ meta, children }: { meta: PanelProps['meta']; children?: ReactNode }) {
  return (
    <section className="pdf-op">
      <h2 className="pdf-op__title">{meta.name}</h2>
      <p className="pdf-op__desc">{meta.description}</p>
      {children}
    </section>
  );
}

export function NeedsFile({ want }: { want: string }) {
  return (
    <div className="pdf-needs" role="status">
      <p>{want} Drop or select a file to start.</p>
    </div>
  );
}

/** First doc of the listed kinds, or undefined. */
export function pickDoc(docs: PdfDoc[], kinds: PdfDoc['kind'][] = ['pdf']): PdfDoc | undefined {
  return docs.find((d) => kinds.includes(d.kind));
}

/* ------------------------------- outputs -------------------------------- */

export interface Output {
  name: string;
  blob: Blob;
  /** optional second-file support (multi-page exports land in a zip) */
  files?: { name: string; blob: Blob }[];
}

export function OutputBar({ out, ctx, onKeep }: { out: Output | null; ctx: PanelProps['ctx']; onKeep?: (o: Output) => void }) {
  if (!out) return null;
  const many = (out.files?.length ?? 0) > 1;
  return (
    <div className="pdf-out" data-testid="pdf-out">
      <div className="pdf-out__meta">
        <strong>{out.name}</strong>
        <span className="text-2xs muted">
          {many ? `${out.files!.length} files` : `${(out.blob.size / 1024).toFixed(0)} KB · local only`}
        </span>
      </div>
      <div className="pdf-out__row">
        <Btn
          kind="accent"
          onClick={() => {
            if (many) void zipOutputs(out).then((z) => ctx.download(z, out.name.replace(/\.pdf$/, '') + '-files.zip'));
            else ctx.download(out.blob, out.name);
          }}
        >
          Download
        </Btn>
        {!many && (
          <Btn
            onClick={async () => {
              if (out.blob.type === 'application/pdf') await ctx.save(out.blob, out.name);
              else ctx.download(out.blob, out.name);
            }}
          >
            Save to Files
          </Btn>
        )}
        {onKeep && /\.pdf$/i.test(out.name) && (
          <Btn onClick={() => onKeep(out)} title="Load the result back into the workspace">
            Keep in workspace
          </Btn>
        )}
      </div>
    </div>
  );
}

async function zipOutputs(out: Output): Promise<Blob> {
  const { zipSync } = await import('fflate');
  const map: Record<string, Uint8Array> = {};
  for (const f of out.files!) map[f.name] = new Uint8Array(await f.blob.arrayBuffer());
  const z = zipSync(map, { level: 0 });
  return new Blob([z as unknown as BlobPart], { type: 'application/zip' });
}

/** Wrap a result Blob as a workspace doc so chains like crop→watermark stay one click. */
export async function bytesToDoc(bytes: Uint8Array, name: string): Promise<PdfDoc> {
  return { id: `pdf-out-${Math.random().toString(36).slice(2)}`, name, bytes, pages: null, size: bytes.length, kind: 'pdf' };
}

/* ------------------------------- controls -------------------------------- */

export function RangeField({ total, value, onChange, label = 'Pages' }: { total: number; value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <div className="pdf-ranges">
      <TextField label={`${label} (empty = all ${total})`} value={value} onChange={onChange} mono />
    </div>
  );
}

/** Human summary for a 0-based page list. */
export const fmtPages = (pages: number[] | null, total: number, error?: string): string =>
  error ? error : !pages ? '' : pages.length === total || !pages.length ? 'all pages' : pages.length <= 12 ? pages.map((n) => n + 1).join(', ') : `${pages.length} pages`;

/* one options line */
export function Row({ children }: { children: ReactNode }) {
  return <div className="pdf-row">{children}</div>;
}

export { Btn, NumSlider, Seg, TextField, Toggle, SizeEstimate, ColorField };

/** Options that must be readable inside a click handler without restaling. */
export function useStateRef<T>(v0: T): [T, (patch: Partial<T>) => void, { current: T }] {
  const [v, setV] = useState<T>(v0);
  const ref = useRef(v);
  ref.current = v;
  const patch = useCallback((p: Partial<T>) => setV((old) => ({ ...old, ...p })), []);
  return [v, patch, ref];
}

/* ---------------------- lazy panel resolver per app ---------------------- */

type Named = Record<string, unknown>;

/** Map tool slug -> {load module, named export}; unmapped slugs fall back. */
export function namedPanels(map: Record<string, { mod: () => Promise<Named>; name: string }>, fallback: ComponentType<PanelProps>) {
  const cache = new Map<string, ComponentType<PanelProps>>();
  return (slug: string): ComponentType<PanelProps> => {
    let c = cache.get(slug);
    if (!c) {
      const l = map[slug];
      c = l ? (lazy(() => l.mod().then((m) => ({ default: (m[l.name] as ComponentType<PanelProps>) ?? fallback }))) as unknown as ComponentType<PanelProps>) : fallback;
      cache.set(slug, c);
    }
    return c;
  };
}

/** Page count for a loaded doc, parsed once via pdf-lib and memoized. */
export function usePageCount(doc: PdfDoc | undefined): number | null {
  const [n, setN] = useState<number | null>(doc?.pages ?? null);
  useEffect(() => {
    if (!doc) return setN(null);
    if (doc.pages != null) return setN(doc.pages);
    let live = true;
    void pageCount(doc.bytes).then((c) => {
      if (live) {
        doc.pages = c;
        setN(c);
      }
    });
    return () => {
      live = false;
    };
  }, [doc]);
  return n;
}

export type { PdfDoc };
