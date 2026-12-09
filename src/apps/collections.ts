import type { AppDefinition, CollectionManifest, CollectionOverride, Locale } from '@/types';
import { appRegistry } from './index';

/* ---------------------------------------------------------------------------
   Collections — groups of apps (like Windows folder groups or a Launchpad
   folder) defined purely as data. Adding a collection = one entry in the
   array below plus a `collection` field on the apps. Every surface (launcher
   group, folder tile, composite icon, hub, search, context menus) reads this
   file; none of them hard-codes an app id.
   ------------------------------------------------------------------------- */

export const collections: CollectionManifest[] = [
  {
    id: 'image-suite',
    name: { en: 'Image Suite', fr: 'Suite Image', ar: 'حزمة الصور' },
    description: {
      en: '99 local image tools in 5 apps',
      fr: '99 outils d’image locaux en 5 applis',
      ar: '٩٩ أداة صور محلية في ٥ تطبيقات',
    },
    apps: ['photo-studio', 'convert-lab', 'type-studio', 'frame-studio', 'image-lab'],
    iconMode: 'composite',
    defaultState: 'expanded',
    hubAppId: 'image-hub',
    keywords: [
      'image', 'photo', 'picture', 'convert', 'compress', 'resize', 'edit',
      'screenshot', 'mockup', 'color', 'palette', 'pdf', 'gif', 'favicon',
    ],
  },
  {
    id: 'pdf-suite',
    name: { en: 'PDF Suite', fr: 'Suite PDF', ar: 'حزمة PDF' },
    description: {
      en: '62 local PDF tools in 4 apps',
      fr: '62 outils PDF locaux en 4 applis',
      ar: '٦٢ أداة PDF محلية في ٤ تطبيقات',
    },
    apps: ['pdf-studio', 'page-tools', 'pdf-convert', 'pdf-lab'],
    iconMode: 'composite',
    defaultState: 'expanded',
    keywords: ['pdf', 'merge', 'split', 'compress', 'sign', 'redact', 'convert', 'pages', 'watermark', 'password'],
  },
];

export function getCollection(id: string): CollectionManifest | undefined {
  return collections.find((c) => c.id === id);
}

/** The collection an app belongs to, by manifest field. */
export function collectionForApp(appId: string, registry = appRegistry): CollectionManifest | undefined {
  const colId = registry[appId]?.collection;
  return colId ? getCollection(colId) : undefined;
}

/**
 * Resolve a collection's apps in display order. Unknown ids are skipped with
 * a dev warning (so a collection can ship before its apps do); hidden apps
 * are skipped entirely; the user's order wins over the manifest order.
 */
export function resolveCollectionApps(
  col: CollectionManifest,
  override: CollectionOverride | undefined,
  registry: Record<string, AppDefinition> = appRegistry,
): AppDefinition[] {
  const hidden = new Set(override?.hiddenApps ?? []);
  const picked: AppDefinition[] = [];
  for (const id of col.apps) {
    if (hidden.has(id)) continue;
    const app = registry[id];
    if (!app || app.hidden) {
      if (import.meta.env?.DEV) {
        console.warn(`[collections] "${col.id}": app "${id}" is not registered; skipped.`);
      }
      continue;
    }
    picked.push(app);
  }
  const order = override?.order;
  if (!order?.length) return picked;
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...picked].sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
}

/** All registered apps that belong to a collection (even app-declared ones). */
export function appsInCollection(colId: string, registry = appRegistry): AppDefinition[] {
  return Object.values(registry).filter((a) => a.collection === colId && !a.hidden);
}

/**
 * Composite group icon layout: the first min(4, n) apps fill the 2x2 grid;
 * a 5th+ app becomes a "+N" badge. 3 apps render 2+1 (the CSS centers the
 * lone cell). Pure so a unit test can pin the contract.
 */
export function compositeLayout(count: number, registry?: never): { cells: number; badge: number } {
  void registry;
  return { cells: Math.min(4, Math.max(0, count)), badge: Math.max(0, count - 4) };
}

export function collectionName(
  col: CollectionManifest,
  locale: Locale,
  override?: CollectionOverride,
): string {
  return override?.name || col.name[locale] || col.name.en;
}

export function collectionDescription(
  col: CollectionManifest,
  locale: Locale,
): string {
  return col.description?.[locale] || col.description?.en || '';
}

/** Flat text blob the launcher/search matches against for the group itself. */
export function collectionHay(col: CollectionManifest, locale: Locale, override?: CollectionOverride): string {
  return [
    col.id,
    collectionName(col, locale, override),
    col.name.en,
    ...(col.keywords ?? []),
    ...col.apps,
    ...Object.values(col.name),
  ]
    .join(' ')
    .toLowerCase();
}
