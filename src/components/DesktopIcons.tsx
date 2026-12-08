import { useRef, useState, useEffect } from 'react';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import { ShortcutIcon } from './ShortcutIcon';
import { CollectionIcon, CollectionPopover, readAppDrag, useCollectionMenu, DRAG_APP } from './Collection';
import { getCollection, collectionName } from '@/apps/collections';
import { useMachine } from '@/services/machine';
import { getApp, iconIdFor } from '@/services/appRegistry';
import { launchApp } from '@/services/launch';
import { useUi } from '@/services/ui';
import { useContextMenu, type MenuItem } from './ContextMenu';
import { useT, useI18n } from '@/services/i18n';
import { openWebsiteShortcut } from './Dock';
import { normalizeUrl, letterIcon } from '@/lib/favicon';
import { VFS_ROOT } from '@/services/vfs';
import { Button, Field, Input, Modal, Segmented } from './ui';
import type { Shortcut } from '@/types';

/* ---------------------------------------------------------------------------
   Desktop: icons (apps + website shortcuts) and pinned sticky notes, both
   draggable on a coarse grid, both with a right-click menu.
   ------------------------------------------------------------------------- */

/* A desktop column, not a row: items fill downward, then step right, the way
   a real file manager lays out an unsorted icon view. Slots are absolute so a
   dragged icon and a never-moved icon share one coordinate space. */
const GRID = 96;
const ROW = 104;
const PAD_X = 12;
const PAD_Y = 20;
const MAX_ROWS = 6;
const snap = (v: number, cell: number, pad: number) => pad + Math.max(0, Math.round((v - pad) / cell) * cell);

/** Where an icon sits when the user never dragged it. */
export function slotFor(index: number): { x: number; y: number } {
  return { x: PAD_X + Math.floor(index / MAX_ROWS) * GRID, y: PAD_Y + (index % MAX_ROWS) * ROW };
}

