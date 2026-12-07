import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { useMachine } from '@/services/machine';
import { loadSuiteTools } from '@/services/suiteTools';
import { groupTools, setRegistry, toolDef, type ToolDef } from '../engine/registry';
import { kv } from '@/services/kv';
import { vfs } from '@/services/vfs';
import { DropZone, StatusBar, VfsImagePicker, makeDropItem, releaseDropItem, type DropItem, type FilmItem } from '../ui/kit';
import { Icon } from '../../components/Icon';
import { Filmstrip } from '../ui/kit';
import { useToolCtx } from '../convert/toolctx';
import '../convert/convert.css';
import './photo.css';

/* ---------------------------------------------------------------------------
   Photo Studio shell: same sidebar/status chrome as Convert Lab (shared CSS
   contract: .cl / .cl__side / .cl__tool-row), but every tool mounts the one
   Editor workspace — edits are tabs of a single non-destructive op stack.
   ------------------------------------------------------------------------- */

const Editor = lazy(() => import('./editor'));

const DEFAULT_TOOL = 'crop';

function toolFromHash(): string {
  const m = /^#tool=([\w-]+)$/.exec(window.location.hash ?? '');
  return m ? m[1] : '';
}

export default function PhotoStudioApp({ appId, props }: { appId: string; props: Record<string, unknown> }) {
  const t = useT();
  const notify = useMachine((s) => s.notify);
  const ctx = useToolCtx('photo-studio');
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<DropItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [slug, setSlug] = useState<string>(() => (typeof props.tool === 'string' ? props.tool : '') || toolFromHash() || DEFAULT_TOOL);
  const [query, setQuery] = useState('');
  const [favs, setFavs] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  const [vfsOpen, setVfsOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const itemsRef = useRef<DropItem[]>([]);
  itemsRef.current = items;

  useEffect(() => {
    void loadSuiteTools().then((tools) => {
      setRegistry(tools);
      setReady(true);
    });
  }, []);
  useEffect(() => {
    const onHash = () => {
      const s = toolFromHash();
      if (s && toolDef(s)?.app === 'photo-studio') setSlug(s);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    void kv.get<string[]>('img.fav', []).then(setFavs);
    void kv.get<string[]>('img.recent', []).then(setRecents);
  }, []);

  const importBlobs = useCallback(
    (blobs: { blob: Blob; name: string }[]) => {
      const room = Math.max(0, 12 - itemsRef.current.length);
      const take = blobs.slice(0, room);
      if (!take.length) {
        notify({ title: 'Import limit', body: 'Photo Studio edits up to 12 images per session.', kind: 'error' });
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
    if (nodeId) {
      void vfs.readBlob(nodeId).then((b) => {
        if (b) importBlobs([{ blob: b, name: String(props.title ?? 'image') }]);
      });
    } else if (received) {
      importBlobs([{ blob: received, name: String(props.title ?? 'image.png') }]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.nodeId, props.received]);

  const removeItem = useCallback((id: string) => {
    setItems((old) => {
      const gone = old.find((i) => i.id === id);
      if (gone) releaseDropItem(gone);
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
  const groups = useMemo(() => {
    if (!ready) return [];
    const needle = query.trim().toLowerCase();
    return groupTools(appId)
      .map((g) => ({ ...g, tools: g.tools.filter((x) => !needle || x.name.toLowerCase().includes(needle) || x.slug.includes(needle)) }))
      .filter((g) => g.tools.length);
  }, [ready, query, appId]);
  const favTools = favs.map((s) => toolDef(s)).filter((x): x is ToolDef => !!x && x.app === appId);
  const recentTools = recents.map((s) => toolDef(s)).filter((x): x is ToolDef => !!x && x.app === appId);
  const film: FilmItem[] = items.map((i) => ({ id: i.id, name: i.name, url: i.url }));

  return (
    <div className="cl ps-root">
      <aside className="cl__side" aria-label={t('img.sidebar.tools')}>
        <input className="img-text cl__search" type="search" placeholder={t('img.sidebar.search')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('img.sidebar.search')} />
        <nav className="cl__nav">
          {!!favTools.length && !query && (
            <>
              <div className="cl__group">{t('img.sidebar.fav')}</div>
              {favTools.map((td) => (
                <ToolRow key={td.slug} td={td} onPick={pickTool} active={td.slug === slug} onFav={toggleFav} fav t={t} />
              ))}
            </>
          )}
          {!!recentTools.length && !query && (
            <>
              <div className="cl__group">{t('img.sidebar.recents')}</div>
              {recentTools.map((td) => (
                <ToolRow key={`r${td.slug}`} td={td} onPick={pickTool} active={td.slug === slug} onFav={toggleFav} fav={favs.includes(td.slug)} t={t} />
              ))}
            </>
          )}
          {groups.map((g) => (
            <div key={g.group}>
              <div className="cl__group">{GROUP_TABS[g.group] ?? g.group}</div>
              {g.tools.map((td) => (
                <ToolRow key={td.slug} td={td} onPick={pickTool} active={td.slug === slug} onFav={toggleFav} fav={favs.includes(td.slug)} t={t} />
              ))}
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
                {active && <Editor def={def ?? ({ slug: 'crop', tab: 'crop' } as never)} item={active} ctx={ctx} siblings={items.filter((i) => i.id !== active.id).map((i) => ({ name: i.name, url: i.url }))} />}
                {def?.soon && <div className="cl-soon">{def.name}: {t('img.tool.soon')}</div>}
              </Suspense>
            </div>
          </>
        )}
        {vfsOpen && (
          <div className="cl-modal" role="presentation" onClick={() => setVfsOpen(false)}>
            <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <VfsImagePicker onClose={() => setVfsOpen(false)} onPick={(blob, name) => (importBlobs([{ blob, name }]), setVfsOpen(false))} />
            </div>
          </div>
        )}
        {sendOpen && active && (
          <div className="cl-sendto" role="menu" aria-label={t('img.send')}>
            {['convert-lab', 'frame-studio', 'image-lab'].map((a) => (
              <button key={a} role="menuitem" onClick={() => (setSendOpen(false), ctx.sendTo(a, active.blob, active.name))}>
                {a === 'convert-lab' ? 'Convert Lab' : a === 'frame-studio' ? 'Frame Studio' : 'Image Lab'}
              </button>
            ))}
          </div>
        )}
      </section>

      <footer className="cl__foot">
        {items.length > 0 && (
          <button className="img-btn img-btn--sm" onClick={() => setSendOpen((v) => !v)} aria-expanded={sendOpen}>
            {t('img.send')} <Icon name="chevron-down" size={11} style={{ verticalAlign: -1 }} />
          </button>
        )}
        <StatusBar memory={ctx.pipeline.memory()} jobs={ctx.pipeline.active()} />
      </footer>
    </div>
  );
}

const GROUP_TABS: Record<string, string> = {
  crop: 'Crop · Size',
  transform: 'Rotate · Flip',
  adjust: 'Adjust',
  filters: 'Filters',
  inspect: 'Inspect',
};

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
