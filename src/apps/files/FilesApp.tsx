import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppProps, VNode } from '@/types';
import { VFS_ROOT, VFS_TRASH, vfs } from '@/services/vfs';
import { openFile, launchApp } from '@/services/launch';
import { appForFile, appsThatOpen } from '@/services/appRegistry';
import { useMachine } from '@/services/machine';
import { storageEstimate, formatBytes } from '@/lib/idb';
import { Button, EmptyState, Icon, IconButton, Input, Modal } from '@/components/ui';
import { useContextMenu, type MenuItem } from '@/components/ContextMenu';

/* ---------------------------------------------------------------------------
   Files: the virtual file system in IndexedDB. Folders, rename, trash,
   drag-and-drop import, export, and a quota read-out.
   ------------------------------------------------------------------------- */

/** VFS emits on every mutation; this re-renders the caller when it does. */
function useVfsVersion() {
  const [version, setVersion] = useState(() => vfs.getVersion());
  useEffect(() => {
    const off = vfs.subscribe(() => setVersion(vfs.getVersion()));
    return off;
  }, []);
  return version;
}

const PLACES = [
  { path: '', icon: 'folder' },
  { path: 'Documents', icon: 'file-text' },
  { path: 'Pictures', icon: 'image' },
  { path: 'Music', icon: 'music' },
  { path: 'Downloads', icon: 'download' },
];

function Row({
  node,
  selected,
  onOpen,
  onSelect,
  onMenu,
}: {
  node: VNode;
  selected: boolean;
  onOpen: (n: VNode) => void;
  onSelect: (n: VNode) => void;
  onMenu: (e: React.MouseEvent, n: VNode) => void;
}) {
  return (
    <button
      type="button"
      className={`list-row ${selected ? 'is-selected' : ''}`}
      onClick={() => onSelect(node)}
      onDoubleClick={() => onOpen(node)}
      onContextMenu={(e) => onMenu(e, node)}
    >
      <span className="list-row__icon">
        <Icon name={node.kind === 'folder' ? 'folder' : 'file'} size={16} />
      </span>
      <span className="list-row__main">
        <span className="list-row__title truncate">{node.name}</span>
        <span className="list-row__sub mono truncate">
          {new Date(node.updatedAt).toLocaleDateString()} · {node.kind === 'folder' ? 'folder' : node.mime}
          {node.starred ? ' · starred' : ''}
        </span>
      </span>
      <span className="mono text-xs muted">{node.kind === 'file' ? formatBytes(node.size) : ''}</span>
    </button>
  );
}

