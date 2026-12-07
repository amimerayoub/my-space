import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import { useUi } from '@/services/ui';
import { useMachine } from '@/services/machine';
import { allApps, appsByCategory, categoryLabels, iconIdFor, iconIdForTool } from '@/services/appRegistry';
import { launchApp } from '@/services/launch';
import { tools } from '@/services/tools';
import { collections, collectionForApp, collectionName } from '@/apps/collections';
import { rankSuiteTools, suiteTools, useSuiteTools, openSuiteTool } from '@/services/suiteTools';
import { CollectionFolderTile, CollectionGroup } from './Collection';
import { useT, useI18n } from '@/services/i18n';
import { useContextMenu } from './ContextMenu';
import { PowerMenu } from './TopBar';
import { Badge, Kbd } from './ui';
import type { AppCategory } from '@/types';

const CATS: (AppCategory | 'all' | 'tools')[] = [
  'all',
  'system',
  'productivity',
  'utilities',
  'games',
  'tools',
];

export function openTool(id: string) {
  const tool = tools.find((t) => t.id === id);
  if (!tool) return;
  if (tool.mode === 'native' && tool.appId) launchApp(tool.appId);
  else if (tool.mode === 'embedded' && tool.url) launchApp('browser', { url: tool.url, title: tool.name });
  else if (tool.url) window.open(tool.url, '_blank', 'noopener,noreferrer');
}

