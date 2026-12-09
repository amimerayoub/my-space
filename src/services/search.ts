import { isExpression, formatGrouped, evaluateExpression } from '@/lib/calc';
import { searchApps, getApp } from './appRegistry';
import { launchApp } from './launch';
import { vfs } from './vfs';
import { useMachine } from './machine';
import { useWindows } from './windows';
import { useUi } from './ui';
import { collections, collectionHay, collectionName, resolveCollectionApps } from '@/apps/collections';
import { rankSuiteTools, openSuiteTool, suiteTools, suiteLabel } from './suiteTools';
import { useI18n } from './i18n';

export interface SearchResult {
  id: string;
  group: string;
  label: string;
  hint?: string;
  /** line-icon key, used when there is no artwork */
  icon: string;
  /** pack app id, preferred over `icon` when present */
  iconId?: string;
  run: () => void;
}

const settingsSections: { id: string; label: string; icon: string }[] = [
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'desktop', label: 'Desktop & dock', icon: 'monitor' },
  { id: 'language', label: 'Language & region', icon: 'globe' },
  { id: 'storage', label: 'Storage', icon: 'archive' },
  { id: 'privacy', label: 'Privacy', icon: 'shield' },
  { id: 'keyboard', label: 'Keyboard shortcuts', icon: 'key' },
  { id: 'about', label: 'About this machine', icon: 'info' },
];

export function searchAll(rawQuery: string): SearchResult[] {
  const query = rawQuery.trim();
  if (!query) return [];
  const q = query.toLowerCase();
  const out: SearchResult[] = [];

  // calculator
  if (isExpression(query)) {
    try {
      const { value } = evaluateExpression(query);
      out.push({
        id: 'calc',
        group: 'Calculator',
        label: `${query.replace(/\s+/g, ' ')} = ${formatGrouped(value)}`,
        hint: 'Copy result',
        icon: 'calculator',
        run: () => {
          void navigator.clipboard?.writeText(String(value));
          useMachine.getState().notify({ title: 'Copied', body: `${value}`, kind: 'success' });
        },
      });
    } catch {
      /* not a valid expression */
    }
  }

  for (const app of searchApps(q).slice(0, 6)) {
    const col = collections.find((c) => c.id === app.collection);
    out.push({
      id: `app:${app.id}`,
      group: 'Applications',
      label: app.title,
      hint: col ? collectionName(col, useI18n.getState().locale, useMachine.getState().menuOverrides[col.id]) : app.category,
      icon: app.icon,
      iconId: app.iconId ?? app.id,
      run: () => launchApp(app.id),
    });
  }

  // collection groups: match the collection name, its keywords and app ids
  for (const col of collections) {
    const override = useMachine.getState().menuOverrides[col.id];
    if (override?.ungrouped || !collectionHay(col, useI18n.getState().locale, override).includes(q)) continue;
    const n = resolveCollectionApps(col, override).length;
    out.push({
      id: `col:${col.id}`,
      group: 'Collections',
      label: collectionName(col, useI18n.getState().locale, override),
      hint: n ? `${n} apps · local tools` : col.name.en,
      icon: 'folder',
      run: () => (col.hubAppId ? launchApp(col.hubAppId) : useUi.getState().setLauncher(true)),
    });
  }

  // tools inside the collections ("compress", "jpg to png", "mockup", …):
  // opens the right app with #tool=<slug> selected
  for (const tool of rankSuiteTools(q, suiteTools(), 4)) {
    const app = getApp(tool.app);
    if (!app) continue;
    out.push({
      id: `tool:${tool.slug}`,
      group: 'Suite tools',
      label: tool.name,
      hint: `${app.title} · ${suiteLabel(tool)}`,
      icon: app.icon,
      iconId: app.iconId ?? app.id,
      run: () => openSuiteTool(tool),
    });
  }

  const notes = useMachine
    .getState()
    .notes.filter((n) => `${n.title} ${n.body} ${n.tags.join(' ')}`.toLowerCase().includes(q))
    .slice(0, 5);
  for (const note of notes) {
    out.push({
      id: `note:${note.id}`,
      group: 'Notes',
      label: note.title || 'Untitled note',
      hint: note.body.slice(0, 80),
      icon: 'note',
      run: () => launchApp('notes', { noteId: note.id }),
    });
  }

  for (const file of vfs.search(q, 6)) {
    out.push({
      id: `file:${file.id}`,
      group: 'Files',
      label: file.name,
      hint: vfs.path(file.id),
      icon: file.kind === 'folder' ? 'folder' : 'file',
      run: () => launchApp('files', { path: vfs.path(file.id) }),
    });
  }

  for (const sc of useMachine.getState().shortcuts) {
    if (`${sc.label} ${sc.url}`.toLowerCase().includes(q)) {
      out.push({
        id: `sc:${sc.id}`,
        group: 'Web shortcuts',
        label: sc.label,
        hint: sc.url,
        icon: 'globe',
        run: () => launchApp('browser', { url: sc.url, title: sc.label }),
      });
    }
  }

  for (const section of settingsSections) {
    if (section.label.toLowerCase().includes(q)) {
      out.push({
        id: `settings:${section.id}`,
        group: 'Settings',
        label: section.label,
        hint: 'System settings',
        icon: section.icon,
        run: () => launchApp('settings', { section: section.id }),
      });
    }
  }

  // small commands
  const commands: { key: string; label: string; icon: string; run: () => void }[] = [
    {
      key: 'theme dark',
      label: 'Switch to dark mode',
      icon: 'moon',
      run: () => useMachine.getState().patchSettings({ mode: 'dark' }),
    },
    {
      key: 'theme light',
      label: 'Switch to light mode',
      icon: 'sun',
      run: () => useMachine.getState().patchSettings({ mode: 'light' }),
    },
    {
      key: 'lock',
      label: 'Lock the machine',
      icon: 'lock',
      run: () => window.dispatchEvent(new CustomEvent('emu:lock')),
    },
    {
      key: 'new note',
      label: 'New note',
      icon: 'plus',
      run: () => launchApp('notes', { new: true }),
    },
    {
      key: 'task manager',
      label: 'Open task manager',
      icon: 'monitor',
      run: () => launchApp('taskmanager'),
    },
  ];
  for (const c of commands) {
    if (c.key.includes(q) || q.includes(c.key)) {
      out.push({ id: `cmd:${c.key}`, group: 'Actions', label: c.label, icon: c.icon, run: c.run });
    }
  }

  return out.slice(0, 24);
}

export function windowCount() {
  return useWindows.getState().windows.length;
}