function useDrag(
  initial: { x: number; y: number } | undefined,
  onEnd?: (p: { x: number; y: number }) => void,
) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(initial ?? { x: -1, y: -1 });

  const start = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const hostRect = host.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const dx = e.clientX - rect.left;
    const dy = e.clientY - rect.top;
    const move = (ev: PointerEvent) => {
      setPos({
        x: snap(ev.clientX - hostRect.left - dx, GRID, PAD_X),
        y: snap(ev.clientY - hostRect.top - dy, ROW, PAD_Y),
      });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const next = {
        x: snap(ev.clientX - hostRect.left - dx, GRID, PAD_X),
        y: snap(ev.clientY - hostRect.top - dy, ROW, PAD_Y),
      };
      setPos(next);
      onEnd?.(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return { ref, pos, start };
}

function DeskApp({ appId, index }: { appId: string; index: number }) {
  const t = useT();
  const app = getApp(appId);
  const iconSize = useMachine((s) => s.settings.iconSize);
  const positions = useMachine((s) => s.desktopPositions);
  const move = useMachine((s) => s.moveDesktopItem);
  const removeDesktop = useMachine((s) => s.removeDesktopItem);
  const pin = useMachine((s) => s.setPinnedApps);
  const pinnedApps = useMachine((s) => s.pinnedApps);
  const key = `app:${appId}`;
  const { ref, pos, start } = useDrag(positions[key] ?? slotFor(index), (p) => move(key, p));
  const menu = useContextMenu();
  if (!app) return null;

  const items: MenuItem[] = [
    { label: t('desktop.open'), icon: 'arrow-right', run: () => launchApp(appId) },
    {
      label: pinnedApps.includes(appId) ? t('dock.unpin') : t('dock.pin'),
      icon: 'pin',
      run: () => pin(pinnedApps.includes(appId) ? pinnedApps.filter((x) => x !== appId) : [...pinnedApps, appId]),
    },
    { label: t('desktop.remove'), icon: 'trash', danger: true, run: () => removeDesktop({ id: appId, kind: 'app' }) },
  ];

  return (
    <div
      ref={ref}
      className="desk-icon"
      style={pos.x >= 0 ? { position: 'absolute', left: pos.x, top: pos.y } : undefined}
      onPointerDown={start}
      onDoubleClick={() => launchApp(appId)}
      onContextMenu={(e) => menu.open(e, items)}
      role="button"
      tabIndex={0}
      aria-label={app.title}
      onKeyDown={(e) => e.key === 'Enter' && launchApp(appId)}
    >
      <AppIcon id={iconIdFor(app) ?? app.id} size={iconSize} />
      <span className="desk-icon__label">{app.title}</span>
    </div>
  );
}

function DeskShortcut({ sc, index }: { sc: Shortcut; index: number }) {
  const t = useT();
  const iconSize = useMachine((s) => s.settings.iconSize);
  const positions = useMachine((s) => s.desktopPositions);
  const move = useMachine((s) => s.moveDesktopItem);
  const removeShortcut = useMachine((s) => s.removeShortcut);
  const removeDesktop = useMachine((s) => s.removeDesktopItem);
  const key = `shortcut:${sc.id}`;
  const { ref, pos, start } = useDrag(positions[key] ?? slotFor(index), (p) => move(key, p));
  const menu = useContextMenu();

  const items: MenuItem[] = [
    { label: t('desktop.open'), icon: 'external', run: () => openWebsiteShortcut(sc) },
    { label: t('common.copy'), icon: 'copy', run: () => void navigator.clipboard?.writeText(sc.url) },
    {
      label: t('desktop.remove'),
      icon: 'trash',
      danger: true,
      run: () => {
        removeShortcut(sc.id);
        removeDesktop({ id: sc.id, kind: 'shortcut' });
      },
    },
  ];

  return (
    <div
      ref={ref}
      className="desk-icon"
      style={pos.x >= 0 ? { position: 'absolute', left: pos.x, top: pos.y } : undefined}
      onPointerDown={start}
      onDoubleClick={() => openWebsiteShortcut(sc)}
      onContextMenu={(e) => menu.open(e, items)}
      role="button"
      tabIndex={0}
      aria-label={`${sc.label} (website)`}
      onKeyDown={(e) => e.key === 'Enter' && openWebsiteShortcut(sc)}
    >
      <ShortcutIcon label={sc.label} url={sc.url} custom={sc.icon} size={iconSize} />
      <span className="desk-icon__label">{sc.label}</span>
      {sc.openMode === 'tab' && (
        <span className="desk-icon__badge">
          <Icon name="external" size={9} />
        </span>
      )}
    </div>
  );
}

function DeskCollection({ colId, index }: { colId: string; index: number }) {
  const col = getCollection(colId);
  const locale = useI18n((s) => s.locale);
  const override = useMachine((s) => s.menuOverrides[colId]);
  const iconSize = useMachine((s) => s.settings.iconSize);
  const positions = useMachine((s) => s.desktopPositions);
  const move = useMachine((s) => s.moveDesktopItem);
  const ping = useUi((s) => s.collectionPing);
  const key = `collection:${colId}`;
  const { ref, pos, start } = useDrag(positions[key] ?? slotFor(index), (p) => move(key, p));
  const [anchor, setAnchor] = useState<{ left: number; top: number; bottom: number } | null>(null);
  const menu = useCollectionMenu(col ?? ({ id: colId, name: { en: colId }, apps: [], iconMode: 'composite', defaultState: 'expanded' }), 'tile', () =>
    useUi.getState().renameCollection(colId),
  );
  const openPop = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setAnchor({ left: r.left, top: r.top, bottom: r.bottom });
  };
  useEffect(() => {
    if (ping?.id === colId) openPop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ping]);
  if (!col) return null;
  const name = collectionName(col, locale, override);
  return (
    <div
      ref={ref}
      className="desk-icon desk-icon--collection"
      style={pos.x >= 0 ? { position: 'absolute', left: pos.x, top: pos.y } : undefined}
      onPointerDown={start}
      onDoubleClick={openPop}
      onContextMenu={menu.open}
      role="button"
      tabIndex={0}
      aria-label={name}
      onKeyDown={(e) => e.key === 'Enter' && openPop()}
    >
      <CollectionIcon col={col} size={Math.max(40, iconSize)} eager />
      <span className="desk-icon__label">{name}</span>
      {anchor ? <CollectionPopover col={col} anchor={anchor} onClose={() => setAnchor(null)} /> : null}
      {menu.element}
    </div>
  );
}

