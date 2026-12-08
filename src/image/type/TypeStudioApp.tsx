import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { kv } from '@/services/kv';
import { DropZone, ColorField, NumSlider, Seg, TextField, Toggle, Btn } from '../ui/kit';
import { useToolCtx } from '../convert/toolctx';
import { Icon } from '@/components/Icon';
import { formatBytes } from '../engine/limits';
import { drawDoc } from './draw';
import { CANVAS_PRESETS, TEMPLATES } from './templates';
import { addFontFile, initFonts, listFonts, removeFont } from './fontstore';
import { defaultLayer, emptyDoc, parseDoc, type TypeDoc, type TextLayer } from './typestate';
import '../convert/convert.css';
import './type.css';

/* --------------------------------------------------------------------------
   Type Studio — design text over images: real FontFace loading (drop your
   own .ttf/.otf/.woff2), 12 templates, freeform text layers (drag on canvas,
   full属性 panel), background color/gradient/photo, scale export, saved docs.
   Everything renders on one canvas; export = same painters at full scale.
  -------------------------------------------------------------------------- */

type SavedDoc = { name: string; at: number; doc: TypeDoc; bg: string | null };

/* Line icons instead of glyphs: this should read like a desktop app. */
const ALIGN_OPTS = [
  { value: 'left', icon: 'align-left' },
  { value: 'center', icon: 'align-center' },
  { value: 'right', icon: 'align-right' },
] as const;

const FXES = ['none', 'glow', 'neon', 'outline', 'drop', 'retro', 'emboss'];

type MenuDef = { label: string; items: { label: string; hint?: string; disabled?: boolean; sep?: boolean; run: () => void }[] };

