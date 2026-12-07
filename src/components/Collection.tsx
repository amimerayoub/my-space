import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CollectionManifest, CollectionOverride } from '@/types';
import { compositeLayout, collectionDescription, collectionName, getCollection, resolveCollectionApps } from '@/apps/collections';
import { loadSuiteTools } from '@/services/suiteTools';
import { launchApp, lastUsedAppOf, openCollectionApps } from '@/services/launch';
import { useMachine } from '@/services/machine';
import { useUi } from '@/services/ui';
import { useI18n, useT } from '@/services/i18n';
import { AppIcon } from './AppIcon';
import { Icon } from './Icon';
import { Badge, Button, Input, Modal } from './ui';
import { useContextMenu, type MenuItem } from './ContextMenu';

/* ---------------------------------------------------------------------------
   Collection UI: the composite group icon (pure CSS glass tile, no image
   asset), the Start-menu list group, and the folder tile + glass popover used
   by the launcher grid and the desktop. Everything reads the collections
   manifest + persisted user overrides; nothing here knows an app id.
   ------------------------------------------------------------------------- */

export const DRAG_APP = 'application/x-emu-app';

/** Apps of a collection under the user's current overrides, subscribed. */
export function useCollectionApps(col: CollectionManifest) {
  const override = useMachine((s) => s.menuOverrides[col.id]) as CollectionOverride | undefined;
  return resolveCollectionApps(col, override);
}

/** The composite group icon: one glass tile, 2x2 app icons inside.
 * 3 apps render 2+1 centered, 5+ render the first 4 with a "+N" badge. */
export function CollectionIcon({
  col,
  size,
  eager = false,
}: {
  col: CollectionManifest;
  size: number;
  eager?: boolean;
}) {
  const apps = useCollectionApps(col);
  const locale = useI18n((s) => s.locale);
  const override = useMachine((s) => s.menuOverrides[col.id]) as CollectionOverride | undefined;
  const { cells, badge } = compositeLayout(apps.length);
  const pad = size <= 28 ? 3 : Math.max(4, Math.round(size / 8));
  const gap = size <= 28 ? 2 : Math.max(3, Math.round(size / 16));
  const cell = Math.max(8, Math.round((size - pad * 2 - gap) / 2));
  return (
    <span
      className="col-icon"
      data-count={cells || 1}
      role="img"
      aria-label={`${collectionName(col, locale, override)} - ${collectionDescription(col, locale)}`}
      style={{ width: size, height: size, padding: pad, gap }}
    >
      {cells === 0 ? <Icon name="folder" size={Math.max(14, cell)} /> : null}
      {apps.slice(0, cells).map((app) => (
        <AppIcon key={app.id} id={app.iconId ?? app.id} size={cell} eager={eager} />
      ))}
      {badge > 0 ? (
        <span className="col-icon__badge mono" aria-hidden="true">
          +{badge}
        </span>
      ) : null}
    </span>
  );
}

/** Set the drag payload understood by the desktop+drop handler. Colon-prefixed
 * ids keep collections addressable (`collection:image-suite`). */
export function setAppDrag(data: DataTransfer, id: string) {
  try {
    data.setData(DRAG_APP, id);
    data.setData('text/plain', id);
  } catch {
    /* engines without custom MIME support: the plain copy may still work */
  }
}

export function readAppDrag(data: DataTransfer | null): string | null {
  if (!data) return null;
  const v = data.getData(DRAG_APP) || data.getData('text/plain');
  return /^[a-z0-9][a-z0-9:-]*$/i.test(v) ? v : null;
}