function StickyNote({ id }: { id: string }) {
  const t = useT();
  const note = useMachine((s) => s.notes.find((n) => n.id === id));
  const { ref, pos, start } = useDrag(note?.desktopPos, (p) =>
    useMachine.getState().upsertNote({ id, onDesktop: true, desktopPos: p }),
  );
  const menu = useContextMenu();
  if (!note?.onDesktop) return null;

  return (
    <div
      ref={ref}
      className="sticky-note"
      style={{
        left: pos.x >= 0 ? pos.x : PAD_X + GRID * 2 + (note.id.charCodeAt(5) % 2) * GRID,
        top: pos.y >= 0 ? pos.y : PAD_Y + ROW * (note.id.charCodeAt(6) % 3),
        borderColor: note.color === 'cyan' ? 'var(--color-accent-line)' : undefined,
        background: note.color === 'amber' ? 'var(--color-warning-bg, var(--color-bg-tertiary))' : undefined,
      }}
      onPointerDown={start}
      onContextMenu={(e) =>
        menu.open(e, [
          {
            label: t('common.open'),
            icon: 'note',
            run: () => launchApp('notes', { noteId: id, title: note.title }),
          },
          {
            label: 'Unpin from desktop',
            icon: 'pin',
            run: () => useMachine.getState().upsertNote({ id, onDesktop: false }),
          },
        ])
      }
    >
      <div className="sticky-note__head" onPointerDown={start}>
        <AppIcon id="pins" size={16} className="app-icon--tiny" />
        <span className="sticky-note__title">{note.title}</span>
        <button
          type="button"
          className="icon-btn"
          aria-label="Open note"
          onClick={() => launchApp('notes', { noteId: id, title: note.title })}
        >
          <Icon name="arrow-right" size={13} />
        </button>
      </div>
      <p className="sticky-note__body">{note.body.replace(/[#*>`-]/g, '').slice(0, 260)}</p>
      {menu.element}
    </div>
  );
}

function AddShortcutDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const t = useT();
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [target, setTarget] = useState<'desktop' | 'dock'>('desktop');
  const [openMode, setOpenMode] = useState<'window' | 'tab'>('window');
  const [error, setError] = useState('');

  const submit = () => {
    const safe = normalizeUrl(url);
    if (!safe) return setError('Enter a normal http(s) address. Scripts and data URLs are blocked.');
    const name = label.trim() || new URL(safe).hostname.replace(/^www\./, '');
    const id = useMachine.getState().addShortcut({
      label: name,
      url: safe,
      target,
      openMode,
      favicon: letterIcon(name, 64),
    });
    if (target === 'desktop') useMachine.getState().addDesktopItem({ id, kind: 'shortcut' });
    onDone(id);
    setUrl('');
    setLabel('');
    setError('');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('desktop.addShortcut')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" icon="plus" onClick={submit}>
            {t('common.add')}
          </Button>
        </>
      }
    >
      <div className="col">
        <Field label="Address" error={error || undefined} hint="https:// — the site’s favicon is used when reachable.">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="amimer.art" autoFocus />
        </Field>
        <Field label="Name">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="optional" />
        </Field>
        <Segmented
          label="Place"
          value={target}
          onChange={setTarget}
          options={[
            { value: 'desktop', label: 'Desktop', icon: 'monitor' },
            { value: 'dock', label: 'Dock', icon: 'panel' },
          ]}
        />
        <Segmented
          label="Open in"
          value={openMode}
          onChange={setOpenMode}
          options={[
            { value: 'window', label: 'emu window', icon: 'browser' },
            { value: 'tab', label: 'New tab', icon: 'external' },
          ]}
        />
      </div>
    </Modal>
  );
}

export function DesktopIcons() {
  const t = useT();
  const items = useMachine((s) => s.desktopItems);
  const shortcuts = useMachine((s) => s.shortcuts);
  const notes = useMachine((s) => s.notes);
  const menu = useContextMenu();
  const [adding, setAdding] = useState(false);
  const [acceptDrag, setAcceptDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const blankMenu: MenuItem[] = [
    {
      label: t('desktop.newNote'),
      icon: 'note',
      run: () => {
        const id = useMachine.getState().upsertNote({ title: 'Untitled', body: '' });
        launchApp('notes', { noteId: id });
      },
    },
    {
      label: t('desktop.newFolder'),
      icon: 'folder',
      run: async () => {
        const node = await (await import('@/services/vfs')).vfs.createFolder(VFS_ROOT, 'New folder');
        launchApp('files', { nodeId: node.id });
      },
    },
    { label: t('desktop.addShortcut'), icon: 'globe', run: () => setAdding(true) },
    { label: '', separator: true },
    { label: t('desktop.changeWallpaper'), icon: 'image', run: () => fileRef.current?.click() },
    { label: t('desktop.displaySettings'), icon: 'monitor', run: () => launchApp('settings', { section: 'appearance' }) },
    {
      label: t('desktop.arrange'),
      icon: 'grid',
      run: () => useMachine.getState().patchSettings({ showDesktopIcons: true }),
    },
  ];

  const pickWallpaper = async (file?: File) => {
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.readAsDataURL(file);
    });
    useMachine.getState().patchSettings({ wallpaper: dataUrl });
    useMachine.getState().notify({ title: 'Wallpaper updated', kind: 'success' });
  };

  const appCount = items.filter((i) => i.kind === 'app').length;
  const colCount = items.filter((i) => i.kind === 'collection').length;
  const stickyIds = notes.filter((n) => n.onDesktop).map((n) => n.id);

  return (
    <>
      <div
        className={`desktop-icons ${acceptDrag ? 'is-droptarget' : ''}`}
        onContextMenu={(e) => e.target === e.currentTarget && menu.open(e, blankMenu)}
        onDoubleClick={(e) => e.target === e.currentTarget && useUi.getState().setLauncher(true)}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(DRAG_APP)) {
            e.preventDefault();
            setAcceptDrag(true);
          }
        }}
        onDragLeave={() => setAcceptDrag(false)}
        onDrop={(e) => {
          setAcceptDrag(false);
          const id = readAppDrag(e.dataTransfer);
          if (!id) return;
          e.preventDefault();
          const st = useMachine.getState();
          if (id.startsWith('collection:')) st.addDesktopItem({ id: id.slice('collection:'.length), kind: 'collection' });
          else if (getApp(id)) st.addDesktopItem({ id, kind: 'app' });
        }}
      >
        {items
          .filter((i) => i.kind === 'app')
          .map((i, n) => (
            <DeskApp key={i.id} appId={i.id} index={n} />
          ))}
        {items
          .filter((i) => i.kind === 'collection')
          .map((i, n) => (
            <DeskCollection key={`col-${i.id}`} colId={i.id} index={appCount + n} />
          ))}
        {items
          .filter((i) => i.kind === 'shortcut')
          .map((i, n) => {
            const sc = shortcuts.find((s) => s.id === i.id);
            return sc ? <DeskShortcut key={i.id} sc={sc} index={appCount + colCount + n} /> : null;
          })}
        {stickyIds.map((id) => (
          <StickyNote key={id} id={id} />
        ))}
      </div>
      {menu.element}
      <AddShortcutDialog open={adding} onClose={() => setAdding(false)} onDone={() => undefined} />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void pickWallpaper(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );
}