export function Launcher() {
  const t = useT();
  const menu = useContextMenu();
  const lang = useI18n((s) => s.locale);
  const pinnedApps = useMachine((s) => s.pinnedApps);
  const setPinnedApps = useMachine((s) => s.setPinnedApps);
  const overrides = useMachine((s) => s.menuOverrides);
  const seenApps = useMachine((s) => s.seenApps);
  const lowResource = useMachine((s) => s.settings.reducedMotion);
  const layout = useMachine((s) => s.settings.layout);
  const open = useUi((s) => s.launcher);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<typeof CATS[number]>('all');
  useSuiteTools(open); // tool index joins search once the menu is actually open

  const needle = q.trim().toLowerCase();
  const searching = needle.length > 0;
  // Which collections currently render as a group (not flat):
  // cat 'all', no query, not ungrouped by the user. Low-resource mode always
  // uses the flat Start list; macOS layout gets a folder tile in the grid.
  const showGroups = cat === 'all' && !searching;
  const listMode = lowResource || layout !== 'macos';
  const visibleCollections = showGroups
    ? collections.filter((c) => !overrides[c.id]?.ungrouped)
    : [];
  const groupedIds = new Set(visibleCollections.flatMap((c) => c.apps));

  const apps = useMemo(() => {
    if (cat === 'tools') return [];
    const list = cat === 'all' ? allApps() : appsByCategory(cat);
    const shown = searching || cat !== 'all' ? list : list.filter((a) => !groupedIds.has(a.id));
    if (!needle) return shown;
    return shown.filter((a) =>
      `${a.title} ${a.description ?? ''} ${a.keywords?.join(' ') ?? ''}`.toLowerCase().includes(needle),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, needle, groupedIds.size]);

  const toolHits = searching ? rankSuiteTools(needle, suiteTools(), 4) : [];

  if (!open) return null;

  return (
    <div className="launcher" onMouseDown={(e) => e.target === e.currentTarget && useUi.getState().setLauncher(false)}>
      <div className="launcher__panel" role="dialog" aria-modal="true" aria-label={t('launcher.title')}>
        <div className="launcher__head">
          <label className="launcher__search">
            <Icon name="search" size={16} />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('shell.search')}
              aria-label={t('shell.search')}
            />
            {q ? (
              <button type="button" onClick={() => setQ('')} aria-label={t('common.close')}>
                <Icon name="close" size={14} />
              </button>
            ) : null}
          </label>
        </div>

        <div className="launcher__cats" role="tablist" aria-label={t('launcher.title')}>
          {CATS.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={cat === c}
              className={`chip ${cat === c ? 'is-active' : ''}`}
              onClick={() => setCat(c)}
            >
              {categoryLabels[c as keyof typeof categoryLabels] ?? 'Tools'}
            </button>
          ))}
        </div>

        {cat === 'tools' ? (
          <div className="launcher__grid">
            {tools.map((tool) => (
              <button key={tool.id} type="button" className="app-cell" onClick={() => openTool(tool.id)}>
                <AppIcon id={iconIdForTool(tool) ?? 'get-started'} size={44} />
                <span>{tool.name}</span>
                <span className="mono muted">{tool.mode === 'external' ? 'new tab' : tool.mode}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            {/* Start-menu list layout: collection groups above the app grid */}
            {visibleCollections.map((col) =>
              listMode ? <CollectionGroup key={col.id} col={col} /> : null,
            )}
            <div className="launcher__grid">
              {visibleCollections.map((col) =>
                listMode ? null : <CollectionFolderTile key={col.id} col={col} />,
              )}
              {apps.map((app) => {
                const col = collectionForApp(app.id);
                const flat = searching || cat !== 'all' || !visibleCollections.some((c) => c.apps.includes(app.id));
                return (
                  <button
                    key={app.id}
                    type="button"
                    className="app-cell"
                    onClick={() => {
                      launchApp(app.id);
                      useUi.getState().setLauncher(false);
                    }}
                    title={`${app.title}${app.description ? ` — ${app.description}` : ''}`}
                    onContextMenu={(e) =>
                      menu.open(e, [
                        {
                          label: `${t('common.open')} ${app.title}`,
                          icon: 'arrow-right',
                          run: () => {
                            launchApp(app.id);
                            useUi.getState().setLauncher(false);
                          },
                        },
                        {
                          label: pinnedApps.includes(app.id) ? t('dock.unpin') : t('dock.pin'),
                          icon: 'pin',
                          run: () =>
                            setPinnedApps(
                              pinnedApps.includes(app.id)
                                ? pinnedApps.filter((x) => x !== app.id)
                                : [...pinnedApps, app.id],
                            ),
                        },
                        ...(app.collection && flat && col
                          ? [
                              {
                                label: t('collection.showIn').replace('{name}', collectionName(col, lang, overrides[col.id])),
                                icon: 'folder',
                                run: () => {
                                  useMachine.getState().patchCollectionOverride(col.id, { collapsed: false, ungrouped: false });
                                  setQ('');
                                },
                              },
                            ]
                          : []),
                        { label: '', separator: true },
                        {
                          label: 'Add to desktop',
                          icon: 'monitor',
                          run: () => useMachine.getState().addDesktopItem({ id: app.id, kind: 'app' }),
                        },
                      ])
                    }
                  >
                    <AppIcon id={iconIdFor(app) ?? app.id} size={44} />
                    <span>{app.title}</span>
                    {app.isNew && !seenApps.includes(app.id) ? <Badge kind="accent">{t('badge.new')}</Badge> : null}
                    {flat && col ? <span className="col-chip">{collectionName(col, lang, overrides[col.id])}</span> : null}
                  </button>
                );
              })}
              {/* collection tools found by name: "compress", "jpg to png", … */}
              {toolHits.map((tool) => {
                const host = allApps().find((a) => a.id === tool.app);
                return (
                  <button
                    key={`tool-${tool.slug}`}
                    type="button"
                    className="app-cell app-cell--tool"
                    onClick={() => {
                      openSuiteTool(tool);
                      useUi.getState().setLauncher(false);
                    }}
                    title={`${tool.name} — ${host?.title ?? tool.app}`}
                  >
                    <AppIcon id={host ? host.iconId ?? host.id : 'image-lab'} size={44} />
                    <span>{tool.name}</span>
                    <span className="col-chip">{host?.title ?? tool.app}</span>
                  </button>
                );
              })}
              {!apps.length && !toolHits.length ? <p className="muted pad-3">{t('launcher.noResults')}</p> : null}
            </div>
          </>
        )}

        {menu.element}
        <div className="launcher__foot">
          <span className="row">
            <Kbd>Esc</Kbd> {t('shell.searchHint')}
          </span>
          <span className="row">
            <button
              type="button"
              className="icon-btn"
              aria-label={t('shell.lock')}
              title={t('shell.lock')}
              onClick={() => {
                useUi.getState().setLauncher(false);
                useUi.getState().setLocked(true);
              }}
            >
              <Icon name="lock" size={16} />
            </button>
            <PowerMenu />
          </span>
        </div>
      </div>
    </div>
  );
}