/** Per-collection context menu. `mode` picks Open vs Collapse for the first row. */
export function useCollectionMenu(col: CollectionManifest, mode: 'list' | 'tile', onRename: () => void) {
  const t = useT();
  const menu = useContextMenu();
  const override = useMachine((s) => s.menuOverrides[col.id]) as CollectionOverride | undefined;
  const collapsed = override?.collapsed ?? col.defaultState === 'collapsed';
  const ungrouped = override?.ungrouped ?? false;
  const onDesktop = useMachine((s) => s.desktopItems.some((i) => i.kind === 'collection' && i.id === col.id));
  const apps = useCollectionApps(col);

  const items: MenuItem[] = [
    mode === 'list'
      ? {
          label: collapsed ? t('collection.expand') : t('collection.collapse'),
          icon: collapsed ? 'chevron-right' : 'chevron-down',
          run: () => useMachine.getState().patchCollectionOverride(col.id, { collapsed: !collapsed }),
        }
      : { label: t('collection.openFolder'), icon: 'folder', run: () => useUi.getState().pingCollection(col.id) },
    {
      label: `${t('collection.openAll')} (${apps.length})`,
      icon: 'layers',
      shortcut: 'Alt+↵',
      disabled: !apps.length,
      run: () => {
        openCollectionApps(col.id);
        useUi.getState().closeOverlays();
      },
    },
    ...(col.hubAppId
      ? ([{ label: t('collection.openSuite'), icon: 'grid', run: () => launchApp(col.hubAppId!) }] as MenuItem[])
      : []),
    { label: '', separator: true },
    {
      label: onDesktop ? t('collection.unpinDesktop') : t('collection.pinDesktop'),
      icon: onDesktop ? 'minus' : 'monitor',
      run: () => {
        const st = useMachine.getState();
        if (onDesktop) st.removeDesktopItem({ id: col.id, kind: 'collection' });
        else st.addDesktopItem({ id: col.id, kind: 'collection' });
      },
    },
    {
      label: t('collection.pinDock'),
      icon: 'pin',
      run: () => {
        const st = useMachine.getState();
        const id = lastUsedAppOf(col.id) ?? apps[0]?.id;
        if (id && !st.pinnedApps.includes(id)) st.setPinnedApps([...st.pinnedApps, id]);
      },
    },
    { label: '', separator: true },
    { label: t('collection.rename'), icon: 'edit', run: onRename },
    {
      label: ungrouped ? t('collection.regroup') : t('collection.ungroup'),
      icon: ungrouped ? 'folder' : 'arrow-right',
      run: () => useMachine.getState().patchCollectionOverride(col.id, { ungrouped: !ungrouped }),
    },
    {
      label: t('collection.reset'),
      icon: 'sparkles',
      danger: true,
      run: () => useMachine.getState().resetCollectionOverride(col.id),
    },
  ];

  return { items, open: (e: React.MouseEvent) => menu.open(e, items), element: menu.element };
}

/** Glass folder popover, anchored to its tile; focus-trapped dialog, Esc or
 * click-away closes it, and it is unmounted entirely while closed. */
