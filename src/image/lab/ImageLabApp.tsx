import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { useMachine } from '@/services/machine';
import { loadSuiteTools } from '@/services/suiteTools';
import { groupTools, setRegistry, toolDef, type LabView, type ToolDef } from '../engine/registry';
import { kv } from '@/services/kv';
import { vfs } from '@/services/vfs';
import { DropZone, Filmstrip, StatusBar, VfsImagePicker, makeDropItem, releaseDropItem, type DropItem, type FilmItem } from '../ui/kit';
import { Icon } from '../../components/Icon';
import { useToolCtx } from '../convert/toolctx';
import { decodeFile } from '../engine/decode';
import type { Pixels } from './analyze';
import '../convert/convert.css';
import './lab.css';

/* ---------------------------------------------------------------------------
   Image Lab: local image analysis — inspector, EXIF, average/dominant colors,
   palette export, histogram, color-blindness simulation, diff and split
   compare. One lazy chunk; samples are decoded once per file on the main
   thread at proxy size (never the full megapixel image), nothing is fetched.
   ------------------------------------------------------------------------- */

const DEFAULT_TOOL = 'image-info';
const LAB_VIEWS = lazy(() => import('./views'));

function toolFromHash(): string {
  const m = /^#tool=([\w-]+)$/.exec(window.location.hash ?? '');
  return m ? m[1] : '';
}

/* sample cache: decoded proxy pixels per drop item */
const samples = new Map<string, Promise<Pixels | null>>();

export function getSample(item: DropItem): Promise<Pixels | null> {
  let hit = samples.get(item.id);
  if (!hit) {
    hit = (async () => {
      try {
        const d = await decodeFile(item.blob.slice(0), { maxSide: 900 });
        const c = new OffscreenCanvas(d.bitmap.width, d.bitmap.height);
        const x = c.getContext('2d', { willReadFrequently: true })!;
        x.drawImage(d.bitmap, 0, 0);
        d.bitmap.close();
        const id = x.getImageData(0, 0, c.width, c.height);
        return { data: id.data, w: id.width, h: id.height };
      } catch {
        return null;
      }
    })();
    samples.set(item.id, hit);
  }
  return hit;
}

export async function getBytes(item: DropItem): Promise<Uint8Array> {
  return new Uint8Array(await item.blob.arrayBuffer());
}