export default function TypeStudioApp() {
  const t = useT();
  const ctx = useToolCtx('type-studio');
  const [doc, setDoc] = useState<TypeDoc>(() => emptyDoc());
  const [sel, setSel] = useState<string | null>(null);
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  const [fonts, setFonts] = useState<string[]>([]);
  const [panel, setPanel] = useState<'props' | 'templates' | 'docs' | 'fonts'>('props');
  const [fmt, setFmt] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [quality, setQuality] = useState(90);
  const [scale, setScale] = useState(2);
  const [docName, setDocName] = useState('Untitled');
  const [savedList, setSavedList] = useState<SavedDoc[]>([]);
  const [tick, setTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [est, setEst] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const bgFile = useRef<HTMLInputElement>(null);
  const undo = useRef<TypeDoc[]>([]);
  const redo = useRef<{ doc: TypeDoc; bg: string | null; urlSel?: string | null }[]>([]);
  const lastPush = useRef<{ at: number; sig: string }>({ at: 0, sig: '' });
  const rects = useRef(new Map<string, { x: number; y: number; w: number; h: number; rot: number }>());
  const dragging = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const cvWrap = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);

  /* boot: restore session */
  useEffect(() => {
    void (async () => {
      await initFonts();
      setFonts(listFonts().map((f) => f.name));
      const sess = parseDoc(await kv.get('img.type.doc', null));
      const bg = (await kv.get<string | null>('img.type.bg', null)) ?? null;
      if (sess) applySet(sess, false);
      if (bg) void loadBg(bg, false);
      const saved = await kv.get<SavedDoc[]>('img.type.docs', []);
      setSavedList(saved);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* persist session (throttled) */
  const pushTimer = useRef<number | null>(null);
  useEffect(() => {
    if (pushTimer.current) window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => void kv.set('img.type.doc', doc), 500);
    return () => {
      if (pushTimer.current) window.clearTimeout(pushTimer.current);
    };
  }, [doc]);

  const layerOrder = useMemo(() => doc.layers.map((l) => l.id), [doc.layers]);
  const activeLayer: TextLayer | null = doc.layers.find((l) => l.id === sel) ?? null;

  const upd = useCallback(
    (fn: (d: TypeDoc) => TypeDoc, mergeKey = '') => {
      setDoc((prev) => {
        const now = Date.now();
        const sig = mergeKey ? `${mergeKey}:${layerOrderKey(prev)}` : '';
        const coalesce = mergeKey && lastPush.current.sig === sig && now - lastPush.current.at < 500;
        if (!coalesce) {
          undo.current = [...undo.current.slice(-39), prev];
          redo.current = [];
          lastPush.current = { at: now, sig };
        } else lastPush.current = { ...lastPush.current, at: now };
        return fn(prev);
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layerOrder],
  );

  function layerOrderKey(d: TypeDoc) {
    return d.layers.length;
  }

  const applySet = (d: TypeDoc, record = true) => {
    if (record) {
      undo.current = [...undo.current.slice(-39), doc];
      redo.current = [];
    }
    setDoc(d);
    setSel(d.layers[0]?.id ?? null);
  };

  const undoStep = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push({ doc, bg: bgData.current });
    setDoc(prev);
  };
  const redoStep = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(doc);
    setDoc(next.doc);
  };

  const patchLayer = (id: string, p: Partial<TextLayer>, key = '') =>
    upd((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, ...p } : l)) }), key);
  const patchDoc = (p: Partial<TypeDoc>, key = '') => upd((d) => ({ ...d, ...p }), key);

  /* background image */
  const bgData = useRef<string | null>(null);
  const loadBg = async (dataUrl: string | null, intoDoc = true) => {
    bgData.current = dataUrl;
    await kv.set('img.type.bg', dataUrl);
    if (!dataUrl) {
      setBgImg(null);
      if (intoDoc) patchDoc({ bg: { kind: 'gradient', color: '#0b1020', color2: '#16233f', angle: 135 } });
      return;
    }
    const im = new Image();
    im.src = dataUrl;
    await im.decode().catch(() => null);
    setBgImg(im);
    if (intoDoc && doc.bg.kind === 'color') patchDoc({ bg: { kind: 'image', color: '#000000', fit: 'cover' } });
  };
  const filesToBg = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    const url = await blobToDownscaledUrl(f);
    void loadBg(url);
  };

  /* fonts */
  const onFontFiles = async (files: File[]) => {
    for (const f of files.slice(0, 6)) {
      try {
        const name = await addFontFile(f, f.name);
        setFonts(listFonts().map((x) => x.name));
        if (activeLayer) patchLayer(activeLayer.id, { font: name });
        ctx.notify({ title: 'Type Studio', body: `Font “${name}” ready. Pick it from the font list.`, kind: 'success' });
      } catch (err) {
        (window as unknown as { __lastFontErr?: string }).__lastFontErr = String((err as Error)?.message ?? err);
        ctx.notify({ title: 'Type Studio', body: 'That file is not a usable font (ttf/otf/woff2).', kind: 'error' });
      }
    }
  };

  /* templates */
  const pickTemplate = (id: string) => {
    const tpl = TEMPLATES.find((x) => x.id === id);
    if (!tpl) return;
    applySet(tpl.make());
    setPanel('props');
  };

  /* canvas draw */
  useEffect(() => {
    const raf = 0;
    const measure = () => {
      const wrap = cvWrap.current;
      if (!wrap) return;
      const r = wrap.getBoundingClientRect();
      const f = Math.min(1, r.width / doc.w, r.height / doc.h);
      setFit((cur) => (Math.abs(cur - f) > 0.002 ? f : cur));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (cvWrap.current) ro.observe(cvWrap.current);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [doc.w, doc.h]);

  useEffect(() => {
    const cv = document.getElementById('ts-canvas') as HTMLCanvasElement | null;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(doc.w * fit * dpr);
    const H = Math.round(doc.h * fit * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
      cv.style.width = `${Math.round(doc.w * fit)}px`;
      cv.style.height = `${Math.round(doc.h * fit)}px`;
    }
    const x = cv.getContext('2d', { alpha: fmt !== 'png' })!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    const res = drawDoc(x, doc, bgImg, fit * dpr, { selection: sel });
    rects.current = res.rects;
  }, [doc, sel, fit, bgImg, fmt]);

  /* stage pointer: select + drag */
  const toDocPt = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = ev.currentTarget;
    const r = cv.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / Math.max(1, r.width)) * doc.w, y: ((ev.clientY - r.top) / Math.max(1, r.height)) * doc.h };
  };
  const onDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const p = toDocPt(ev);
    // rects are canvas-scale; divide by (fit*dpr≈render scale) → store doc-space instead
    const hit = hitLayerRects(p.x, p.y);
    if (hit) {
      setSel(hit);
      const lay = doc.layers.find((l) => l.id === hit);
      if (lay && !lay.locked) dragging.current = { id: hit, dx: lay.x * doc.w - p.x, dy: lay.y * doc.h - p.y };
      ev.currentTarget.setPointerCapture(ev.pointerId);
    } else setSel(null);
  };
  function hitLayerRects(px: number, py: number) {
    const k = fit * (window.devicePixelRatio || 1);
    for (let i = layerOrder.length - 1; i >= 0; i--) {
      const r = rects.current.get(layerOrder[i]);
      if (!r) continue;
      const cx = (r.x + r.w / 2) / k;
      const cy = (r.y + r.h / 2) / k;
      const rad = (-r.rot * Math.PI) / 180;
      const dx = px - cx;
      const dy = py - cy;
      const lx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
      const hw = r.w / 2 / k + 6;
      const hh = r.h / 2 / k + 6;
      if (Math.abs(lx - cx) <= hw && Math.abs(ly - cy) <= hh) return layerOrder[i];
    }
    return null;
  }
  const onMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const d0 = dragging.current;
    if (!d0) return;
    const p = toDocPt(ev);
    patchLayer(d0.id, { x: clamp01((p.x + d0.dx) / doc.w), y: clamp01((p.y + d0.dy) / doc.h) }, `drag:${d0.id}`);
  };
  const onUp = () => (dragging.current = null);

  /* keyboard nudge + delete */
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (exportOpen) setExportOpen(false);
        else if (menuOpen) setMenuOpen(null);
        else if (!started) setStarted(true);
        return;
      }
      if (!activeLayer || ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return;
      const step = ev.shiftKey ? 0.01 : 0.003;
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && ev.key.toLowerCase() === 'z') { if (ev.shiftKey) redoStep(); else undoStep(); }
      else if (mod && ev.key.toLowerCase() === 'y') redoStep();
      else if (mod && ev.key.toLowerCase() === 'n') {
        ev.preventDefault();
        newDesign();
      }
      else if (mod && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        void saveDoc();
      }
      else if (mod && ev.key.toLowerCase() === 'i') {
        ev.preventDefault();
        importBg();
      }
      else if (mod && ev.key.toLowerCase() === 't') {
        ev.preventDefault();
        addText();
      }
      else if (mod && ev.key.toLowerCase() === 'd') {
        ev.preventDefault();
        dupLayer();
      } else if (mod && ev.key.toLowerCase() === 'e') {
        ev.preventDefault();
        setExportOpen(true);
      }
      else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        upd((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== activeLayer.id) }));
        setSel(null);
        ev.preventDefault();
      } else if (ev.key === 'ArrowLeft') patchLayer(activeLayer.id, { x: clamp01(activeLayer.x - step) }, 'nudge');
      else if (ev.key === 'ArrowRight') patchLayer(activeLayer.id, { x: clamp01(activeLayer.x + step) }, 'nudge');
      else if (ev.key === 'ArrowUp') patchLayer(activeLayer.id, { y: clamp01(activeLayer.y - step) }, 'nudge');
      else if (ev.key === 'ArrowDown') patchLayer(activeLayer.id, { y: clamp01(activeLayer.y + step) }, 'nudge');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLayer?.id, doc.w, doc.h, doc, sel, exportOpen, menuOpen, started]);

  const addText = () => {
    const l = defaultLayer(t('img.ty.newText'));
    upd((d) => ({ ...d, layers: [...d.layers, l] }));
    setSel(l.id);
    setPanel('props');
  };
  const dupLayer = () => {
    if (!activeLayer) return;
    const c: TextLayer = { ...activeLayer, id: `L${Math.random().toString(36).slice(2, 9)}`, x: clamp01(activeLayer.x + 0.03), y: clamp01(activeLayer.y + 0.03) };
    upd((d) => ({ ...d, layers: [...d.layers, c] }));
    setSel(c.id);
  };
  const moveZ = (dir: 1 | -1) => {
    if (!activeLayer) return;
    upd((d) => {
      const i = d.layers.findIndex((l) => l.id === activeLayer.id);
      const j = Math.max(0, Math.min(d.layers.length - 1, i + dir));
      if (i === j) return d;
      const ls = [...d.layers];
      const [sp] = ls.splice(i, 1);
      ls.splice(j, 0, sp);
      return { ...d, layers: ls };
    });
  };

  /* export */
  const exportBlob = async (): Promise<{ blob: Blob; name: string } | null> => {
    const maxSide = 4200;
    const k = Math.min(scale, maxSide / Math.max(doc.w, doc.h));
    const cv = document.createElement('canvas');
    cv.width = Math.round(doc.w * k);
    cv.height = Math.round(doc.h * k);
    const x = cv.getContext('2d')!;
    drawDoc(x, doc, bgImg, k);
    const mime = fmt === 'png' ? 'image/png' : fmt === 'jpeg' ? 'image/jpeg' : 'image/webp';
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, mime, fmt === 'png' ? undefined : Math.min(0.98, quality / 100)));
    if (!blob) return null;
    return { blob, name: `${docName.replace(/[\\/:*?"<>|]/g, '_') || 'design'}.${fmt === 'jpeg' ? 'jpg' : fmt}` };
  };
  const doDownload = async () => {
    const r = await exportBlob();
    if (r) ctx.download(r.blob, r.name);
  };
  const doCopy = async () => {
    const r = await exportBlob();
    if (r) void ctx.copy(r.blob, r.name);
  };
  const doSaveFile = async () => {
    const r = await exportBlob();
    if (r) void ctx.save(r.blob, r.name);
  };
  const shareText = `${docName || 'Type Studio'} - ${t('img.ty.shareTail')} ${location.origin}`;
  const copyShareText = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      ctx.notify({ title: 'Type Studio', body: t('img.ty.shareCopied'), kind: 'success' });
    } catch {
      ctx.notify({ title: 'Type Studio', body: shareText, kind: 'info' });
    }
  };
  const shareDesign = async () => {
    const r = await exportBlob();
    if (!r) return;
    try {
      const file = new File([r.blob], r.name, { type: r.blob.type });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: docName || 'Type Studio', text: shareText });
        return;
      }
    } catch {
      /* user cancelled the sheet: fall through to clipboard */
    }
    await copyShareText();
  };

  /* docs */
  const saveDoc = async () => {
    const name = docName.trim() || 'Untitled';
    const next = [{ name, at: Date.now(), doc, bg: bgData.current }, ...savedList.filter((d) => d.name !== name)].slice(0, 30);
    setSavedList(next);
    await kv.set('img.type.docs', next);
    setSavedAt(Date.now());
    ctx.notify({ title: 'Type Studio', body: t('img.ty.saved'), kind: 'success' });
  };
  const openDoc = async (i: number) => {
    const sd = savedList[i];
    if (!sd) return;
    applySet(sd.doc);
    await loadBg(sd.bg);
    setDocName(sd.name);
    setPanel('props');
  };
  const delDoc = async (name: string) => {
    const next = savedList.filter((x) => x.name !== name);
    setSavedList(next);
    await kv.set('img.type.docs', next);
  };

  const newDesign = () => {
    applySet(emptyDoc());
    void loadBg(null, false);
    setDocName('Untitled');
    setPanel('templates');
  };
  const importBg = () => bgFile.current?.click();
  const onBgPicked = async (files: FileList | null) => {
    if (files?.length) await filesToBg(Array.from(files));
  };
  const setBgKindMenu = () => {
    setPanel('props');
    setSel(null);
  };
  useEffect(() => {
    if (!exportOpen) return;
    let on = true;
    setEst(null);
    const id = window.setTimeout(() => {
      void exportBlob().then((r) => on && r && setEst(formatBytes(r.blob.size)));
    }, 250);
    return () => {
      on = false;
      window.clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportOpen, doc, fmt, quality, scale, bgImg]);

  const MENUS: MenuDef[] = [
    {
      label: t('img.ty.menu.file'),
      items: [
        { label: t('img.ty.menu.new'), hint: 'Ctrl+N', run: newDesign },
        { label: t('img.ty.menu.open'), run: () => setPanel('docs') },
        { sep: true, label: '', run: () => undefined },
        { label: t('img.ty.menu.save'), hint: 'Ctrl+S', run: () => void saveDoc() },
        { label: t('img.ty.menu.bg'), hint: 'Ctrl+I', run: importBg },
        { sep: true, label: '', run: () => undefined },
        { label: t('img.ty.menu.export'), hint: 'Ctrl+E', run: () => setExportOpen(true) },
      ],
    },
    {
      label: t('img.ty.menu.edit'),
      items: [
        { label: t('img.ty.menu.undo'), hint: 'Ctrl+Z', disabled: !undo.current.length, run: undoStep },
        { label: t('img.ty.menu.redo'), hint: 'Ctrl+Y', disabled: !redo.current.length, run: redoStep },
        { sep: true, label: '', run: () => undefined },
        { label: t('img.ty.addText'), hint: 'Ctrl+T', run: addText },
        { label: t('img.ty.menu.duplicate'), hint: 'Ctrl+D', disabled: !activeLayer, run: dupLayer },
        { label: t('img.ty.menu.delete'), hint: 'Del', disabled: !activeLayer || activeLayer.locked, run: () => (upd((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== sel) })), setSel(null)) },
      ],
    },
    {
      label: t('img.ty.menu.view'),
      items: [
        { label: t('img.ty.projects'), run: () => setStarted(false) },
        { label: t('img.ty.tab.templates'), run: () => setPanel('templates') },
        { label: t('img.ty.tab.props'), run: setBgKindMenu },
        { label: t('img.ty.tab.fonts'), run: () => setPanel('fonts') },
        { label: t('img.ty.tab.docs'), run: () => setPanel('docs') },
      ],
    },
    {
      label: t('img.ty.menu.help'),
      items: [
        { label: t('img.ty.menu.keys'), hint: '', run: () => ctx.notify({ title: t('img.ty.menu.keys'), body: t('img.ty.keysBody'), kind: 'info' }) },
        { label: t('img.ty.menu.about'), run: () => ctx.notify({ title: 'Type Studio 1.0', body: t('img.ty.aboutBody'), kind: 'info' }) },
      ],
    },
  ];
  void tick;

  const renderMenu = (m: MenuDef) => {
    const open = menuOpen === m.label;
    return (
      <div key={m.label} className="ts-menu">
        <button className={`ts-menu__b ${open ? 'is-on' : ''}`} aria-expanded={open} onClick={() => setMenuOpen(open ? null : m.label)} onPointerEnter={() => menuOpen && setMenuOpen(m.label)}>
          {m.label}
        </button>
        {open && (
          <div className="ts-menu__pop" role="menu" onMouseLeave={() => setMenuOpen(null)}>
            {m.items.map((it, i) =>
              it.sep ? (
                <div key={'s' + i} className="ts-menu__sep" />
              ) : (
                <button
                  key={it.label}
                  role="menuitem"
                  disabled={it.disabled}
                  className="ts-menu__i"
                  onClick={() => {
                    setMenuOpen(null);
                    it.run();
                  }}
                >
                  <span>{it.label}</span>
                  {it.hint ? <span className="mono muted text-2xs">{it.hint}</span> : null}
                </button>
              ),
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="cl ts-root">
      <input ref={bgFile} type="file" accept="image/*" hidden onChange={(e) => void onBgPicked(e.target.files)} />
      <div className="ts-menubar" role="menubar" aria-label={t('img.ty.menubar')} onClick={(e) => { if (!(e.target as HTMLElement).closest('.ts-menu')) setMenuOpen(null); }}>
        <span className="ts-menubar__app">
          <Icon name="text" size={13} />
          Type Studio
        </span>
        {MENUS.map(renderMenu)}
        <span className="ts-bar__spacer" />
        
      </div>
      <aside className="cl__side ts-side" aria-label={t('img.ty.designs')}>
        <div className="ts-tabs" role="tablist">
          {(['templates', 'props', 'fonts', 'docs'] as const).map((tb) => (
            <button key={tb} role="tab" aria-selected={panel === tb} className={`ts-tab ${panel === tb ? 'is-on' : ''}`} onClick={() => setPanel(tb)}>
              {t(`img.ty.tab.${tb}`)}
            </button>
          ))}
        </div>
        {panel === 'templates' && <TemplatesPane onPick={pickTemplate} t={t} />}
        {panel === 'props' && (
          <div className="ts-layers">
            <button className="img-btn img-btn--sm ts-add" onClick={addText}>
              <Icon name="text" size={13} /> {t('img.ty.addText')}
            </button>
            {[...doc.layers].map((l, i) => ({ l, i })).reverse().map(({ l, i }) => (
              <div key={l.id} className={`ts-layer ${sel === l.id ? 'is-on' : ''}`} onClick={() => setSel(l.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(l.id)}>
                <span className="ts-layer__n">{i + 1}</span>
                <span className="ts-layer__t mono">{(l.text || '-').slice(0, 22)}</span>
                <span className="ts-layer__ops">
                  <button className="ts-mini" data-act="hide" title={l.hidden ? 'show' : 'hide'} aria-pressed={l.hidden} onClick={(e) => (e.stopPropagation(), patchLayer(l.id, { hidden: !l.hidden }))}>
                    <Icon name={l.hidden ? 'eye-off' : 'eye'} size={13} />
                  </button>
                  <button className="ts-mini" data-act="lock" title={l.locked ? 'locked' : 'lock'} aria-pressed={l.locked} onClick={(e) => (e.stopPropagation(), patchLayer(l.id, { locked: !l.locked }))}>
                    <Icon name={l.locked ? 'lock' : 'unlock'} size={13} />
                  </button>
                </span>
              </div>
            ))}
            <div className="ts-section">{t('img.ty.canvas')}</div>
            {CANVAS_PRESETS.map((p) => (
              <button key={p.name} className={`ts-mini-btn ${doc.w === p.w && doc.h === p.h ? 'is-on' : ''}`} onClick={() => patchDoc({ w: p.w, h: p.h })}>
                {p.name}
              </button>
            ))}
            <div className="ts-xy">
              <NumSlider label={t('img.ty.width')} value={doc.w} min={100} max={4096} unit="px" onChange={(v) => patchDoc({ w: v }, 'cw')} />
              <NumSlider label={t('img.ty.height')} value={doc.h} min={100} max={4096} unit="px" onChange={(v) => patchDoc({ h: v }, 'ch')} />
            </div>
            <BGPane doc={doc} patchDoc={patchDoc} t={t} />
            <div className="ts-dropwrap"><DropZone onFiles={filesToBg} compact /><span className="muted text-2xs">{t('img.ty.bgDrop')}</span></div>
          </div>
        )}
        {panel === 'fonts' && (
          <div className="ts-fonts">
            <div className="ts-section">{t('img.ty.installed')}</div>
            {listFonts().map((f) => (
              <button key={f.name} className={`ts-font ${activeLayer?.font === f.name ? 'is-on' : ''}`}
                data-font={f.name} onClick={() => activeLayer && patchLayer(activeLayer.id, { font: f.name })} style={{ fontFamily: f.custom ? `"${f.name}"` : fontGuess(f.name) }}>
                {f.name}
                {f.custom && (
                  <span className="ts-font__del" title={t('img.ty.delete')} role="button" tabIndex={0} onClick={async (e) => (async (e) => {
                        e.stopPropagation();
                        await removeFont(f.name);
                        setFonts(listFonts().map((x) => x.name));
                        setTick((k) => k + 1);
                      })(e).catch(() => {})}>
                    ✕
                  </span>
                )}
              </button>
            ))}
            <FontDrop onFiles={onFontFiles} label={t('img.ty.fontDrop')} />
            {void fonts}
          </div>
        )}
        {panel === 'docs' && (
          <div className="ts-docs">
            <TextField label={t('img.ty.docName')} value={docName} onChange={setDocName} />
            <button className="img-btn img-btn--sm img-btn--accent" onClick={() => void saveDoc()}>
              {t('img.ty.save')}
            </button>
            {savedList.map((d, i) => (
              <div key={d.name + d.at} className="ts-doc">
                <button className="ts-doc__open" onClick={() => void openDoc(i)}>
                  <span>{d.name}</span>
                  <span className="muted text-2xs mono">{new Date(d.at).toLocaleDateString()}</span>
                </button>
                <button className="ts-mini" onClick={() => void delDoc(d.name)} title={t('img.ty.delete')} aria-label={t('img.ty.delete')}>
                  <Icon name="trash" size={13} />
                </button>
              </div>
            ))}
            {!savedList.length && <div className="muted text-2xs">{t('img.ty.noDocs')}</div>}
          </div>
        )}
      </aside>

      <section className="cl__main ts-main">
        <div className="ts-bar">
          <Btn small disabled={!undo.current.length} onClick={undoStep} title={t('img.ty.undo')}>
            <Icon name="undo" size={14} />
          </Btn>
          <Btn small disabled={!redo.current.length} onClick={redoStep} title={t('img.ty.redo')}>
            <Icon name="redo" size={14} />
          </Btn>
          <Btn small onClick={addText}>
            <Icon name="text" size={14} /> {t('img.ty.addText')}
          </Btn>
          <Btn small disabled={!activeLayer} onClick={dupLayer} title={t('img.ty.menu.duplicate')}>
            <Icon name="copy" size={14} />
          </Btn>
          <Btn small disabled={!activeLayer} onClick={() => moveZ(1)} title={t('img.ty.up')}>
            <Icon name="arrow-up" size={14} />
          </Btn>
          <Btn small disabled={!activeLayer} onClick={() => moveZ(-1)} title={t('img.ty.down')}>
            <Icon name="arrow-down" size={14} />
          </Btn>
          <Btn small kind="danger" disabled={!activeLayer || activeLayer.locked} title={t('img.ty.delete')} ariaLabel={t('img.ty.delete')} onClick={() => (upd((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== activeLayer?.id) })), setSel(null))}>
            <Icon name="close" size={13} />
          </Btn>
          <Btn small kind="accent" onClick={() => setExportOpen(true)}>{t('img.ty.export')}</Btn>
          <span className="ts-bar__spacer" />
          <span className="muted text-2xs mono" data-testid="ts-dims">
            {doc.w} × {doc.h}px
          </span>
        </div>
        <div ref={cvWrap} className="ts-stage">
          <canvas id="ts-canvas" className="ts-canvas" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} aria-label={t('img.ty.stage')} />
          {!doc.layers.length && <div className="ts-cue">{t('img.ty.emptyCue')}</div>}
        </div>
        {activeLayer && !activeLayer.locked && <div className="muted text-2xs ts-hint">{t('img.ty.dragHint')}</div>}

        {activeLayer && (
          <div className="ts-props" aria-label={t('img.ty.props')}>
            <div className="ts-props__text">
              <textarea className="img-text ts-ta" value={activeLayer.text} onChange={(e) => patchLayer(activeLayer.id, { text: e.target.value }, 'txt')} rows={2} aria-label={t('img.ty.text')} />
              <select className="img-text ts-select" value={activeLayer.font} onChange={(e) => patchLayer(activeLayer.id, { font: e.target.value })} aria-label={t('img.ty.font')}>
                {listFonts().map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="ts-grid">
              <NumSlider label={t('img.ty.size')} value={activeLayer.size} min={6} max={doc.h} unit="px" onChange={(v) => patchLayer(activeLayer.id, { size: v }, 'size')} />
              <NumSlider label={t('img.ty.weight')} value={activeLayer.weight} min={100} max={900} step={100} onChange={(v) => patchLayer(activeLayer.id, { weight: v }, 'wt')} />
              <NumSlider label={t('img.ty.rotate')} value={activeLayer.rot} min={-180} max={180} unit="°" onChange={(v) => patchLayer(activeLayer.id, { rot: v }, 'rot')} />
              <NumSlider label={t('img.ty.opacity')} value={activeLayer.opacity} min={2} max={100} unit="%" onChange={(v) => patchLayer(activeLayer.id, { opacity: v }, 'op')} />
              <NumSlider label={t('img.ty.tracking')} value={activeLayer.tracking} min={6} max={40} unit="px" onChange={(v) => patchLayer(activeLayer.id, { tracking: v }, 'tr')} />
              <NumSlider label={t('img.ty.lineHeight')} value={Math.round(activeLayer.lineHeight * 100)} min={60} max={240} unit="%" onChange={(v) => patchLayer(activeLayer.id, { lineHeight: v / 100 }, 'lh')} />
            </div>
            <div className="ts-inline">
              <div className="img-seg ts-align" role="radiogroup" aria-label={t('img.ty.align')}>
                {ALIGN_OPTS.map((a) => (
                  <button key={a.value} role="radio" aria-checked={activeLayer.align === a.value} aria-label={a.value} className={`img-seg__b ${activeLayer.align === a.value ? 'is-on' : ''}`} onClick={() => patchLayer(activeLayer.id, { align: a.value })}>
                    <Icon name={a.icon} size={14} />
                  </button>
                ))}
              </div>
              <ColorField label={t('img.ty.color')} value={activeLayer.color} onChange={(v) => patchLayer(activeLayer.id, { color: v })} title={t('img.ty.color')} />
              <Toggle label={t('img.ty.caps')} checked={activeLayer.caps} onChange={(v) => patchLayer(activeLayer.id, { caps: v })} />
              <Toggle label="RTL" checked={activeLayer.rtl} onChange={(v) => patchLayer(activeLayer.id, { rtl: v })} />
              <Toggle label="I" checked={activeLayer.italic} onChange={(v) => patchLayer(activeLayer.id, { italic: v })} />
            </div>
            <div className="ts-section">{t('img.ty.fx')}</div>
            <div className="ps-fx" role="group" aria-label={t('img.ty.fx')}>
              {FXES.map((x) => (
                <button key={x} aria-pressed={activeLayer.fx === x} className={`ps-fx__b ${activeLayer.fx === x ? 'is-on' : ''}`} onClick={() => patchLayer(activeLayer.id, { fx: x })}>
                  {t('img.ty.fx.' + x)}
                </button>
              ))}
            </div>
            <div className="ts-inline">
              <Toggle label={t('img.ty.gradientFill')} checked={activeLayer.gOn} onChange={(v) => patchLayer(activeLayer.id, { gOn: v })} />
              {activeLayer.gOn && <ColorField label={t('img.ty.color2')} value={activeLayer.g2} onChange={(v) => patchLayer(activeLayer.id, { g2: v })} title={t('img.ty.color2')} />}
            </div>
            <NumSlider label={t('img.ty.x')} value={Math.round(activeLayer.x * 1000) / 10} min={0} max={100} unit="%" onChange={(v) => patchLayer(activeLayer.id, { x: v / 100 }, 'px')} />
            <NumSlider label={t('img.ty.y')} value={Math.round(activeLayer.y * 1000) / 10} min={0} max={100} unit="%" onChange={(v) => patchLayer(activeLayer.id, { y: v / 100 }, 'py')} />
            <details className="ts-details">
              <summary>{t('img.ty.advanced')}</summary>
              <NumSlider label={t('img.ty.stroke')} value={activeLayer.stroke.w} min={0} max={24} unit="px" onChange={(v) => patchLayer(activeLayer.id, { stroke: { ...activeLayer.stroke, w: v } }, 'st')} />
              <ColorField label={t('img.ty.strokeColor')} value={activeLayer.stroke.color} onChange={(v) => patchLayer(activeLayer.id, { stroke: { ...activeLayer.stroke, color: v } })} title={t('img.ty.strokeColor')} />
              <Toggle label={t('img.ty.shadow')} checked={activeLayer.shadow.on} onChange={(v) => patchLayer(activeLayer.id, { shadow: { ...activeLayer.shadow, on: v } })} />
              <NumSlider label={t('img.ty.shadowBlur')} value={activeLayer.shadow.blur} min={0} max={80} unit="px" onChange={(v) => patchLayer(activeLayer.id, { shadow: { ...activeLayer.shadow, blur: v } }, 'shb')} />
              <NumSlider label={t('img.ty.shadowY')} value={activeLayer.shadow.dy} min={-40} max={40} unit="px" onChange={(v) => patchLayer(activeLayer.id, { shadow: { ...activeLayer.shadow, dy: v } }, 'shy')} />
              <ColorField label={t('img.ty.shadowColor')} value={activeLayer.shadow.color} onChange={(v) => patchLayer(activeLayer.id, { shadow: { ...activeLayer.shadow, color: v } })} title={t('img.ty.shadowColor')} />
              <Toggle label={t('img.ty.box')} checked={activeLayer.box.on} onChange={(v) => patchLayer(activeLayer.id, { box: { ...activeLayer.box, on: v } })} />
      <ColorField label={t('img.ty.boxColor')} value={activeLayer.box.color} onChange={(v) => patchLayer(activeLayer.id, { box: { ...activeLayer.box, color: v } })} title={t('img.ty.boxColor')} />    <NumSlider label={t('img.ty.boxPad')} value={activeLayer.box.pad} min={0} max={120} unit="px" onChange={(v) => patchLayer(activeLayer.id, { box: { ...activeLayer.box, pad: v } }, 'bp')} />
            <NumSlider label={t('img.ty.boxRadius')} value={activeLayer.box.radius} min={0} max={80} unit="px" onChange={(v) => patchLayer(activeLayer.id, { box: { ...activeLayer.box, radius: v } }, 'br')} />
            </details>
          </div>
        )}
        <div className="ts-status" role="status">
          <span className="ts-status__cell mono">{doc.w + ' x ' + doc.h + ' px'}</span>
          <span className="ts-status__cell">{sel ? t('img.ty.layer') + ' ' + (doc.layers.findIndex((l) => l.id === sel) + 1) + '/' + doc.layers.length : t('img.ty.nolayer')}</span>
          <span className="ts-status__cell mono">{Math.round(fit * 100)}%</span>
          <span className="ts-status__cell mono">{Math.round((activeLayer?.size ?? 0)) + ' px'}</span>
          <span className="ts-status__gap" />
          <span className="ts-status__cell">{savedAt ? t('img.ty.savedok') : t('img.ty.unsaved')}</span>
          <span className="ts-status__cell muted">fully local</span>
        </div>
      </section>

      {!started && (
        <div className="ts-start" role="dialog" aria-modal="true" aria-label={t('img.ty.projects')}>
          <div className="ts-start__head">
            <span className="ts-start__title">
              <Icon name="text" size={16} /> Type Studio
            </span>
            <span className="muted text-2xs">{t('img.ty.startHint')}</span>
            <span className="ts-bar__spacer" />
            {doc.layers.length > 0 && (
              <button className="img-btn img-btn--sm" onClick={() => setStarted(true)}>
                {t('img.ty.continueLast')}
              </button>
            )}
            <button className="img-btn img-btn--sm img-btn--accent" onClick={() => (newDesign(), setStarted(true))}>
              {t('img.ty.newProject')}
            </button>
          </div>
          <div className="ts-start__grid">
            {TEMPLATES.map((tp) => (
              <button key={tp.id} className="ts-start__cell" onClick={() => (pickTemplate(tp.id), setStarted(true))}>
                <TplThumb id={tp.id} />
                <span>{tp.name}</span>
              </button>
            ))}
            {savedList.map((d, i2) => (
              <button key={d.name + i2} className="ts-start__cell" onClick={() => (void openDoc(i2), setStarted(true))}>
                <SavedThumb sd={d} />
                <span>{d.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {exportOpen && (
        <div className="cl-modal" role="presentation" onClick={() => setExportOpen(false)}>
          <div className="ts-dialog" role="dialog" aria-modal="true" aria-label={t('img.ty.exportTitle')} onClick={(e) => e.stopPropagation()}>
            <div className="ts-dialog__head">
              <span>{t('img.ty.exportTitle')}</span>
              <button className="ts-mini" aria-label={t('img.ty.close')} onClick={() => setExportOpen(false)}>
                <Icon name="close" size={13} />
              </button>
            </div>
            <TextField label={t('img.ty.docName')} value={docName} onChange={setDocName} />
            <div className="ts-inline-row">
              {(['png', 'jpeg', 'webp'] as const).map((f) => (
                <Toggle key={f} label={f.toUpperCase()} checked={fmt === f} onChange={(v) => v && setFmt(f)} />
              ))}
            </div>
            {fmt !== 'png' && <NumSlider label={t('img.ty.quality')} value={quality} min={40} max={98} unit="%" onChange={setQuality} />}
            <Seg label={t('img.ty.scale')} options={[{ value: '1', label: '1×' }, { value: '2', label: '2×' }, { value: '3', label: '3×' }]} value={String(scale)} onChange={(v) => setScale(Number(v))} />
            <div className="img-kv-row">
              <span className="muted">{t('img.ty.estimate')}</span>
              <span className="mono" data-testid="ts-est">{est ?? t('img.ty.calcSize')}</span>
            </div>
            <div className="ts-share">
              <span className="muted text-2xs">{t('img.ty.shareHint')}</span>
              <span className="ts-share__text mono text-2xs" data-testid="ts-share-text">{shareText}</span>
              <button className="img-btn img-btn--sm" onClick={() => void copyShareText()}>{t('img.ty.copyShareText')}</button>
            </div>
            <div className="ts-dialog__acts">
              <button className="img-btn img-btn--sm img-btn--accent" onClick={() => void doDownload()}>{t('img.ty.download')}</button>
              <button className="img-btn img-btn--sm" onClick={() => void doCopy()}>{t('img.ty.copy')}</button>
              <button className="img-btn img-btn--sm" onClick={() => void doSaveFile()}>{t('img.ty.saveFiles')}</button>
              <button className="img-btn img-btn--sm" onClick={() => void shareDesign()}>{t('img.ty.share')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SavedThumb({ sd }: { sd: SavedDoc }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let on = true;
    void (async () => {
      await document.fonts.ready;
      const d = parseDoc(sd.doc);
      if (!d || !ref.current || !on) return;
      let img: HTMLImageElement | null = null;
      if (sd.bg) {
        img = new Image();
        img.src = sd.bg;
        await img.decode().catch(() => null);
      }
      const f = 150 / Math.max(d.w, d.h);
      const cv = ref.current;
      cv.width = Math.round(d.w * f);
      cv.height = Math.round(d.h * f);
      drawDoc(cv.getContext('2d')!, d, img && img.naturalWidth ? img : null, f);
    })();
    return () => {
      on = false;
    };
  }, [sd]);
  return <canvas ref={ref} className="ts-tpl__img" />;
}

function fontGuess(name: string): string {
  const map: Record<string, string> = {
    Georgia: 'Georgia, serif',
    Impact: 'Impact, sans-serif',
    'Times New Roman': 'serif',
    Verdana: 'Verdana, sans-serif',
    'Courier New': 'monospace',
    Consolas: 'monospace',
    Trebuchet: 'Trebuchet MS',
  };
  return map[name] ?? 'inherit';
}

function BGPane({ doc, patchDoc, t }: { doc: TypeDoc; patchDoc: (p: Partial<TypeDoc>, k?: string) => void; t: (k: string) => string }) {
  const bg = doc.bg;
  const kind = bg.kind === 'color' ? 'color' : bg.kind === 'image' ? 'image' : 'gradient';
  const setKind = (k: string) => {
    if (k === 'color') patchDoc({ bg: { kind: 'color', color: '#0f141f' } });
    else if (k === 'image') patchDoc({ bg: { kind: 'image', color: '#000000', fit: 'cover' } });
    else patchDoc({ bg: { kind: 'gradient', color: '#0b1020', color2: '#16233f', angle: 135 } });
  };
  return (
    <>
      <div className="ts-section">{t('img.ty.background')}</div>
      <Seg label={t('img.ty.bgKind')} options={[
        { value: 'color', label: t('img.ty.bgColor') },
        { value: 'gradient', label: t('img.ty.bgGrad') },
        { value: 'image', label: t('img.ty.bgImg') },
      ]} value={kind} onChange={setKind} />
      {'color' in bg && <ColorField label={t('img.ty.color')} value={bg.color} onChange={(v) => patchDoc({ bg: { ...bg, color: v } as TypeDoc['bg'] })} title={t('img.ty.color')} />}
      {'angle' in bg && (
        <>
          <ColorField label={t('img.ty.color2')} value={bg.color2} onChange={(v) => patchDoc({ bg: { ...bg, color2: v } as TypeDoc['bg'] })} title={t('img.ty.color2')} />
          <NumSlider label={t('img.ty.angle')} value={bg.angle} min={0} max={360} unit="°" onChange={(v) => patchDoc({ bg: { ...bg, angle: v } as TypeDoc['bg'] }, 'ang')} />
        </>
      )}
      {bg.kind === 'image' && (
        <Seg label={t('img.ty.fit')} options={[{ value: 'cover', label: 'cover' }, { value: 'contain', label: 'contain' }]} value={bg.fit} onChange={(v) => patchDoc({ bg: { ...bg, fit: v as 'cover' | 'contain' } })} />
      )}
      {'overlay' in bg && <NumSlider label={t('img.ty.scrim')} value={bg.overlay} min={0} max={95} unit="%" onChange={(v) => patchDoc({ bg: { ...bg, overlay: v } as TypeDoc['bg'] }, 'ov')} />}
    </>
  );
}

function TemplatesPane({ onPick, t }: { onPick: (id: string) => void; t: (k: string) => string }) {
  return (
    <div className="ts-tpls">
      {TEMPLATES.map((tp) => (
        <button key={tp.id} className="ts-tpl" onClick={() => onPick(tp.id)} aria-label={tp.name}>
          <TplThumb id={tp.id} />
          <span className="ts-tpl__name">{tp.name}</span>
        </button>
      ))}
      <div className="muted text-2xs">{t('img.ty.tplHint')}</div>
    </div>
  );
}

const ThumbCache = new Map<string, string>();
function TplThumb({ id }: { id: string }) {
  const url = ThumbCache.get(id);
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (ThumbCache.has(id)) return;
    let on = true;
    void (async () => {
      await document.fonts.ready;
      const tp = TEMPLATES.find((x) => x.id === id);
      if (!tp || !ref.current || !on) return;
      const d = tp.make();
      const f = 150 / Math.max(d.w, d.h);
      const cv = ref.current;
      cv.width = Math.round(d.w * f);
      cv.height = Math.round(d.h * f);
      const x = cv.getContext('2d')!;
      drawDoc(x, d, null, f);
      ThumbCache.set(id, '');
    })();
    return () => {
      on = false;
    };
  }, [id]);
  if (url) return <img src={url} alt="" className="ts-tpl__img" />;
  return <canvas ref={ref} className="ts-tpl__img" />;
}

async function blobToDownscaledUrl(file: Blob, max = 2400): Promise<string> {
  const im = new Image();
  im.src = URL.createObjectURL(file);
  await im.decode().catch(() => null);
  const f = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const cv = document.createElement('canvas');
  cv.width = Math.round(im.naturalWidth * f);
  cv.height = Math.round(im.naturalHeight * f);
  const x = cv.getContext('2d')!;
  x.drawImage(im, 0, 0, cv.width, cv.height);
  URL.revokeObjectURL(im.src);
  return cv.toDataURL('image/jpeg', 0.86);
}

const clamp01 = (v: number) => Math.min(1.2, Math.max(-0.2, v));

/** dedicated font-file drop (ttf/otf/woff2 — not an image zone) */
function FontDrop({ onFiles, label }: { onFiles: (files: File[]) => void; label: string }) {
  const inp = useRef<HTMLInputElement>(null);
  return (
    <div
      className={`ts-fontdrop ${label ? 'text-2xs' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length) onFiles(files.filter(isFontName));
      }}
      onClick={() => inp.current?.click()}
      role='button'
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && inp.current?.click()}
    >
      <input ref={inp} type='file' accept='.ttf,.otf,.woff,.woff2,.ttc' multiple hidden onChange={(e) => (e.target.files && (onFiles(Array.from(e.target.files)), (e.target.value = '')))} />
      <span><Icon name="plus" size={12} /> {label}</span>
    </div>
  );
}
const isFontName = (f: File) => /\.(ttf|otf|woff2?|ttc)$/i.test(f.name) || /font/i.test(f.type);

/* remove unused-image noise: state referenced for hover swap */
function CachedThumbWorks() {
  return ThumbCache.size;
}
void CachedThumbWorks;