export default function FilesApp({ props, setTitle }: AppProps) {
  const version = useVfsVersion();
  const notify = useMachine((s) => s.notify);
  const startFolder = typeof props.nodeId === 'string' ? (props.nodeId as string) : VFS_ROOT;
  const [folderId, setFolderId] = useState(startFolder);
  const [trashView, setTrashView] = useState(props.view === 'trash');
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<'new' | 'rename' | null>(null);
  const [name, setName] = useState('');
  const [dropActive, setDropActive] = useState(false);
  const [quota, setQuota] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menu = useContextMenu();

  useEffect(() => {
    if (typeof props.nodeId === 'string') {
      const node = vfs.get(props.nodeId);
      if (node?.kind === 'folder') setFolderId(node.id);
      else if (node) setFolderId(node.parentId ?? VFS_ROOT);
      setSelected(typeof props.nodeId === 'string' ? (props.nodeId as string) : null);
    }
    if (props.view === 'trash') setTrashView(true);
  }, [props.nodeId, props.view]);

  useEffect(() => {
    void storageEstimate().then(setQuota);
  }, []);

  const folderTitle = trashView ? 'Trash' : vfs.path(folderId) || 'Home';
  useEffect(() => setTitle(folderTitle), [folderTitle, setTitle]);

  const children = useMemo(() => {
    void version;
    const list = trashView ? vfs.children(VFS_TRASH, { trashed: true }) : vfs.children(folderId);
    const q = query.trim().toLowerCase();
    return q ? list.filter((n) => n.name.toLowerCase().includes(q)) : list;
  }, [folderId, trashView, query, version]);

  const starred = useMemo(() => (void version, vfs.all().filter((n) => n.starred && !n.trashedAt)), [version]);

  const open = async (node: VNode) => {
    if (node.kind === 'folder') return setFolderId(node.id);
    if (node.trashedAt) return notify({ title: 'In the trash', body: 'Restore it first.', kind: 'info' });
    openFile(node.id, node.name);
  };

  const importFiles = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (f.size > 4_500_000) {
        notify({ title: 'File too big for this demo', body: `${f.name} (${formatBytes(f.size)})`, kind: 'warning' });
        continue;
      }
      await vfs.createFile(folderId, f);
    }
    void storageEstimate().then(setQuota);
    notify({ title: `Imported ${files.length} file${files.length === 1 ? '' : 's'}`, kind: 'success' });
  };

  const menuFor = (e: React.MouseEvent, node: VNode) => {
    const items: MenuItem[] = trashView
      ? [
          { label: 'Restore', icon: 'refresh', run: () => void vfs.restore(node.id) },
          {
            label: 'Delete forever',
            icon: 'trash',
            danger: true,
            run: () => void vfs.deleteForever(node.id),
          },
        ]
      : [
          { label: 'Open', icon: 'arrow-right', run: () => void open(node) },
          ...(node.kind === 'file'
            ? appsThatOpen(node.name)
                .filter((a) => a.id !== appForFile(node.name)?.id)
                .slice(0, 5)
                .map((a) => ({
                  label: `Open with ${a.title}`,
                  icon: a.icon,
                  run: () => void openFile(node.id, node.name, a.id),
                }))
            : []),
          {
            label: 'Rename',
            icon: 'edit',
            run: () => {
              setName(node.name);
              setSelected(node.id);
              setDialog('rename');
            },
          },
          { label: node.starred ? 'Unstar' : 'Star', icon: 'star', run: () => void vfs.toggleStar(node.id) },
          {
            label: 'Export',
            icon: 'download',
            disabled: node.kind === 'folder',
            run: async () => {
              const blob = (await vfs.readBlob(node.id)) ?? new Blob([node.text ?? ''], { type: node.mime });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = node.name;
              a.click();
              URL.revokeObjectURL(url);
            },
          },
          { label: '', separator: true },
          {
            label: 'Move to trash',
            icon: 'trash',
            danger: true,
            run: () => void vfs.trash(node.id),
          },
        ];
    menu.open(e, items);
  };

  const submitDialog = async () => {
    const value = name.trim();
    if (!value) return setDialog(null);
    const target = dialog === 'rename' ? vfs.get(selected ?? '') : null;
    if (target) await vfs.rename(target.id, value);
    else await vfs.createFolder(folderId, value);
    setDialog(null);
    setName('');
  };

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (!trashView) {
          e.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropActive(false);
        if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
      }}
    >
      <div className="app__bar">
        <IconButton icon="arrow-left" label="Up" onClick={() => {
          const here = vfs.get(folderId);
          if (here?.parentId) setFolderId(here.parentId);
        }} />
        <span className="app__bar-title truncate">{trashView ? 'Trash' : `/${folderTitle.split('/').filter(Boolean).join('/')}`}</span>
        <span className="spacer" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter"
          aria-label="Filter files"
          style={{ width: 140 }}
        />
        {!trashView ? (
          <>
            <IconButton icon="plus" label="New folder" onClick={() => { setName('New folder'); setDialog('new'); }} />
            <IconButton icon="upload" label="Import files" onClick={() => inputRef.current?.click()} />
          </>
        ) : (
          <Button
            size="sm"
            variant="danger"
            icon="trash"
            onClick={async () => {
              await vfs.emptyTrash();
              notify({ title: 'Trash emptied', kind: 'success' });
            }}
          >
            Empty trash
          </Button>
        )}
        <IconButton
          icon="folder"
          label="Back to Home"
          onClick={() => {
            setTrashView(false);
            setFolderId(VFS_ROOT);
          }}
        />
      </div>

      <div className="app__body">
        <aside className="app__pane app__scroll" aria-label="Places">
          <p className="section-label">Places</p>
          <div className="list">
                        {PLACES.map((place) => {
              const node = place.path ? vfs.children(VFS_ROOT).find((n) => n.name === place.path && n.kind === 'folder') : { id: VFS_ROOT };
              if (!node) return null;
              const here = node.id;
              return (
                <button
                  key={place.path || 'home'}
                  type="button"
                  className={`list-row ${!trashView && folderId === here ? 'is-selected' : ''}`}
                  onClick={() => {
                    setTrashView(false);
                    setFolderId(here);
                  }}
                >
                  <span className="list-row__icon">
                    <Icon name={place.icon} size={16} />
                  </span>
                  <span className="list-row__title">{place.path || 'Home'}</span>
                </button>
              );
            })}
            <button
              type="button"
              className={`list-row ${trashView ? 'is-selected' : ''}`}
              onClick={() => setTrashView(true)}
            >
              <span className="list-row__icon">
                <Icon name="trash" size={16} />
              </span>
              <span className="list-row__title">Trash</span>
              <span className="mono text-xs muted">{vfs.counts().trashed}</span>
            </button>
          </div>

          <p className="section-label">Starred</p>
          <div className="list">
            {!starred.length ? <p className="muted text-xs pad-3">Nothing starred.</p> : null}
            {starred.map((n) => (
              <Row
                key={n.id}
                node={n}
                selected={selected === n.id}
                onOpen={open}
                onSelect={(x) => setSelected(x.id)}
                onMenu={menuFor}
              />
            ))}
          </div>

          {quota ? (
            <div className="pad-3 col gap-1">
              <p className="section-label" style={{ padding: 0 }}>
                Storage
              </p>
              <div className="mono text-xs muted">
                {formatBytes(quota.usage)} used{quota.quota ? ` of ${formatBytes(quota.quota)}` : ''}
              </div>
              <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-tertiary)' }}>
                {quota.persisted ? 'kept even when space is tight' : 'not marked persistent'}
              </div>
            </div>
          ) : null}
        </aside>

        <div
          className="app__main app__scroll"
          onContextMenu={(e) => {
            if (e.target !== e.currentTarget) return;
            menu.open(
              e,
              trashView
                ? [{ label: 'Empty trash', icon: 'trash', danger: true, run: () => void vfs.emptyTrash() }]
                : [
                    { label: 'New folder', icon: 'folder', run: () => { setName('New folder'); setDialog('new'); } },
                    { label: 'Import files', icon: 'upload', run: () => inputRef.current?.click() },
                    { label: '', separator: true },
                    { label: 'Open in Terminal', icon: 'terminal', run: () => launchApp('terminal') },
                  ],
            );
          }}
        >
          {dropActive ? (
            <p className="pill pill--accent" style={{ margin: 'var(--space-2)' }}>
              Drop to import into {folderTitle}
            </p>
          ) : null}
          {!children.length ? (
            <EmptyState
              icon={trashView ? 'trash' : 'folder'}
              title={trashView ? 'Trash is empty' : 'Nothing here yet'}
              body={trashView ? 'Deleted files wait here until you empty the trash.' : 'Drag files into this window, or make a folder.'}
            />
          ) : (
            <div className="list" role="listbox" aria-label={folderTitle}>
              {children.map((n) => (
                <Row
                  key={n.id}
                  node={n}
                  selected={selected === n.id}
                  onOpen={open}
                  onSelect={(x) => setSelected(x.id)}
                  onMenu={menuFor}
                />
              ))}
            </div>
          )}
          {menu.element}
        </div>
      </div>

      <div className="app__foot row text-xs muted">
        <Icon name="info" size={12} />
        {children.length} item{children.length === 1 ? '' : 's'} · double-click opens with the matching app ·
        files never leave this device
        <span className="spacer" />
        <Button
          size="sm"
          variant="ghost"
          icon="save"
          onClick={async () => {
            const node = selected ? vfs.get(selected) : null;
            if (!node || node.kind !== 'file') return notify({ title: 'Select a file first', kind: 'info' });
            const blob = await vfs.readBlob(node.id);
            if (!blob) return notify({ title: 'Nothing to save', kind: 'warning' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = node.name;
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          Export selected
        </Button>
      </div>

      <Modal
        open={!!dialog}
        onClose={() => setDialog(null)}
        title={dialog === 'rename' ? 'Rename' : 'New folder'}
        footer={
          <>
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="primary" icon="check" onClick={() => void submitDialog()}>
              {dialog === 'rename' ? 'Rename' : 'Create'}
            </Button>
          </>
        }
      >
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void submitDialog()}
          aria-label="Name"
        />
      </Modal>

      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void importFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
