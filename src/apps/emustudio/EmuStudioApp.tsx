import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { useT } from '@/services/i18n';
import { useMachine } from '@/services/machine';
import { computeLite } from '@/services/device';
import { vfs } from '@/services/vfs';
import { Editor, fitView } from '@/studio/ui/Editor';
import { Panel } from '@/studio/ui/Panel';
import { Rulers } from '@/studio/ui/Rulers';
import { History } from '@/studio/model/patch';
import { migrate } from '@/studio/model/doc';
import { mapPage, updateLayer, zOrder, addGuide, alignLayers, distributeLayers } from '@/studio/model/doc';
import { docFromTemplate, TEMPLATES } from '@/studio/model/templates';
import type { Doc, Layer, TextLayer, Unit } from '@/studio/model/types';
import { uid } from '@/studio/model/types';
import { addLayer, createDoc, defaultImage, defaultShape, defaultText, duplicatePage, deletePage, insertPage, movePage, newPage, removeLayers } from '@/studio/model/doc';
import { saveDoc, loadDoc, listDocs, pushVersion } from '@/studio/model/store';
import { parseRanges } from '@/pdf/engine/ranges';
import { printMm } from '@/studio/model/units';
import { putAsset } from '@/studio/model/assets';
import { decodeFile } from '@/image/engine/decode';
import { imageCacheBytes } from '@/studio/render/imagecache';
import { textNaturalHeight } from '@/studio/render/textlayout';
import { applyTextEdit, flattenRuns, styleRange } from '@/studio/model/text';
import { Tour, TOUR_FLAG } from '@/studio/ui/Tour';
import { Icon } from '@/studio/ui/icons';
import { THEMES, applyTheme } from '@/studio/model/themes';
import { useWindows } from '@/services/windows';
import type { View } from '@/studio/render/renderer';
import '@/studio/studio.css';

/* ---------------------------------------------------------------------------
   emu Studio: multi-page freeform design editor. Tabs = documents (max 5).
   History lives per tab; every mutation goes through setDoc which diffs and
   records patches. Autosave debounces 800 ms into IndexedDB on idle.
 ------------------------------------------------------------------------- */

interface Tab {
  id: string;
  doc: Doc;
  history: History;
  saved: number; // 0 = dirty, else timestamp
}

const MAX_TABS = 5;