export function ImageLabApp({ appId, props }: { appId: string; props: Record<string, unknown> }) {
  const t = useT();
  const notify = useMachine((s) => s.notify);
  const ctx = useToolCtx('image-lab');
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<DropItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [bId, setBId] = useState<string | null>(null);
  const [slug, setSlug] = useState<string>(() => (typeof props.tool === 'string' ? props.tool : '') || toolFromHash() || DEFAULT_TOOL);
  const [query, setQuery] = useState('');
  const [favs, setFavs] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  const [vfsOpen, setVfsOpen] = useState(false);
  const itemsRef = useRef<DropItem[]>([]);
  itemsRef.current = items;
  // stable identities passed into the lazy views (unstable deps restart effects)
  const getSampleRef = useRef(getSample);
  const getBytesRef = useRef(getBytes);

  useEffect(() => {
    void loadSuiteTools().then((tools) => {
      setRegistry(tools);
      setReady(true);
    });
  }, []);
  useEffect(() => {
    const onHash = () => {
      const s = toolFromHash();
      if (s && toolDef(s)?.app === 'image-lab') setSlug(s);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    void kv.get<string[]>('img.fav', []).then(setFavs);
    void kv.get<string[]>('img.recent', []).then(setRecents);
  }, []);

  // release cached samples when items leave
  const importBlobs = useCallback(
    (blobs: { blob: Blob; name: string }[]) => {
      const take = blobs.slice(0, Math.max(0, 24 - itemsRef.current.length));
      if (!take.length) {
        notify({ title: 'Image Lab', body: 'Up to 24 files per session.', kind: 'error' });
        return;
      }
      const made = take.map((b) => makeDropItem(b.blob, b.name));
      setItems((old) => [...old, ...made]);
      setActiveId((cur) => cur ?? made[0].id);
    },
    [notify],
  );
  const onFiles = useCallback((files: File[]) => importBlobs(files.map((f) => ({ blob: f, name: f.name }))), [importBlobs]);

  useEffect(() => {
    const nodeId = typeof props.nodeId === 'string' ? props.nodeId : null;
    const received = props.received instanceof Blob ? props.received : null;
    if (nodeId) void vfs.readBlob(nodeId).then((b) => b && importBlobs([{ blob: b, name: String(props.title ?? 'image') }]));
    else if (received) importBlobs([{ blob: received, name: String(props.title ?? 'image.png') }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.nodeId, props.received]);

  useEffect(() => {
    if (!items.some((i) => i.id === bId)) setBId(items.find((i) => i.id !== activeId)?.id ?? null);
  }, [items, activeId, bId]);

  const removeItem = useCallback((id: string) => {
    setItems((old) => {
      const gone = old.find((i) => i.id === id);
      if (gone) {
        releaseDropItem(gone);
        samples.delete(id);
      }
      const next = old.filter((i) => i.id !== id);
      setActiveId((a) => (a === id ? (next[0]?.id ?? null) : a));
      return next;
    });
  }, []);

  const pickTool = (s: string) => {
    setSlug(s);
    history.replaceState(null, '', `#tool=${s}`);
    setRecents((r) => {
      const next = [s, ...r.filter((x) => x !== s)].slice(0, 6);
      void kv.set('img.recent', next);
      return next;
    });
  };
  const toggleFav = (s: string) =>
    setFavs((f) => {
      const next = f.includes(s) ? f.filter((x) => x !== s) : [...f, s];
      void kv.set('img.fav', next);
      return next;
    });

  const def: ToolDef | undefined = ready ? toolDef(slug) : undefined;
  const active = items.find((i) => i.id === activeId) ?? items[0] ?? null;
  const bItem = items.find((i) => i.id === bId && i.id !== active?.id) ?? null;
  const groups = useMemo(() => {
    if (!ready) return [];
    const needle = query.trim().toLowerCase();
    return groupTools(appId)
      .map((g) => {
        const label = { analysis: t('img.lab.group.analysis'), inspect: t('img.lab.group.inspect') } as Record<string, string>;
        return { ...g, label: label[g.group] ?? g.group, tools: g.tools.filter((x) => !needle || x.name.toLowerCase().includes(needle) || x.slug.includes(needle)) };
      })
      .filter((g) => g.tools.length);
  }, [ready, query, appId, t]);
  const favTools = favs.map((s) => toolDef(s)).filter((x): x is ToolDef => !!x && x.app === appId);
  const recentTools = recents.map((s) => toolDef(s)).filter((x): x is ToolDef => !!x && x.app === appId);
  const film: FilmItem[] = items.map((i) => ({ id: i.id, name: i.name, url: i.url }));

  return (
    <div className="cl il-root">
      <aside className="cl__side" aria-label={t('img.sidebar.tools')}>
        <input className="img-text cl__search" type="search" placeholder={t('img.sidebar.search')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('img.sidebar.search')} />
        <nav className="cl__nav">
          {!!favTools.length && !query && (
            <>
              <div className="cl__group">{t('img.sidebar.fav')}</div>
              {favTools.map((td) => <ToolRow key={td.slug} td={td} onPick={pickTool} active={td.slug === slug} onFav={toggleFav} fav t={t} />)}
            </>
          )}
          {!!recentTools.length && !query && (
            <>
              <div className="cl__group">{t('img.sidebar.recents')}</div>
              {recentTools.map((td) => <ToolRow key={`r${td.slug}`} td={td} onPick={pickTool} active={td.slug === slug} onFav={toggleFav} fav={favs.includes(td.slug)} t={t} />)}
            </>
          )}
          {groups.map((g) => (
            <div key={g.group}>
              <div className="cl__group">{g.label}</div>
              {g.tools.map((td) => <ToolRow key={td.slug} td={td} onPick={pickTool} active={td.slug === slug} onFav={toggleFav} fav={favs.includes(td.slug)} t={t} />)}
            </div>
          ))}
        </nav>
      </aside>

      <section className="cl__main">
        {!items.length ? (
          <DropZone onFiles={onFiles} onFromFiles={() => setVfsOpen(true)} />
        ) : (
          <>
            <Filmstrip items={film} selected={active?.id ?? null} onSelect={setActiveId} onClose={removeItem} />
            <div className="cl__tool">
              <Suspense fallback={<div className="cl-busy">{t('img.preview.busy')}</div>}>
                {def && !def.soon && active && (
                  <LAB_VIEWS
                    view={def.view as LabView}
                    item={active}
                    bItem={bItem}
                    others={items.filter((i) => i.id !== active.id)}
                    onPickB={setBId}
                    ctx={ctx}
                    getSample={getSampleRef.current}
                    getBytes={getBytesRef.current}
                  />
                )}
                {def?.soon && <div className="cl-soon">{def.name}: {t('img.tool.soon')}</div>}
              </Suspense>
            </div>
          </>
        )}
        {vfsOpen && (
          <div className="cl-modal" role="presentation" onClick={() => setVfsOpen(false)}>
            <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <VfsImagePicker onClose={() => setVfsOpen(false)} onPick={(blob, name) => (setVfsOpen(false), importBlobs([{ blob, name }]))} />
            </div>
          </div>
        )}
      </section>

      <footer className="cl__foot">
        <span className="muted text-2xs">{t('img.lab.hint')}</span>
        <StatusBar memory={ctx.pipeline.memory()} jobs={0} />
      </footer>
    </div>
  );
}

function ToolRow({ td, active, onPick, onFav, fav, t }: { td: ToolDef; active: boolean; onPick: (s: string) => void; onFav: (s: string) => void; fav: boolean; t: (k: string) => string }) {
  return (
    <div className={`cl__tool-row ${active ? 'is-on' : ''}`}>
      <button className="cl__tool-name" onClick={() => !td.soon && onPick(td.slug)} disabled={td.soon} aria-current={active ? 'page' : undefined}>
        <span>{td.name}</span>
        {td.soon && <span className="cl__soon">{t('img.tool.soon')}</span>}
      </button>
      {!td.soon && (
        <button className="cl__fav" onClick={() => onFav(td.slug)} aria-label={`${fav ? 'Unstar' : 'Star'} ${td.name}`}>
          <Icon name="star" size={12} filled={fav} style={{ opacity: fav ? 1 : 0.5, verticalAlign: -1 }} />
        </button>
      )}
    </div>
  );
}

export default ImageLabApp;