export function CollectionPopover({
  col,
  anchor,
  onClose,
}: {
  col: CollectionManifest;
  anchor: { left: number; top: number; bottom: number };
  onClose: () => void;
}) {
  const t = useT();
  const locale = useI18n((s) => s.locale);
  const override = useMachine((s) => s.menuOverrides[col.id]) as CollectionOverride | undefined;
  const seenApps = useMachine((s) => s.seenApps);
  const lowResource = useMachine((s) => s.settings.reducedMotion);
  const apps = useCollectionApps(col);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: anchor.left, y: anchor.bottom + 8 });
  const name = collectionName(col, locale, override);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = anchor.bottom + 8;
    setPos({
      x: Math.max(8, Math.min(anchor.left, window.innerWidth - r.width - 8)),
      y: below + r.height > window.innerHeight ? Math.max(8, anchor.top - r.height - 8) : below,
    });
  }, [anchor]);

  useEffect(() => {
    loadSuiteTools();
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      if (!ref.current?.contains(target) && !target.closest?.(`[data-col-anchor="${col.id}"]`)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const f = ref.current?.querySelectorAll<HTMLElement>('button:not([disabled])');
      if (!f?.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [col.id, onClose]);

  const openOne = (id: string) => {
    launchApp(id);
    onClose();
    useUi.getState().closeOverlays();
  };

  return createPortal(
    <div
      ref={ref}
      className={`col-pop ${lowResource ? '' : 'col-pop--anim'}`}
      style={{ left: pos.x, top: pos.y }}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="col-pop__head">
        <CollectionIcon col={col} size={24} />
        <span className="col-pop__name">{name}</span>
        <span className="col-pop__count mono">
          {t('collection.appsCount', { n: apps.length })}
        </span>
        {col.hubAppId ? (
          <button
            type="button"
            className="icon-btn"
            title={t('collection.openSuite')}
            aria-label={t('collection.openSuite')}
            onClick={() => {
              launchApp(col.hubAppId!);
              onClose();
              useUi.getState().closeOverlays();
            }}
          >
            <Icon name="grid" size={14} />
          </button>
        ) : null}
      </div>
      <div className="col-pop__grid" data-count={Math.min(4, apps.length) || 1}>
        {apps.map((a) => (
          <button
            key={a.id}
            type="button"
            className="col-pop__app"
            draggable={!lowResource}
            onDragStart={(e) => setAppDrag(e.dataTransfer, a.id)}
            onClick={() => openOne(a.id)}
            title={`${a.title}${a.description ? ` - ${a.description}` : ''}`}
          >
            <AppIcon id={a.iconId ?? a.id} size={40} eager />
            <span>{a.title}</span>
            {a.isNew && !seenApps.includes(a.id) ? <Badge kind="accent">{t('badge.new')}</Badge> : null}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

/** Folder tile for grids (launcher grid, desktop). Click opens the glass
 * popover; Alt+Enter opens every app; the tile is draggable to the desktop. */
export function CollectionFolderTile({ col, desktop = false }: { col: CollectionManifest; desktop?: boolean }) {
  const locale = useI18n((s) => s.locale);
  const override = useMachine((s) => s.menuOverrides[col.id]) as CollectionOverride | undefined;
  const lowResource = useMachine((s) => s.settings.reducedMotion);
  const ping = useUi((s) => s.collectionPing);
  const name = collectionName(col, locale, override);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ left: number; top: number; bottom: number } | null>(null);
  const menu = useCollectionMenu(col, 'tile', () => useUi.getState().renameCollection(col.id));

  const openPop = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setAnchor({ left: r.left, top: r.top, bottom: r.bottom });
  };

  useEffect(() => {
    loadSuiteTools();
  }, []);

  useEffect(() => {
    if (ping?.id === col.id) openPop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ping]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`app-cell col-tile ${desktop ? 'col-tile--desk' : ''}`}
        data-col-anchor={col.id}
        aria-label={name}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        draggable={!lowResource}
        onDragStart={(e) => setAppDrag(e.dataTransfer, `collection:${col.id}`)}
        onClick={openPop}
        onDoubleClick={desktop ? openPop : undefined}
        onKeyDown={(e) => {
          if (e.altKey && e.key === 'Enter') {
            e.preventDefault();
            openCollectionApps(col.id);
          }
        }}
        onContextMenu={menu.open}
        title={collectionDescription(col, locale)}
      >
        <CollectionIcon col={col} size={desktop ? 56 : 48} />
        <span>{name}</span>
      </button>
      {anchor ? <CollectionPopover col={col} anchor={anchor} onClose={() => setAnchor(null)} /> : null}
      {menu.element}
    </>
  );
}

/** Globally-mounted rename dialog for collections (ui.renameCollection). */
export function CollectionOverlays() {
  const t = useT();
  const id = useUi((s) => s.collectionRename);
  const locale = useI18n((s) => s.locale);
  const override = useMachine((s) => (id ? s.menuOverrides[id] : undefined)) as CollectionOverride | undefined;
  const col = id ? getCollection(id) : undefined;
  const [value, setValue] = useState('');

  useEffect(() => {
    if (col) setValue(collectionName(col, locale, override));
  }, [col, locale, override]);

  if (!col) return null;
  const save = () => {
    const name = value.trim();
    const keep = name && name !== col.name.en ? name : undefined;
    useMachine.getState().patchCollectionOverride(col.id, { name: keep });
    useUi.getState().renameCollection(null);
  };
  return (
    <Modal
      open
      onClose={() => useUi.getState().renameCollection(null)}
      title={t('collection.rename')}
      footer={
        <>
          <Button onClick={() => useUi.getState().renameCollection(null)}>{t('common.cancel')}</Button>
          <Button variant="primary" icon="pin" onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
        aria-label={t('common.name')}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
    </Modal>
  );
}

/** The Start-menu (list layout) group: header with the composite icon and a
 * chevron, animated ≤150 ms, 48 px app rows with icon, name, one-line desc. */
export function CollectionGroup({ col }: { col: CollectionManifest }) {
  const t = useT();
  const locale = useI18n((s) => s.locale);
  const override = useMachine((s) => s.menuOverrides[col.id]) as CollectionOverride | undefined;
  const collapsedForced = override?.collapsed ?? col.defaultState === 'collapsed';
  const seenApps = useMachine((s) => s.seenApps);
  const pinnedApps = useMachine((s) => s.pinnedApps);
  const apps = useCollectionApps(col);
  const name = collectionName(col, locale, override);
  const menu = useCollectionMenu(col, 'list', () => useUi.getState().renameCollection(col.id));
  const rowMenu = useContextMenu();

  useEffect(() => {
    loadSuiteTools();
  }, []);

  if (!apps.length) return null;
  const collapsed = collapsedForced;

  const openOne = (id: string) => {
    launchApp(id);
    useUi.getState().setLauncher(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const root = e.currentTarget as HTMLElement;
    const rows = Array.from(root.querySelectorAll<HTMLElement>('.col-group__header, .col-group__row'));
    const i = rows.indexOf(e.target as HTMLElement);
    if (e.altKey && e.key === 'Enter') {
      e.preventDefault();
      openCollectionApps(col.id);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      rows[Math.min(rows.length - 1, i + 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      rows[Math.max(0, i - 1)]?.focus();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      useMachine.getState().patchCollectionOverride(col.id, { collapsed: false });
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-col-anchor="${col.id}"] .col-group__row`)?.focus());
    } else if (e.key === 'ArrowLeft' && i === 0) {
      e.preventDefault();
      useMachine.getState().patchCollectionOverride(col.id, { collapsed: true });
    }
  };

  return (
    <div className="col-group" role="group" aria-label={name} onKeyDown={onKeyDown} data-col-anchor={col.id}>
      <button
        type="button"
        className="col-group__header"
        aria-expanded={!collapsed}
        onClick={() => useMachine.getState().patchCollectionOverride(col.id, { collapsed: !collapsedForced })}
        onContextMenu={menu.open}
        title={collectionDescription(col, locale)}
      >
        <span
          className="col-group__icon"
          role="button"
          tabIndex={0}
          aria-label={t('collection.openAll')}
          title={t('collection.openAll')}
          onClick={(e) => {
            e.stopPropagation();
            openCollectionApps(col.id);
            useUi.getState().setLauncher(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.stopPropagation();
              e.preventDefault();
              openCollectionApps(col.id);
              useUi.getState().setLauncher(false);
            }
          }}
        >
          <CollectionIcon col={col} size={32} />
        </span>
        <span className="col-group__titles">
          <span className="col-group__name">{name}</span>
          <span className="col-group__desc">{collectionDescription(col, locale)}</span>
        </span>
        <Icon name={collapsed ? 'chevron-right' : 'chevron-down'} size={16} />
      </button>
      <div className={`col-group__wrap ${collapsed ? 'is-collapsed' : ''}`} aria-hidden={collapsed}>
        <div className="col-group__inner">
          {apps.map((a) => (
            <button
              key={a.id}
              type="button"
              className="col-group__row"
              draggable
              onDragStart={(e) => setAppDrag(e.dataTransfer, a.id)}
              onClick={() => openOne(a.id)}
              onContextMenu={(e) =>
                rowMenu.open(e, [
                  { label: `${t('common.open')} ${a.title}`, icon: 'arrow-right', run: () => openOne(a.id) },
                  {
                    label: pinnedApps.includes(a.id) ? t('dock.unpin') : t('dock.pin'),
                    icon: 'pin',
                    run: () =>
                      useMachine
                        .getState()
                        .setPinnedApps(
                          pinnedApps.includes(a.id)
                            ? pinnedApps.filter((x) => x !== a.id)
                            : [...pinnedApps, a.id],
                        ),
                  },
                  { label: '', separator: true },
                  {
                    label: t('collection.hideFrom'),
                    icon: 'eye',
                    run: () =>
                      useMachine.getState().patchCollectionOverride(col.id, {
                        hiddenApps: [...(override?.hiddenApps ?? []), a.id],
                      }),
                  },
                ])
              }
              title={`${a.title}${a.description ? ` - ${a.description}` : ''}`}
            >
              <AppIcon id={a.iconId ?? a.id} size={32} />
              <span className="col-group__rowtexts">
                <span className="col-group__rowname">{a.title}</span>
                <span className="col-group__rowdesc">{a.description}</span>
              </span>
              {a.isNew && !seenApps.includes(a.id) ? <Badge kind="accent">{t('badge.new')}</Badge> : null}
            </button>
          ))}
        </div>
      </div>
      {menu.element}
      {rowMenu.element}
    </div>
  );
}
