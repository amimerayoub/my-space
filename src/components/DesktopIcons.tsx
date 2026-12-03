import { useRef, useState } from 'react';
import { AppTile, Icon } from './Icon';
import { ShortcutIcon } from './ShortcutIcon';
import { useMachine } from '@/services/machine';
import { getApp } from '@/services/appRegistry';
import { launchApp } from '@/services/launch';
import { useUi } from '@/services/ui';
import { useContextMenu, type MenuItem } from './ContextMenu';
import { useT } from '@/services/i18n';
import { openWebsiteShortcut } from './Dock';
import { normalizeUrl, letterIcon } from '@/lib/favicon';
import { VFS_ROOT } from '@/services/vfs';
import { Button, Field, Input, Modal, Segmented } from './ui';
import type { Shortcut } from '@/types';

/* ---------------------------------------------------------------------------
   Desktop: icons (apps + website shortcuts) and pinned sticky notes, both
   draggable on a coarse grid, both with a right-click menu.
   ------------------------------------------------------------------------- */

const GRID = 96;
const ROW = 104;
const snap = (v: number, cell: number) => Math.max(0, Math.round(v / cell) * cell);

function useDrag(initial: { x: number; y: number } | undefined, onEnd?: (p: { x: number; y: number }) => void) {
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
        x: snap(ev.clientX - hostRect.left - dx, GRID),
        y: snap(ev.clientY - hostRect.top - dy, ROW),
      });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const next = {
        x: snap(ev.clientX - hostRect.left - dx, GRID),
        y: snap(ev.clientY - hostRect.top - dy, ROW),
      };
      setPos(next);
      onEnd?.(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return { ref, pos, start };
}

function DeskApp({ appId }: { appId: string }) {
  const t = useT();
  const app = getApp(appId);
  const positions = useMachine((s) => s.desktopPositions);
  const move = useMachine((s) => s.moveDesktopItem);
  const removeDesktop = useMachine((s) => s.removeDesktopItem);
  const pin = useMachine((s) => s.setPinnedApps);
  const pinnedApps = useMachine((s) => s.pinnedApps);
  const key = `app:${appId}`;
  const { ref, pos, start } = useDrag(positions[key], (p) => move(key, p));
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
      <AppTile name={app.icon} size={44} />
      <span className="desk-icon__label">{app.title}</span>
    </div>
  );
}

function DeskShortcut({ sc }: { sc: Shortcut }) {
  const t = useT();
  const positions = useMachine((s) => s.desktopPositions);
  const move = useMachine((s) => s.moveDesktopItem);
  const removeShortcut = useMachine((s) => s.removeShortcut);
  const removeDesktop = useMachine((s) => s.removeDesktopItem);
  const key = `shortcut:${sc.id}`;
  const { ref, pos, start } = useDrag(positions[key], (p) => move(key, p));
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
      <ShortcutIcon label={sc.label} url={sc.url} custom={sc.icon} size={44} />
      <span className="desk-icon__label">{sc.label}</span>
      <span className="desk-icon__badge">
        <Icon name="external" size={9} />
      </span>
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
        left: pos.x >= 0 ? pos.x : 24 + (note.id.charCodeAt(5) % 4) * 60,
        top: pos.y >= 0 ? pos.y : 140,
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

  const stickyIds = notes.filter((n) => n.onDesktop).map((n) => n.id);

  return (
    <>
      <div
        className="desktop-icons"
        onContextMenu={(e) => e.target === e.currentTarget && menu.open(e, blankMenu)}
        onDoubleClick={(e) => e.target === e.currentTarget && useUi.getState().setLauncher(true)}
      >
        {items
          .filter((i) => i.kind === 'app')
          .map((i) => (
            <DeskApp key={i.id} appId={i.id} />
          ))}
        {items
          .filter((i) => i.kind === 'shortcut')
          .map((i) => {
            const sc = shortcuts.find((s) => s.id === i.id);
            return sc ? <DeskShortcut key={i.id} sc={sc} /> : null;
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