export default function EmuStudioApp({ windowId, props }: AppProps) {
  const t = useT();
  // global key and paste handlers only act while this studio window is focused
  const isFocused = () => useWindows.getState().activeId === windowId;
  const settings = useMachine((s) => s.settings);
  const phone = useMachine((s) => s.phone);
  const lite = computeLite(settings, phone);
  const hooks = useMemo(() => ({ lowResource: settings.reducedMotion || lite }), [settings.reducedMotion, lite]);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [view, setViewRaw] = useState<View>({ scale: 0.5, tx: 40, ty: 40 });
  /* manual zoom/pan marks the view as touched so resize-refit backs off */
  const viewTouched = useRef(false);
  const setView = (v: View) => {
    viewTouched.current = true;
    setViewRaw(v);
  };
  const [editing, setEditing] = useState<TextLayer | null>(null);
  const [snap, setSnap] = useState(true);
  const [tour, setTour] = useState(() => {
    try {
      return !localStorage.getItem(TOUR_FLAG);
    } catch {
      return false;
    }
  });
  const [showGuides] = useState(true);
  const [rulers, setRulers] = useState(!phone);
  const [panel, setPanel] = useState(!phone);
  const [unit, setUnit] = useState<Unit>('px');
  const [busy, setBusy] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfScope, setPdfScope] = useState<'all' | 'cur' | 'custom'>('all');
  const [pdfRange, setPdfRange] = useState('');
  const [pdfDpi, setPdfDpi] = useState<'96' | '150' | 'doc'>('150');
  const [pdfErr, setPdfErr] = useState('');
  const [cropFor, setCropFor] = useState<string | null>(null);
  const [pngOpen, setPngOpen] = useState(false);
  const [pngScale, setPngScale] = useState<'1' | '2' | '4'>('2');
  const [pageId, setPageId] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const openRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const tab = tabs.find((x) => x.id === active) ?? null;

  // React may re-run state updaters (StrictMode replays, lazy evaluation);
  // history commits and timestamps must NOT live inside them. tabsRef is the
  // single source of truth; every mutation happens in the handler, once.
  const tabsRef = useRef<Tab[]>([]);
  const commitTabs = useCallback((next: Tab[]) => {
    tabsRef.current = next;
    setTabs(next);
  }, []);

  const newTab = useCallback((doc: Doc, makeActive = true) => {
    const prev = tabsRef.current;
    if (prev.some((x) => x.id === doc.id)) {
      if (makeActive) setActive(doc.id);
      return;
    }
    const next = [...prev, { id: doc.id, doc, history: new History(lite ? 30 : 100), saved: Date.now() }];
    if (next.length > MAX_TABS) next.shift();
    commitTabs(next);
    if (makeActive) {
      setActive(doc.id);
      setPageId(doc.pages[0]!.id);
      setSelection([]);
    }
  }, [lite, commitTabs]);

  /* boot: restore last session's tabs (ids only) + external file opens */
  useEffect(() => {
    if (openRef.current) return;
    openRef.current = true;
    void (async () => {
      const recent = await listDocs();
      const first = recent[0];
      if (first) {
        const doc = await loadDoc(first.id);
        if (doc) newTab(doc);
      }
      if (!recent.length) newTab(createDoc(t('studio.untitled'), {}, 'blank'));
      const blob = props.received instanceof Blob ? (props.received as Blob) : null;
      const nodeId = typeof props.nodeId === 'string' ? props.nodeId : null;
      let text = '';
      if (blob) text = await blob.text();
      else if (nodeId) {
        const f = await vfs.readBlob(nodeId);
        if (f) text = await f.text();
      }
      if (text) {
        try {
          newTab(migrate(JSON.parse(text)), true);
        } catch {
          useMachine.getState().notify({ title: t('studio.badfile'), kind: 'error' });
        }
      }
    })();
  }, [props.received, props.nodeId, newTab, t]);

  useEffect(() => {
    if (cropFor && !selection.includes(cropFor)) setCropFor(null);
  }, [selection, cropFor]);
  useEffect(() => setCropFor(null), [pageId, active]);

  /* fit when the active doc changes */
  useEffect(() => {
    if (!tab || !wrapRef.current) return;
    const r = wrapRef.current.getBoundingClientRect();
    viewTouched.current = false;
    setViewRaw(fitView(tab.doc, { w: r.width, h: r.height }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refit only on page/doc size changes
  }, [active, tab?.doc.size.w, tab?.doc.size.h]);

  /* the page keeps filling the workspace while the window resizes, until the
     user zooms or pans by hand (then their view is respected) */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (viewTouched.current || !tab) return;
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) setViewRaw(fitView(tab.doc, { w: r.width, h: r.height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- observer re-arms per doc size
  }, [active, tab?.doc.size.w, tab?.doc.size.h]);

  /* autosave: debounced 800 ms after the last change */
  useEffect(() => {
    if (!tab) return;
    const doc = tab.doc;
    const id = window.setTimeout(() => {
      void saveDoc(doc)
        .then(() => {
          const saved = Date.now();
          commitTabs(tabsRef.current.map((x) => (x.id === doc.id ? { ...x, saved } : x)));
        })
        .catch(() => {
          /* storage full or unavailable: the doc stays in memory; the version interval retries */
        });
    }, 800);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the doc reference itself
  }, [tab?.doc, tab?.id, commitTabs]);

  /* periodic version snapshots while dirty */
  useEffect(() => {
    const id = window.setInterval(() => {
      const cur = tabsRef.current.find((x) => x.id === active);
      if (cur && cur.saved < cur.doc.meta.modified) void pushVersion(cur.doc);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [active]);

  const setDoc = useCallback(
    (fn: (d: Doc) => Doc, label?: string) => {
      const cur = tabsRef.current.find((x) => x.id === active);
      if (!cur) return;
      const before = cur.doc;
      const after = fn(structuredClone(before));
      if (label) cur.history.commit(label, before, after);
      commitTabs(tabsRef.current.map((x) => (x.id === active ? { ...x, doc: after } : x)));
    },
    [active, commitTabs],
  );

  const patchLive = useCallback((fn: (d: Doc) => Doc) => setDoc(fn), [setDoc]);

  const beginGesture = useCallback(
    (label: string) => {
      const cur = tabsRef.current.find((x) => x.id === active);
      if (cur) cur.history.begin(label, cur.doc);
    },
    [active],
  );

  const endGesture = useCallback(() => {
    const cur = tabsRef.current.find((x) => x.id === active);
    if (cur) cur.history.end(cur.doc);
  }, [active]);

  const undo = useCallback(() => {
    const cur = tabsRef.current.find((x) => x.id === active);
    if (!cur) return;
    const r = cur.history.undo(cur.doc);
    if (r) commitTabs(tabsRef.current.map((x) => (x.id === cur.id ? { ...x, doc: r.next as Doc } : x)));
  }, [active, commitTabs]);

  const redo = useCallback(() => {
    const cur = tabsRef.current.find((x) => x.id === active);
    if (!cur) return;
    const r = cur.history.redo(cur.doc);
    if (r) commitTabs(tabsRef.current.map((x) => (x.id === cur.id ? { ...x, doc: r.next as Doc } : x)));
  }, [active, commitTabs]);

  const page = tab?.doc.pages.find((p) => p.id === pageId) ?? tab?.doc.pages[0] ?? null;

  /* ------------------------------ commands -------------------------------- */

  const addText = () => {
    if (!tab || !page) return;
    const l = defaultText({ x: Math.round(tab.doc.size.w * 0.2), y: Math.round(tab.doc.size.h * 0.3), w: Math.round(tab.doc.size.w * 0.6), h: 90 });
    setDoc((d) => addLayer(d, page.id, l), 'add text');
    setSelection([l.id]);
  };

  const pasteText = (raw: string) => {
    if (!tab || !page) return;
    const text = raw.split(String.fromCharCode(13)).join('').slice(0, 4000);
    const w = Math.round(tab.doc.size.w * 0.7);
    const l = defaultText({
      x: Math.round((tab.doc.size.w - w) / 2),
      y: Math.round(tab.doc.size.h * 0.38),
      w,
      h: 10,
      runs: [{ text, font: 'inter', size: 22, weight: 400, italic: false, underline: false, strike: false, color: '#111111' }],
    });
    l.h = Math.round(textNaturalHeight(l) + 12);
    setDoc((d) => addLayer(d, page.id, l), 'paste text');
    setSelection([l.id]);
  };

  /* Ctrl/Cmd+V anywhere in the studio: images go to the asset pipeline,
     text becomes an auto-sized paragraph layer */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!isFocused()) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      const dt = e.clipboardData;
      if (!dt) return;
      const imgs = Array.from(dt.files).filter((f) => f.type.startsWith('image/'));
      if (imgs.length) {
        e.preventDefault();
        void addImage(imgs);
        return;
      }
      const text = dt.getData('text/plain');
      if (text && text.trim()) {
        e.preventDefault();
        pasteText(text);
      }
    };
    addEventListener('paste', onPaste);
    return () => removeEventListener('paste', onPaste);
  });

  const addShape = (path: 'rect' | 'ellipse' | 'triangle' | 'diamond' | 'star' | 'polygon' | 'heart' | 'line' | 'arrow') => {
    if (!tab || !page) return;
    const s = path === 'line' || path === 'arrow' ? 6 : 200;
    const l = defaultShape(path, { x: Math.round(tab.doc.size.w * 0.3), y: Math.round(tab.doc.size.h * 0.3), w: path === 'line' || path === 'arrow' ? 300 : 200, h: path === 'line' || path === 'arrow' ? s : 200 });
    setDoc((d) => addLayer(d, page.id, l), 'add shape');
    setSelection([l.id]);
  };

  const addImage = async (files: FileList | File[]) => {
    if (!tab || !page) return;
    const pageId = page.id;
    const fitted = Array.from(files).filter((f) => f.type.startsWith('image/'));
    let n = 0;
    for (const f of fitted) {
      let bitmap: ImageBitmap | null = null;
      try {
        const dec = await decodeFile(f, { maxSide: 4096 });
        bitmap = dec.bitmap;
        const ref = await putAsset(f, 'image', f.name, { w: dec.w, h: dec.h });
        const size = tab.doc.size;
        const maxW = size.w * 0.7;
        const k = Math.min(1, maxW / ref.w!);
        const w = Math.round(ref.w! * k);
        const h = Math.round(ref.h! * k);
        /* stagger so several pasted/dropped images do not stack on one spot */
        const off = (n++ % 6) * 24;
        const l = defaultImage(ref.hash, w, h, {
          x: Math.round((size.w - w) / 2) + off,
          y: Math.round((size.h - h) / 2) + off,
        });
        setDoc((d) => ({ ...addLayer(d, pageId, l), assets: { ...d.assets, [ref.hash]: ref } }), 'add image');
        setSelection([l.id]);
      } catch (e) {
        useMachine.getState().notify({ title: t('studio.imagefail'), body: f.name + ': ' + String(e instanceof Error ? e.message : e), kind: 'error' });
      } finally {
        bitmap?.close();
      }
    }
  };

  const del = () => {
    if (!tab || !page || !selection.length) return;
    setDoc((d) => removeLayers(d, page.id, new Set(selection)), 'delete');
    setSelection([]);
  };

  const duplicate = () => {
    if (!tab || !page || !selection.length) return;
    const ids: string[] = [];
    setDoc((d) => {
      let dd = d;
      for (const l of page.layers) {
        if (!selection.includes(l.id)) continue;
        const copy = structuredClone(l) as Layer;
        copy.id = uid(l.type[0]);
        copy.x += 24;
        copy.y += 24;
        if (copy.type === 'group') {
          const re = (c: Layer): void => {
            c.id = uid(c.type[0]);
            if (c.type === 'group') c.children.forEach(re);
          };
          copy.children.forEach(re);
        }
        ids.push(copy.id);
        dd = addLayer(dd, page.id, copy);
      }
      return dd;
    }, 'duplicate');
    setSelection(ids);
  };

  const nudge = (dx: number, dy: number) => {
    if (!tab || !page || !selection.length) return;
    setDoc((d) => ({
      ...d,
      pages: d.pages.map((pg) => (pg.id === page.id ? { ...pg, layers: pg.layers.map((l) => (selection.includes(l.id) ? ({ ...l, x: l.x + dx, y: l.y + dy } as Layer) : l)) } : pg)),
    }), 'move');
  };

  /* --------------------------- panel plumbing ------------------------------ */

  const liveLayer = (id: string, patch: Partial<Layer>) => {
    if (!page) return;
    patchLive((d) => updateLayer(d, page.id, id, patch));
  };
  const commitLayer = (id: string, patch: Partial<Layer>, label: string) => {
    if (!page) return;
    setDoc((d) => updateLayer(d, page.id, id, patch), label);
  };
  const commitFill = (id: string, fill: import('@/studio/model/types').Fill, label: string) => commitLayer(id, { fill } as Partial<Layer>, label);
  const commitFx = (id: string, fx: import('@/studio/model/types').Effect[], label: string) => commitLayer(id, { fx } as Partial<Layer>, label);
  const commitRun = (id: string, patch: Partial<import('@/studio/model/types').TextRun>, label: string) => {
    if (!page) return;
    // phase 11: while the overlay has a live selection, style ONLY that range
    const sel = getEditSelection();
    if (sel && sel.id === id) {
      commitStyled(id, sel.start, sel.end, patch, label);
      return;
    }
    setDoc(
      (d) =>
        mapPage(d, page.id, (p) => ({
          ...p,
          layers: p.layers.map((l) => (l.id === id && l.type === 'text' ? ({ ...l, runs: l.runs.map((r) => ({ ...r, ...patch })) } as Layer) : l)),
        })),
      label,
    );
  };
  const commitPage = (fn: (p: import('@/studio/model/types').Page) => import('@/studio/model/types').Page, label: string) => {
    if (!page) return;
    setDoc((d) => mapPage(d, page.id, fn), label);
  };
  const onAddGuide = (axis: 'h' | 'v', docPx: number) => {
    if (!page) return;
    setDoc((d) => addGuide(d, page.id, axis, docPx), 'add guide');
  };
  const zOp = (dir: 'front' | 'back' | 'forward' | 'backward') => {
    if (!page || selection.length !== 1) return;
    setDoc((d) => zOrder(d, page.id, selection[0]!, dir), 'z-order');
  };
  const alignOp = (kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') => {
    if (!page || !selection.length) return;
    setDoc((d) => alignLayers(d, page.id, selection, kind, { w: d.size.w, h: d.size.h }), 'align');
  };
  const distOp = (axis: 'h' | 'v') => {
    if (!page || selection.length < 3) return;
    setDoc((d) => distributeLayers(d, page.id, selection, axis), 'distribute');
  };

  const doSaveToFiles = async () => {
    if (!tab) return;
    try {
      const { serializeDoc } = await import('@/studio/model/doc');
      const safe = tab.doc.name.replace(/[^\w -]+/g, '').trim() || 'design';
      let designs = vfs.children('root').find((n) => n.kind === 'folder' && n.name === 'Designs');
      if (!designs) designs = await vfs.createFolder('root', 'Designs');
      const existing = vfs.children(designs.id).find((n) => n.kind === 'file' && n.name.toLowerCase() === `${safe.toLowerCase()}.emustudio`);
      if (existing) {
        await vfs.writeText(existing.id, serializeDoc(tab.doc));
      } else {
        await vfs.createTextFile(designs.id, `${safe}.emustudio`, serializeDoc(tab.doc), 'application/json');
      }
      useMachine.getState().notify({ title: t('studio.savedtofiles'), body: `Designs/${safe}.emustudio`, kind: 'success' });
    } catch (e) {
      useMachine.getState().notify({ title: t('studio.exportfail'), body: String(e instanceof Error ? e.message : e), kind: 'error' });
    }
  };

  const doExportAllPng = async () => {
    if (!tab) return;
    setPngOpen(false);
    setBusy(true);
    try {
      const { paintPage, primeImages } = await import('@/studio/render/renderer');
      const { zipStream } = await import('@/image/engine/zip');
      const scale = Number(pngScale);
      const entries = [];
      for (let i = 0; i < tab.doc.pages.length; i++) {
        const pg = tab.doc.pages[i]!;
        await primeImages(pg, Math.max(tab.doc.size.w, tab.doc.size.h) * scale, hooks.lowResource);
        const c = document.createElement('canvas');
        c.width = tab.doc.size.w * scale;
        c.height = tab.doc.size.h * scale;
        paintPage(c.getContext('2d')!, tab.doc, pg, { scale, tx: 0, ty: 0 }, { lowResource: hooks.lowResource }, true, { w: c.width, h: c.height });
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
        if (blob) entries.push({ name: `${String(i + 1).padStart(2, '0')}.png`, data: blob });
      }
      if (!entries.length) return;
      const zip = await zipStream(entries, entries.length === 1 ? undefined : () => {});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zip);
      a.download = `${tab.doc.name.replace(/[^\w-]+/g, '_')}-pages.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) {
      useMachine.getState().notify({ title: t('studio.exportfail'), body: String(e instanceof Error ? e.message : e), kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const doExportSvg = async () => {
    if (!tab || !page) return;
    setBusy(true);
    try {
      const { docToSvg } = await import('@/studio/export/svg');
      const blob = await docToSvg(tab.doc, page.id);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${tab.doc.name.replace(/[^\w-]+/g, '_')}-p${tab.doc.pages.findIndex((x) => x.id === page.id) + 1}.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) {
      useMachine.getState().notify({ title: t('studio.exportfail'), body: String(e instanceof Error ? e.message : e), kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const doExportPdf = async () => {
    if (!tab) return;
    let pages: number[] | undefined;
    if (pdfScope === 'cur') pages = [tab.doc.pages.findIndex((x) => x.id === page?.id) + 1];
    else if (pdfScope === 'custom') {
      const r = parseRanges(pdfRange, tab.doc.pages.length);
      if (!r.ok) {
        setPdfErr(r.error ?? '?');
        return;
      }
      pages = [...new Set(r.ranges.flatMap((x) => Array.from({ length: x.to - x.from + 1 }, (_, i) => x.from + i)))];
    }
    setPdfOpen(false);
    setBusy(true);
    try {
      const { exportPdf: topdf } = await import('@/studio/export/pdf');
      const blob = await topdf(tab.doc, { lowResource: hooks.lowResource, pages, dpi: pdfDpi === 'doc' ? tab.doc.size.dpi : Number(pdfDpi) });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${tab.doc.name.replace(/[^\w-]+/g, '_')}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) {
      useMachine.getState().notify({ title: t('studio.exportfail'), body: String(e instanceof Error ? e.message : e), kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* ------------------------------ shortcuts ------------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isFocused()) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || (e.target as HTMLElement).isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection.length) {
          e.preventDefault();
          del();
        }
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicate();
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelection(page ? page.layers.filter((l) => !l.locked).map((l) => l.id) : []);
      } else if (e.key === 'Escape') {
        setSelection([]);
        setEditing(null);
        setCropFor(null);
      } else if (e.key.startsWith('Arrow') && selection.length) {
        e.preventDefault();
        const k = e.shiftKey ? 10 : 1;
        nudge(e.key === 'ArrowLeft' ? -k : e.key === 'ArrowRight' ? k : 0, e.key === 'ArrowUp' ? -k : e.key === 'ArrowDown' ? k : 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ------------------------------- text edit ------------------------------ */

  /* Overlay edits the FLATTENED run text. Each change is diffed against the
     previous string (common prefix/suffix) so typed characters replace
     exactly the touched range and untouched runs keep their styles. The whole
     editing session is ONE undo step (begin on focus, end on blur). */
  const taRef = useRef<HTMLTextAreaElement>(null);
  const prevText = useRef('');

  const editRuns = (runs: import('@/studio/model/types').TextLayer['runs']): void => {
    if (!page || !editing) return;
    patchLive((d) =>
      mapPage(d, page.id, (pg) => ({ ...pg, layers: pg.layers.map((l) => (l.id === editing.id && l.type === 'text' ? ({ ...l, runs } as Layer) : l)) })),
    );
  };

  const onOverlayChange = (raw: string): void => {
    if (!editing) return;
    const prev = prevText.current;
    let a = 0;
    while (a < prev.length && a < raw.length && prev[a] === raw[a]) a++;
    let b = 0;
    while (b < prev.length - a && b < raw.length - a && prev[prev.length - 1 - b] === raw[raw.length - 1 - b]) b++;
    const runs = applyTextEdit(editing.runs, a, prev.length - b, raw.slice(a, raw.length - b));
    prevText.current = raw;
    setEditing({ ...editing, runs });
    editRuns(runs);
  };

  const beginTextEdit = (l: TextLayer): void => {
    beginGesture('edit text');
    prevText.current = flattenRuns(l.runs);
    setEditing(l);
  };

  const endTextEdit = (): void => {
    const id = editing?.id;
    setEditing(null);
    endGesture();
    if (id && page) {
      const cur = tabsRef.current.find((x) => x.id === active);
      const l = cur?.doc.pages.find((pg) => pg.id === page.id)?.layers.find((x) => x.id === id);
      if (l && l.type === 'text' && !l.autoFit) {
        const need = textNaturalHeight(l) + 8;
        if (need > l.h) setDoc((d) => mapPage(d, page!.id, (pg) => ({ ...pg, layers: pg.layers.map((x) => (x.id === id ? ({ ...x, h: Math.round(need) } as Layer) : x)) })));
      }
    }
  };

  /* selection-scoped styling for the panel's B/I/U/color while editing */
  const getEditSelection = (): { id: string; start: number; end: number } | null => {
    if (!editing) return null;
    const ta = taRef.current;
    if (!ta || ta.selectionStart == null || ta.selectionStart >= ta.selectionEnd) return null;
    return { id: editing.id, start: ta.selectionStart, end: ta.selectionEnd };
  };
  const commitStyled = (id: string, start: number, end: number, patch: Partial<import('@/studio/model/types').TextRun>, label: string): void => {
    if (!page) return;
    setDoc(
      (d) =>
        mapPage(d, page.id, (pg) => ({
          ...pg,
          layers: pg.layers.map((l) => (l.id === id && l.type === 'text' ? ({ ...l, runs: styleRange(l.runs, start, end, patch) } as Layer) : l)),
        })),
      label,
    );
  };

  const editBox = useMemo(() => {
    if (!editing) return null;
    return { left: view.tx + editing.x * view.scale, top: view.ty + editing.y * view.scale, width: editing.w * view.scale, height: editing.h * view.scale, font: (editing.runs[0]?.size ?? 16) * view.scale, color: editing.runs[0]?.color ?? '#000', align: editing.align, dir: editing.dir === 'auto' ? undefined : editing.dir, lh: editing.lh };
  }, [editing, view]);

  /* -------------------------------- render -------------------------------- */

  if (!tab || !page) return <div className="studio-loading">{t('studio.opening')}</div>;

  const cur = tab;
  return (
    <div className="studio" data-testid="emu-studio">
      <header className="studio__bar">
        <div className="studio__tabs" role="tablist">
          {tabs.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={x.id === active} className={`studio__tab ${x.id === active ? 'is-on' : ''}`} onClick={() => { setActive(x.id); setPageId(x.doc.pages[0]!.id); setSelection([]); }}>
              <span className="studio__tab-name">{x.doc.name}</span>
              {x.saved < x.doc.meta.modified && <span className="studio__dot" aria-hidden />}
            </button>
          ))}
          <button type="button" className="studio__tab studio__tab--new" aria-label={t('studio.newdoc')} onClick={() => newTab(createDoc(t('studio.untitled'), {}, 'blank'))}>+</button>
        </div>
        <div className="studio__tools">
          <button type="button" className="studio__btn" onClick={addText} title={t('studio.addtext')}>T</button>
          <button type="button" className="studio__btn" onClick={() => addShape('rect')} title={t('studio.addshape')}><Icon n="rect" /></button>
          <button type="button" className="studio__btn" onClick={() => addShape('ellipse')} title={t('studio.addellipse')}><Icon n="circle" /></button>
          <button type="button" className="studio__btn" onClick={() => fileRef.current?.click()} title={t('studio.addimage')}><Icon n="image" /></button>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && void addImage(e.target.files)} />
          <select className="studio__sel" value="" aria-label={t('studio.shapes')} onChange={(e) => { const v = e.target.value as '' | 'triangle'; if (v) { addShape(v); e.target.selectedIndex = 0; } }}>
            <option value="">{t('studio.shapes')}</option>
            {(['triangle', 'diamond', 'star', 'polygon', 'heart', 'line', 'arrow'] as const).map((sp) => <option key={sp} value={sp}>{sp}</option>)}
          </select>
          <span className="studio__sep" />
          <select className="studio__sel" value="" aria-label={t('studio.templates')} onChange={(e) => { const v = e.target.value; if (v) { newTab(docFromTemplate(v, t(`studio.tpl.${v}`))); e.target.selectedIndex = 0; } }}>
            <option value="">{t('studio.templates')}</option>
            {TEMPLATES.map((tp) => <option key={tp.id} value={tp.id}>{tp.name}</option>)}
          </select>
          <span className="studio__sep" />
          <select className="studio__sel" value="" aria-label={t('studio.theme')} data-testid="studio-themesel" onChange={(e) => { const v = e.target.value; if (v && page) setDoc((d) => applyTheme(d, page.id, v), 'theme'); e.target.selectedIndex = 0; }}>
            <option value="">{t('studio.theme')}</option>
            {THEMES.map((th) => <option key={th.id} value={th.id}>{th.name}</option>)}
          </select>
          <span className="studio__sep" />
          <button type="button" className={`studio__btn ${snap ? 'is-on' : ''}`} onClick={() => setSnap((s) => !s)} aria-label={t('studio.snap')} aria-pressed={snap}><Icon n="magnet" /></button>
          <button type="button" className={`studio__btn ${rulers ? 'is-on' : ''}`} onClick={() => setRulers((s) => !s)} aria-label={t('studio.rulers')} aria-pressed={rulers}><Icon n="ruler" /></button>
          <button type="button" className={`studio__btn ${panel ? 'is-on' : ''}`} onClick={() => setPanel((s) => !s)} aria-label={t('studio.panel')} aria-pressed={panel}><Icon n="panel" /></button>
          <span className="studio__sep" />
          <button type="button" className="studio__btn" onClick={undo} disabled={!cur.history.canUndo} aria-label={t('studio.undo')}><Icon n="undo" /></button>
          <button type="button" className="studio__btn" onClick={redo} disabled={!cur.history.canRedo} aria-label={t('studio.redo')}><Icon n="redo" /></button>
          <span className="studio__sep" />
          <button type="button" className="studio__btn" onClick={() => { const r = wrapRef.current?.getBoundingClientRect(); if (r) { viewTouched.current = false; setViewRaw(fitView(tab.doc, { w: r.width, h: r.height })); } }} aria-label={t('studio.fit')}><Icon n="fit" /></button>
          <span className="studio__zoom">{Math.round(view.scale * 100)}%</span>
          <span className="studio__sep" />
          <button type="button" className="studio__btn studio__btn--accent" onClick={() => setPngOpen(true)} aria-label={t('studio.export')}>PNG</button>
          <button type="button" className="studio__btn studio__btn--accent" onClick={() => { setPdfErr(''); setPdfOpen(true); }} disabled={busy} aria-label={t('studio.exportpdf')}>{busy ? '…' : 'PDF'}</button>
          <button type="button" className="studio__btn" onClick={() => void doExportSvg()} disabled={busy} aria-label={t('studio.exportsvg')}>SVG</button>
          <button type="button" className="studio__btn" onClick={() => void doSaveToFiles()} aria-label={t('studio.saveto')} title={t('studio.saveto')}><Icon n="save" /></button>
          <button type="button" className="studio__btn" disabled aria-label={t('studio.collab')} title={t('studio.collab.soon')}><Icon n="collab" /></button>
        </div>
      </header>

      <div className="studio__mid">
      <div className="studio__body" ref={wrapRef}>
        <Editor
          doc={tab.doc}
          pageId={page.id}
          hooks={hooks}
          selection={selection}
          onSelect={setSelection}
          patchLive={patchLive}
          beginGesture={beginGesture}
          endGesture={endGesture}
          onTextEdit={(l) => beginTextEdit(l as TextLayer)}
          view={view}
          setView={setView}
          showGuides={showGuides}
          snap={snap}
          cropId={cropFor}
          onCropChange={(id, crop) => {
            if (!page) return;
            patchLive((d) => updateLayer(d, page.id, id, { crop } as Partial<Layer>));
          }}
          onCropDone={() => setCropFor(null)}
        />
        {editBox && editing && (
          <textarea
            ref={taRef}
            className="studio__tedit"
            autoFocus
            style={{ left: editBox.left, top: editBox.top, width: editBox.width, height: editBox.height, fontSize: editBox.font, color: editBox.color, textAlign: editBox.align as never, lineHeight: editBox.lh, direction: editBox.dir as never }}
            value={flattenRuns(editing.runs)}
            onChange={(e) => onOverlayChange(e.target.value)}
            onBlur={endTextEdit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                endTextEdit();
              }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) endTextEdit();
            }}
            data-testid="studio-tedit"
          />
        )}
        {rulers && <Rulers view={view} doc={tab.doc} selection={page.layers.filter((l) => selection.includes(l.id))} unit={unit} guides={page.guides ?? []} onAddGuide={onAddGuide} />}
        {!page.layers.length && (
          <div className="studio__empty" data-testid="studio-empty">
            <p>{t('studio.empty')}</p>
            <div className="studio__empty-actions">
              <button type="button" className="studio__btn" onClick={addText}>{t('studio.p.type')}</button>
              <button type="button" className="studio__btn" onClick={() => fileRef.current?.click()}>{t('studio.p.image')}</button>
              <button type="button" className="studio__btn" onClick={() => setTplOpen(true)}>{t('studio.templates')}</button>
            </div>
          </div>
        )}
      </div>
      {panel && (
        <Panel
          t={t}
          doc={tab.doc}
          page={page}
          selected={page.layers.filter((l) => selection.includes(l.id))}
          unit={unit}
          setUnit={setUnit}
          patchLive={liveLayer}
          begin={beginGesture}
          end={endGesture}
          commitLayer={commitLayer}
          commitFill={commitFill}
          commitRun={commitRun}
          commitFx={commitFx}
          commitPage={commitPage}
          commitDoc={(fn, label) => setDoc(fn, label)}
          zOp={zOp}
          cropOn={cropFor === page.layers.find((l) => l.id === cropFor)?.id}
          onCropToggle={(id) => setCropFor((c) => (c === id ? null : id))}
          alignOp={alignOp}
          distOp={distOp}
          onRemove={del}
        />
      )}
      </div>

      {pngOpen && tab && page && (
        <div className="studio__modal" role="dialog" aria-label={t('studio.export')} data-testid="studio-pngmodal">
          <div className="studio__modal-card">
            <header>
              <strong>{t('studio.png.title')}</strong>
              <button type="button" className="studio__btn" onClick={() => setPngOpen(false)}>×</button>
            </header>
            <div className="p-row">
              {(['1', '2', '4'] as const).map((k) => (
                <button key={k} type="button" className={`p-btn ${pngScale === k ? 'is-on' : ''}`} onClick={() => setPngScale(k)}>{k}×</button>
              ))}
              <span className="p-hint">{Math.round(tab.doc.size.w * Number(pngScale))} × {Math.round(tab.doc.size.h * Number(pngScale))} px</span>
            </div>
            <div className="p-row">
              <button type="button" className="studio__btn studio__btn--accent" onClick={() => { setPngOpen(false); void exportPng(tab, page.id, hooks.lowResource, Number(pngScale)); }}>{t('studio.png.cur')}</button>
              {tab.doc.pages.length > 1 && (
                <button type="button" className="studio__btn" onClick={() => void doExportAllPng()} disabled={busy}>{t('studio.png.all')}</button>
              )}
            </div>
          </div>
        </div>
      )}

      {pdfOpen && tab && page && (
        <div className="studio__modal" role="dialog" aria-label={t('studio.exportpdf')} data-testid="studio-pdfmodal">
          <div className="studio__modal-card">
            <header>
              <strong>{t('studio.pdf.title')}</strong>
              <button type="button" className="studio__btn" onClick={() => setPdfOpen(false)}>×</button>
            </header>
            <label className="p-check"><input type="radio" name="pdfscope" checked={pdfScope === 'all'} onChange={() => setPdfScope('all')} /> {t('studio.pdf.all')} ({tab.doc.pages.length})</label>
            <label className="p-check"><input type="radio" name="pdfscope" checked={pdfScope === 'cur'} onChange={() => setPdfScope('cur')} /> {t('studio.pdf.cur')}</label>
            <label className="p-check"><input type="radio" name="pdfscope" checked={pdfScope === 'custom'} onChange={() => setPdfScope('custom')} /> {t('studio.pdf.custom')}</label>
            {pdfScope === 'custom' && (
              <input className="p-hex" value={pdfRange} placeholder="1-3, 5" aria-label={t('studio.pdf.rangelabel')} onChange={(e) => { setPdfRange(e.target.value); setPdfErr(''); }} />
            )}
            <div className="p-row">
              <select value={pdfDpi} onChange={(e) => setPdfDpi(e.target.value as typeof pdfDpi)} aria-label={t('studio.pdf.dpi')}>
                <option value="96">96 {t('studio.pdf.dpi')}</option>
                <option value="150">150 {t('studio.pdf.dpi')}</option>
                <option value="doc">{tab.doc.size.dpi} ({t('studio.pdf.print')})</option>
              </select>
              <span className="p-hint">{Math.round(printMm(tab.doc.size).w)} × {Math.round(printMm(tab.doc.size).h)} mm</span>
            </div>
            {pdfErr && <p className="p-hint" style={{ color: 'var(--destructive)' }}>{pdfErr}</p>}
            <div className="p-row">
              <button type="button" className="studio__btn studio__btn--accent" onClick={() => void doExportPdf()}>{t('studio.pdf.go')}</button>
            </div>
          </div>
        </div>
      )}

      {tplOpen && (
        <div className="studio__modal" role="dialog" aria-label={t('studio.templates')} data-testid="studio-tplmodal">
          <div className="studio__modal-card">
            <header>
              <strong>{t('studio.templates')}</strong>
              <button type="button" className="studio__btn" onClick={() => setTplOpen(false)}>×</button>
            </header>
            <div className="studio__tplgrid">
              {TEMPLATES.map((tp) => (
                <button key={tp.id} type="button" className="studio__tpl" onClick={() => { newTab(docFromTemplate(tp.id, t(`studio.tpl.${tp.id}`))); setTplOpen(false); }}>
                  <span className="studio__tpl-ratio" style={{ aspectRatio: `${tp.w} / ${tp.h}` }} />
                  <span>{tp.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <footer className="studio__foot">
        <div className="studio__pages">
          {tab.doc.pages.map((pg, i) => (
            <span key={pg.id} className={`studio__page ${pg.id === page.id ? 'is-on' : ''}`}>
              <button type="button" onClick={() => { setPageId(pg.id); setSelection([]); }} aria-label={`${t('studio.page')} ${i + 1}`}>{i + 1}</button>
              <button type="button" className="studio__page-x" aria-label={t('studio.delpage')} onClick={() => delPage(pg.id)}>×</button>
            </span>
          ))}
          <button type="button" className="studio__page-add" onClick={addPage} aria-label={t('studio.addpage')}>+</button>
          <button type="button" onClick={dupPage}>{t('studio.duppage')}</button>
          <button type="button" onClick={() => shiftPage(-1)} aria-label={t('studio.pageleft')}><Icon n="chevL" /></button>
          <button type="button" onClick={() => shiftPage(1)} aria-label={t('studio.pageright')}><Icon n="chevR" /></button>
        </div>
        <span className="studio__save" data-testid="studio-save">{cur.saved >= tab.doc.meta.modified ? t('studio.saved') : t('studio.saving')}</span>
        <span className="studio__mem">{(imageCacheBytes() / 1048576).toFixed(0)} MB</span>
        <span className="studio__local">{t('img.status.local')}</span>
      </footer>
      {tour && <Tour onDone={() => setTour(false)} />}
    </div>
  );

  /* page strip handlers (kept out of JSX for readability) */
  function delPage(id: string): void {
    const nd = deletePage(tab!.doc, id);
    commitTabs(tabsRef.current.map((x) => (x.id === active ? { ...x, doc: nd } : x)));
    setPageId(nd.pages[0]!.id);
  }
  function addPage(): void {
    const at = tab!.doc.pages.findIndex((x) => x.id === page!.id) + 1;
    const np = newPage();
    const nd = insertPage(tab!.doc, at, np);
    commitTabs(tabsRef.current.map((x) => (x.id === active ? { ...x, doc: nd } : x)));
    setPageId(np.id);
  }
  function dupPage(): void {
    const r = duplicatePage(tab!.doc, page!.id);
    commitTabs(tabsRef.current.map((x) => (x.id === active ? { ...x, doc: r.doc } : x)));
    setPageId(r.newId);
  }
  function shiftPage(dir: number): void {
    const i = tab!.doc.pages.findIndex((x) => x.id === page!.id);
    const j = i + dir;
    if (j < 0 || j >= tab!.doc.pages.length) return;
    commitTabs(tabsRef.current.map((x) => (x.id === active ? { ...x, doc: movePage(x.doc, i, j) } : x)));
  }
}

/* Minimal Phase 1 export: current page as PNG at 2x. The full export suite
   (PDF/PPTX/SVG/scales/page ranges) lands in phase 5. */
async function exportPng(tab: Tab, pageId: string, low: boolean, scale = 2): Promise<void> {
  const { paintPage } = await import('@/studio/render/renderer');
  const page = tab.doc.pages.find((p) => p.id === pageId)!;
  const c = document.createElement('canvas');
  c.width = tab.doc.size.w * scale;
  c.height = tab.doc.size.h * scale;
  const ctx = c.getContext('2d')!;
  paintPage(ctx, tab.doc, page, { scale, tx: 0, ty: 0 }, { lowResource: low }, true, { w: c.width, h: c.height });
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${tab.doc.name.replace(/[^\w-]+/g, '_')}-p${tab.doc.pages.findIndex((x) => x.id === pageId) + 1}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  useMachine.getState().notify({ title: 'PNG', body: 'PDF / PPTX / SVG export arrives with the Studio export phase.', kind: 'info' });
}
