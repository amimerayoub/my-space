import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { kv } from '@/services/kv';
import { DropZone, StatusBar, type DropItem } from '../../image/ui/kit';
import { useToolCtx } from '../../image/convert/toolctx';
import { isPdf, readPdfDoc, readOtherDoc } from '../engine/io';
import { loadPdfLib } from '../engine/loader';
import { pdfErrorMessage } from '../engine/errors';
import type { PdfDoc, PdfToolMeta } from '../engine/types';
import '../../image/convert/convert.css';

/* ---------------------------------------------------------------------------
   PdfShell: the frame shared by all four PDF apps. Same layout and the same
   `.cl__*` DOM contract as the Image Suite apps (the specs already speak it):
   left tool sidebar (search, groups, favorites, recents) · center workspace
   · status bar with the local badge. Tool bodies are pluggable; while a tool
   is not implemented yet its panel states the truth: what it will do, its
   tier, and whether it needs an engine pack.
   ------------------------------------------------------------------------- */

export interface PdfToolPanelProps {
  meta: PdfToolMeta;
  docs: PdfDoc[];
  setDocs: (d: PdfDoc[]) => void;
  ctx: ReturnType<typeof useToolCtx>;
  t: (k: string) => string;
}

export function PdfShell({
  appId,
  tools,
  panel,
  external,
}: {
  appId: string;
  tools: PdfToolMeta[];
  panel: (meta: PdfToolMeta) => React.ComponentType<PdfToolPanelProps>;
  /** window props from a file launch: Blob/File received or a VFS nodeId */
  external?: { received?: unknown; nodeId?: unknown; title?: unknown };
}) {
  const t = useT();
  const ctx = useToolCtx(appId);
  const [slug, setSlug] = useState<string>(() => window.location.hash.match(/#tool=([\w-]+)/)?.[1] ?? tools[0]?.slug ?? '');
  const [query, setQuery] = useState('');
  const [favs, setFavs] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  const [docs, setDocs] = useState<PdfDoc[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void kv.get<string[]>(`pdf.fav.${appId}`, []).then(setFavs);
    void kv.get<string[]>(`pdf.recent.${appId}`, []).then(setRecents);
  }, [appId]);

  // Warm the cheap tier-1 chunk once, on idle, unless the user asked us not to.
  useEffect(() => {
    const save = (navigator as any).connection?.saveData === true;
    if (save) return;
    const ric = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
    const run = () => void loadPdfLib().catch(() => undefined);
    const id = ric ? ric(run, { timeout: 4000 }) : window.setTimeout(run, 3000);
    return () => { if (ric) (window as any).cancelIdleCallback(id); else clearTimeout(id); };
  }, [ctx.lowResource]);

  useEffect(() => {
    const onHash = () => {
      const s = window.location.hash.match(/#tool=([\w-]+)/)?.[1];
      if (s && tools.some((x) => x.slug === s)) setSlug(s);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [tools]);

  const active = tools.find((x) => x.slug === slug) ?? tools[0];
  const pick = (s: string) => {
    setSlug(s);
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#tool=${s}`);
    } catch {
      /* locked history: state still carries the tool */
    }
    const next = [s, ...recents.filter((r) => r !== s)].slice(0, 8);
    setRecents(next);
    void kv.set(`pdf.recent.${appId}`, next);
  };

  const toggleFav = (s: string) => {
    const next = favs.includes(s) ? favs.filter((f) => f !== s) : [...favs, s];
    setFavs(next);
    void kv.set(`pdf.fav.${appId}`, next);
  };

  const handleFiles = async (files: File[]) => {
    setBusy(true);
    setError(null);
    try {
      const out: PdfDoc[] = [];
      for (const f of files) out.push(isPdf(f.name, f.type) ? await readPdfDoc(f, ctx.lowResource) : readOtherDoc(f, ctx.lowResource));
      setDocs(out);
    } catch (err) {
      setError(pdfErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // A file opened from Files/desktop lands straight in the workspace.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !external) return;
    seeded.current = true;
    const blob = external.received instanceof Blob ? (external.received as Blob) : null;
    const name = String(external.title ?? 'document.pdf');
    if (blob) {
      void handleFiles([new File([blob], name, { type: blob.type || 'application/pdf' })]);
      return;
    }
    if (typeof external.nodeId === 'string') {
      void (async () => {
        try {
          const { vfs } = await import('../../services/vfs');
          const blob = await vfs.readBlob(external.nodeId as string);
          if (blob) void handleFiles([new File([blob], name, { type: 'application/pdf' })]);
        } catch {
          /* opening stays drop-first; a bad node id must not crash the app */
        }
      })();
    }
  }, [external]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? tools.filter((x) => `${x.name} ${x.slug} ${x.tags.join(' ')}`.toLowerCase().includes(q)) : tools;
  }, [tools, query]);

  const groups = useMemo(() => {
    const m = new Map<string, PdfToolMeta[]>();
    for (const x of shown) m.set(x.group, [...(m.get(x.group) ?? []), x]);
    return [...m.entries()];
  }, [shown]);

  const favTools = favs.map((s) => tools.find((x) => x.slug === s)).filter((x): x is PdfToolMeta => !!x);
  const recentTools = recents.map((s) => tools.find((x) => x.slug === s)).filter((x): x is PdfToolMeta => !!x);
  const Panel = active ? panel(active) : null;

  return (
    <div className="cl">
      <aside className="cl__side" aria-label={t('img.sidebar.tools')}>
        <input
          className="img-text cl__search"
          type="search"
          placeholder={t('img.sidebar.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t('img.sidebar.search')}
        />
        <div className="cl__list scroll">
          {!!favTools.length && !query && (
            <>
              <div className="cl__group">{t('img.sidebar.fav')}</div>
              {favTools.map((td) => (
                <Row key={td.slug} td={td} active={td.slug === slug} fav onPick={pick} onFav={toggleFav} />
              ))}
            </>
          )}
          {!!recentTools.length && !query && (
            <>
              <div className="cl__group">{t('img.sidebar.recents')}</div>
              {recentTools.map((td) => (
                <Row key={`r-${td.slug}`} td={td} active={td.slug === slug} fav={favs.includes(td.slug)} onPick={pick} onFav={toggleFav} />
              ))}
            </>
          )}
          {groups.map(([g, list]) => (
            <div key={g}>
              <div className="cl__group">{t(`pdf.group.${g}`)}</div>
              {list.map((td) => (
                <Row key={td.slug} td={td} active={td.slug === slug} fav={favs.includes(td.slug)} onPick={pick} onFav={toggleFav} />
              ))}
            </div>
          ))}
        </div>
      </aside>
      <main className="cl__main">
        {error ? (
          <div className="cl-error" role="alert">
            {error}
          </div>
        ) : null}
        {busy ? <div className="cl-busy">{t('pdf.reading')}</div> : null}
        {!docs.length ? (
          <DropZone accept={acceptFor(active)} fileFilter={(f) => acceptsInput(active, f)} onFiles={(f) => void handleFiles(f)} title={t('pdf.drop.title')} hint={t('pdf.drop.hint')} />
        ) : null}
        {active && Panel ? (
          <Suspense fallback={<div className="cl-busy">{t('pdf.opening')}</div>}>
            <Panel meta={active} docs={docs} setDocs={setDocs} ctx={ctx} t={t} />
          </Suspense>
        ) : null}
      </main>
      <footer className="cl__status">
        <StatusBar />
      </footer>
    </div>
  );
}

/** What the active tool eats: drives the drop zone without any per-app config. */
function acceptFor(meta: PdfToolMeta | undefined): string {
  const map: Record<string, string> = {
    pdf: 'application/pdf,.pdf',
    image: 'image/*',
    txt: '.txt,.md,text/plain',
    md: '.md,.markdown,.txt,text/plain',
    html: '.html,.htm,text/html',
    docx: '.docx',
    pptx: '.pptx',
    tex: '.tex,.ltx,.txt',
  };
  const inps = meta?.inputs?.length ? meta.inputs : ['pdf'];
  return inps.map((i) => map[i] ?? '').filter(Boolean).join(',');
}

function acceptsInput(meta: PdfToolMeta | undefined, f: File): boolean {
  const inps = meta?.inputs?.length ? meta.inputs : ['pdf'];
  return inps.some((i) =>
    i === 'pdf' ? isPdf(f.name, f.type)
    : i === 'image' ? f.type.startsWith('image/')
    : i === 'txt' ? /\.(txt|md|markdown|log|csv)$/i.test(f.name) || f.type === 'text/plain'
    : i === 'md' ? /\.(md|markdown|txt)$/i.test(f.name)
    : i === 'html' ? /\.x?html?$/i.test(f.name) || f.type === 'text/html'
    : i === 'docx' ? /\.docx$/i.test(f.name)
    : i === 'pptx' ? /\.pptx$/i.test(f.name)
    : i === 'tex' ? /\.(tex|ltx|txt)$/i.test(f.name)
    : true,
  );
}

function Row({ td, active, fav, onPick, onFav }: { td: PdfToolMeta; active: boolean; fav: boolean; onPick: (s: string) => void; onFav: (s: string) => void }) {
  const t = useT();
  return (
    <div className={`cl__row ${active ? 'is-active' : ''}`}>
      <button type="button" className="cl__rowmain" onClick={() => onPick(td.slug)} title={td.tier >= 3 ? t('pdf.tierNote') : td.name}>
        {td.name}
        {td.tier === 3 && <span className="pdf-packchip">{td.pack}</span>}
        {td.tier === 4 && <span className="pdf-soon">{t('img.soon')}</span>}
      </button>
      <button type="button" className="cl__fav" aria-pressed={fav} aria-label={t('img.sidebar.fav')} onClick={() => onFav(td.slug)}>
        <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L1.2 9.4l6.1-.8z"
            fill={fav ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.6"
          />
        </svg>
      </button>
    </div>
  );
}

/** Honest placeholder panel for tools whose phase has not landed yet. */
export function PlaceholderPanel({ meta, t }: PdfToolPanelProps) {
  return (
    <section className="pdf-placeholder" data-tool={meta.slug}>
      <h3>{meta.name}</h3>
      <p>{meta.description}</p>
      <p className="text-2xs muted">
        {meta.tier === 4 ? t('pdf.tier4') : meta.tier === 3 ? t('pdf.tier3') : t('pdf.tierSoon')}
        {meta.pack ? ` (${t('pdf.pack')}: ${meta.pack})` : ''}
      </p>
    </section>
  );
}

export type { DropItem };
