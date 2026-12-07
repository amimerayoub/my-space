import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  collections,
  getCollection,
  collectionForApp,
  resolveCollectionApps,
  compositeLayout,
  collectionName,
  collectionHay,
} from '@/apps/collections';
import { appRegistry } from '@/apps';
import { useMachine } from '@/services/machine';

/* The collection system is data + pure resolvers; the UI only reads them. */

describe('collection registry', () => {
  it('ships the Image Suite with the five apps in order', () => {
    const col = getCollection('image-suite');
    expect(col?.apps).toEqual(['photo-studio', 'convert-lab', 'type-studio', 'frame-studio', 'image-lab']);
  });

  it('resolves apps in declared order against the real registry', () => {
    const col = getCollection('image-suite')!;
    expect(resolveCollectionApps(col, undefined).map((a) => a.id)).toEqual(col.apps);
  });

  it('every member declares its collection, singleton and lazy load', () => {
    const col = getCollection('image-suite')!;
    for (const id of col.apps) {
      const app = appRegistry[id];
      expect(app.collection, id).toBe('image-suite');
      expect(app.singleton, id).toBe(true);
      expect(typeof app.load, id).toBe('function');
      expect(app.description?.length, id).toBeGreaterThan(10);
      expect(collectionForApp(id)?.id, id).toBe('image-suite');
    }
  });

  it('skips missing apps with a dev warning instead of crashing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const col = { ...getCollection('image-suite')!, apps: ['photo-studio', 'no-such-app', 'image-lab'] };
    const out = resolveCollectionApps(col, undefined);
    expect(out.map((a) => a.id)).toEqual(['photo-studio', 'image-lab']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no-such-app'));
    warn.mockRestore();
  });

  it('honours user order and hidden apps', () => {
    const col = getCollection('image-suite')!;
    const out = resolveCollectionApps(col, { order: ['image-lab', 'photo-studio'], hiddenApps: ['frame-studio'] });
    expect(out.map((a) => a.id)).toEqual(['image-lab', 'photo-studio', 'convert-lab', 'type-studio']);
  });
});

describe('composite group icon layout', () => {
  it('handles 2, 3, 4 and 5+ apps', () => {
    expect(compositeLayout(2)).toEqual({ cells: 2, badge: 0 });
    expect(compositeLayout(3)).toEqual({ cells: 3, badge: 0 });
    expect(compositeLayout(4)).toEqual({ cells: 4, badge: 0 });
    expect(compositeLayout(5)).toEqual({ cells: 4, badge: 1 });
    expect(compositeLayout(12)).toEqual({ cells: 4, badge: 8 });
    expect(compositeLayout(0)).toEqual({ cells: 0, badge: 0 });
  });
});

describe('i18n of collection names', () => {
  it('gives each collection en/fr/ar names', () => {
    for (const col of collections) {
      expect(col.name.en).toBeTruthy();
      expect(col.name.fr).toBeTruthy();
      expect(col.name.ar).toBeTruthy();
    }
  });
  it('user rename wins over the manifest', () => {
    const col = getCollection('image-suite')!;
    expect(collectionName(col, 'fr', { name: 'My Pics' })).toBe('My Pics');
    expect(collectionName(col, 'fr', undefined)).toBe('Suite Image');
  });
  it('searches keywords and ids', () => {
    const col = getCollection('image-suite')!;
    for (const term of ['compress', 'favicon', 'mockup', 'palette', 'image-suite', 'حزمة']) {
      expect(collectionHay(col, 'ar').includes(term.toLowerCase()) || collectionHay(col, 'en').includes(term), term).toBe(true);
    }
  });
});

describe('user overrides persist and reset', () => {
  afterEach(() => useMachine.setState({ menuOverrides: {}, seenApps: [] }));

  it('patch → serialize → reset round-trips through the machine slice', () => {
    const st = useMachine.getState();
    st.patchCollectionOverride('image-suite', { collapsed: true });
    st.patchCollectionOverride('image-suite', { name: 'Pics', hiddenApps: ['image-lab'] });
    let serialized = useMachine.getState().serialize() as { menuOverrides: Record<string, object> };
    expect(serialized.menuOverrides['image-suite']).toEqual({ collapsed: true, name: 'Pics', hiddenApps: ['image-lab'] });
    useMachine.getState().resetCollectionOverride('image-suite');
    serialized = useMachine.getState().serialize() as never;
    expect(serialized.menuOverrides['image-suite']).toBeUndefined();
  });

  it('resetMenuLayout clears every collection override', () => {
    useMachine.getState().patchCollectionOverride('image-suite', { ungrouped: true });
    useMachine.getState().patchCollectionOverride('other', { collapsed: true });
    useMachine.getState().resetMenuLayout();
    expect(useMachine.getState().menuOverrides).toEqual({});
  });

  it('markAppSeen dedupes and lands in the serialized machine', () => {
    useMachine.getState().markAppSeen('photo-studio');
    useMachine.getState().markAppSeen('photo-studio');
    expect(useMachine.getState().seenApps).toEqual(['photo-studio']);
    expect((useMachine.getState().serialize() as { seenApps: string[] }).seenApps).toEqual(['photo-studio']);
  });
});
