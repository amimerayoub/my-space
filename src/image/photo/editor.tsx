import { useEffect, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { Btn, NumSlider, OptionsPanel, Seg, SizeEstimate, Toggle } from '../ui/kit';
import { prepBlob, useToolOpts } from '../convert/toolctx';
import { applyTemplate, extForMime } from '../convert/export';
import type { ToolCtx } from '../convert/toolctx';
import type { Fit, Op } from '../engine/types';
import type { DropItem } from '../ui/kit';
import type { EditorTab, ToolDef } from '../engine/registry';
import { kv } from '@/services/kv';
import './photo.css';

/* ---------------------------------------------------------------------------
   Photo Studio editor — non-destructive op stack evaluated by the shared
   pipeline worker:  rotate90 → flip → straighten → crop → filter → size →
   sharpen.

   The stage always shows art WITHOUT the crop in it (a second, cheap job
   with the same transforms but crop skipped), so the crop rect the user
   drags lives in stable image space. The exported ops compose everything.
   Pre-existing crops are baked into the stack when the user presses
   "Apply crop", which keeps the mental model identical to the Convert Lab
   (the op list is the edit; nothing mutates the source).
   ------------------------------------------------------------------------- */

interface PhotoState {
  crop: { x: number; y: number; w: number; h: number }; // normalized, pre-crop art space
  aspect: string;
  grid: boolean;
  straighten: number;
  rot90: number;
  flipH: boolean;
  flipV: boolean;
  baked: Op[]; // applied crops from previous sessions of "Apply crop"
  sizeOn: boolean;
  w: number;
  h: number;
  lock: boolean;
  fit: Fit;
  brightness: number;
  contrast: number;
  saturation: number;
  hue: number;
  temp: number;
  look: string;
  blur: number;
  sharp: boolean;
  vig: number;
}

const BASE: PhotoState = {
  crop: { x: 0, y: 0, w: 1, h: 1 },
  aspect: '',
  grid: false,
  straighten: 0,
  rot90: 0,
  flipH: false,
  flipV: false,
  baked: [],
  sizeOn: false,
  w: 0,
  h: 0,
  lock: true,
  fit: 'contain',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  temp: 0,
  look: 'none',
  blur: 0,
  sharp: false,
  vig: 0,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const ASPECTS: { value: string; label: string }[] = [
  { value: '', label: 'Free' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
];

/** look chips: css filter fragments the worker applies via the 'filter' op */
const LOOKS: { id: string; name: string; css: string }[] = [
  { id: 'none', name: 'Original', css: '' },
  { id: 'vivid', name: 'Vivid', css: 'saturate(140%) contrast(112%)' },
  { id: 'warm', name: 'Warm', css: 'sepia(18%) saturate(115%) brightness(104%)' },
  { id: 'cool', name: 'Cool', css: 'saturate(110%) hue-rotate(14deg) brightness(102%)' },
  { id: 'fade', name: 'Faded', css: 'contrast(82%) saturate(80%) brightness(108%)' },
  { id: 'bw', name: 'B&W', css: 'grayscale(1)' },
  { id: 'sepia', name: 'Sepia', css: 'sepia(85%)' },
  { id: 'invert', name: 'Invert', css: 'invert(1)' },
];

/** transforms + baked ops + (optional) crop — everything before the filter */
const TOOL_PRESETS: Record<string, Partial<PhotoState>> = {
  grayscale: { look: 'bw' },
  sepia: { look: 'sepia' },
  invert: { look: 'invert' },
  vignette: { vig: 40 },
  blur: { blur: 6 },
  sharpen: { sharp: true },
  'grid-overlay': { grid: true },
};

interface Seg2 {
  ops: Op[];
  w: number;
  h: number; // dimensions after these ops
}

function stageOps(s: PhotoState, W: number, H: number, withCrop: boolean): Seg2 {
  let w = W;
  let h = H;
  const ops: Op[] = [];
  const r = ((s.rot90 % 4) + 4) % 4;
  if (r) {
    ops.push({ op: 'rotate', deg: (r * 90) as 90 | 180 | 270 });
    if (r !== 2) [w, h] = [h, w];
  }
  if (s.flipH) ops.push({ op: 'flip', axis: 'h' });
  if (s.flipV) ops.push({ op: 'flip', axis: 'v' });
  if (s.straighten) {
    ops.push({ op: 'rotateFree', deg: s.straighten, bg: '#ffffff' });
    const rad = (s.straighten * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const nw = Math.ceil(w * cos + h * sin);
    const nh = Math.ceil(w * sin + h * cos);
    w = nw;
    h = nh;
  }
  ops.push(...s.baked);
  for (const o of s.baked) {
    if (o.op === 'crop') {
      w = o.w;
      h = o.h;
    } else if (o.op === 'resize') {
      w = o.w;
      h = o.h;
    } else if (o.op === 'rotate' && o.deg !== 180) [w, h] = [h, w];
  }
  if (withCrop) {
    const c = s.crop;
    if (c.w < 0.999 || c.h < 0.999) {
      const cw = clamp(Math.round(c.w * w), 1, w);
      const ch = clamp(Math.round(c.h * h), 1, h);
      ops.push({ op: 'crop', x: Math.round(c.x * w), y: Math.round(c.y * h), w: cw, h: ch });
      w = cw;
      h = ch;
    }
  }
  return { ops, w, h };
}

function filterOp(s: PhotoState, into: Seg2): Seg2 {
  const css: string[] = [];
  if (s.brightness !== 100) css.push(`brightness(${s.brightness}%)`);
  if (s.contrast !== 100) css.push(`contrast(${s.contrast}%)`);
  if (s.saturation !== 100) css.push(`saturate(${s.saturation}%)`);
  if (s.hue) css.push(`hue-rotate(${s.hue}deg)`);
  if (s.temp > 0) css.push(`sepia(${Math.round(s.temp / 2)}%)`);
  if (s.temp < 0) css.push(`hue-rotate(${Math.round(-s.temp / 5)}deg)`);
  if (s.blur) css.push(`blur(${Math.max(1, Math.round((s.blur * into.w) / 1600))}px)`);
  const look = LOOKS.find((l) => l.id === s.look);
  if (look?.css) css.push(look.css);
  if (css.length || s.vig > 0) into.ops.push({ op: 'filter', css: css.join(' '), vignette: s.vig / 100 || undefined });
  return into;
}

function fullPlan(s: PhotoState, W: number, H: number): Seg2 {
  const p = filterOp(s, stageOps(s, W, H, true));
  if (s.sizeOn && s.w > 0 && s.h > 0 && (p.w !== s.w || p.h !== s.h)) {
    p.ops.push({ op: 'resize', w: clamp(Math.round(s.w), 1, 16384), h: clamp(Math.round(s.h), 1, 16384), fit: s.fit });
    p.w = clamp(Math.round(s.w), 1, 16384);
    p.h = clamp(Math.round(s.h), 1, 16384);
  }
  if (s.sharp) p.ops.push({ op: 'sharpen', amount: 0.6 });
  return p;
}

const TAB_KEYS: EditorTab[] = ['crop', 'size', 'adjust', 'filter', 'inspect'];

export default function Editor({ def, item, ctx }: { def: ToolDef; item: DropItem; ctx: ToolCtx }) {
  const t = useT() as (k: string) => string;
  const [saved, setSaved] = useToolOpts<PhotoState>('photo', BASE);
  const st = { ...BASE, ...saved };
  const [tab, setTab] = useState<EditorTab>((def.tab ?? 'crop') as EditorTab);
  const [src, setSrc] = useState<{ w: number; h: number } | null>(null);
  const [artUrl, setArtUrl] = useState<string | null>(null); // previews WITHOUT the live crop
  const [res, setRes] = useState<{ url: string | null; blob: Blob | null; w: number; h: number } | null>(null); // FULL plan (post-crop) for export size
  const [busy, setBusy] = useState(true);
  const [compare, setCompare] = useState(false);
  const [loupe, setLoupe] = useState(false);
  const [picker, setPicker] = useState(false);
  const [checker, setChecker] = useState(false);
  const [hex, setHex] = useState<string | null>(null);
  const [lp, setLp] = useState<{ x: number; y: number } | null>(null);
  const [undoDepth, setUndoDepth] = useState(0);
  const [redoDepth, setRedoDepth] = useState(0);
  const stageEl = useRef<HTMLDivElement>(null);
  const imgEl = useRef<HTMLImageElement>(null);
  const undoStack = useRef<PhotoState[]>([]);
  const redoStack = useRef<PhotoState[]>([]);
  const lastPush = useRef<{ at: number; key: string }>({ at: 0, key: '' });

  useEffect(() => setTab((def.tab ?? 'crop') as EditorTab), [def.slug, def.tab]);
  const presetDone = useRef('');
  useEffect(() => {
    const want = TOOL_PRESETS[def.slug];
    if (want && presetDone.current !== def.slug) {
      presetDone.current = def.slug;
      setSaved(want);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.slug]);  

  const patch = (p: Partial<PhotoState>) => {
    const now = Date.now();
    const key = Object.keys(p).sort().join(',');
    // coalesce fast slider drags on the same control into one undo step
    if (now - lastPush.current.at > 600 || lastPush.current.key !== key) {
      undoStack.current.push(st);
      if (undoStack.current.length > 40) undoStack.current.shift();
      redoStack.current = [];
    }
    lastPush.current = { at: now, key };
    setSaved(p);
  };
  const swap = (from: React.RefObject<PhotoState[]>, to: React.RefObject<PhotoState[]>) => {
    const v = from.current.pop();
    if (!v) return;
    to.current.push(st);
    setSaved(v);
    setUndoDepth(undoStack.current.length);
    setRedoDepth(redoStack.current.length);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        swap(e.shiftKey ? redoStack : undoStack, e.shiftKey ? undoStack : redoStack);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        swap(redoStack, undoStack);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── dimension bookkeeping ───────────────────────────────────────────────
  const pre = src ? stageOps(st, src.w, src.h, false) : null; // stage art dims (no live crop)
  const plan = src ? fullPlan(st, src.w, src.h) : null;

  // ── previews: stage art (light, drives the canvas) + full result (sizes) ─
  const sig = JSON.stringify([item.id, src?.w, src?.h, st]);
  useEffect(() => {
    if (!src || !pre || !plan) return;
    let on = true;
    setBusy(true);
    const id = setTimeout(() => {
      void (async () => {
        try {
          const srcBlob = await prepBlob(item);
          const enc = { format: 'webp' as const, quality: 0.9 };
          const expectsCrop = st.crop.w < 0.999 || st.crop.h < 0.999;
          const a = await ctx.pipeline.run(`ps-stage:${item.id}`, srcBlob, filterOp(st, pre).ops, enc, 1400);
          if (!on || a.error === 'cancelled') return;
          setArtUrl((old) => (old && (URL.revokeObjectURL(old), null)) || (a.blob ? URL.createObjectURL(a.blob) : null));
          if (expectsCrop) {
            const b = await ctx.pipeline.run(`ps-full:${item.id}`, srcBlob, filterOp(st, stageOps(st, src.w, src.h, true)).ops, enc, 1400);
            if (!on || b.error === 'cancelled') return;
            setRes((old) => {
              if (old?.url) URL.revokeObjectURL(old.url);
              return b.blob ? { url: URL.createObjectURL(b.blob), blob: b.blob, w: plan.w, h: plan.h } : old;
            });
          } else {
            setRes({ url: a.blob ? URL.createObjectURL(a.blob) : null, blob: a.blob ?? null, w: plan.w, h: plan.h });
          }
        } catch {
          /* preview failures stay silent; status shows last good */
        }
        if (on) setBusy(false);
      })();
    }, 90);
    return () => {
      on = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, ctx.lowResource]);

  const outMime = item.blob.type === 'image/png' ? 'image/png' : item.blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const [tpl, setTpl] = useToolOpts<{ template: string }>('photo-export', { template: '{name}-edited' });

  const doExport = async (kind: 'download' | 'copy' | 'save' | 'share') => {
    if (!plan || !src) return;
    setBusy(true);
    try {
      const srcBlob = await prepBlob(item);
      const r = await ctx.pipeline.run(
        `psexp:${item.id}`,
        srcBlob,
        fullPlan(st, src.w, src.h).ops,
        outMime === 'image/png' ? { format: 'png' } : outMime === 'image/webp' ? { format: 'webp', quality: 0.92 } : { format: 'jpeg', quality: 0.92 },
        0,
      );
      if (!r.ok || !r.blob) throw new Error(r.error ?? 'encode failed');
      const name = applyTemplate(tpl.template, item, plan.w, plan.h, extForMime(outMime));
      if (kind === 'download') ctx.download(r.blob, name);
      else if (kind === 'copy') await ctx.copy(r.blob, name);
      else if (kind === 'save') await ctx.save(r.blob, name);
      else await ctx.share(r.blob, name);
    } catch (e) {
      ctx.notify({ title: 'Export failed', body: e instanceof Error ? e.message : undefined, kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  // ── crop gesture (rect lives in pre-stage space) ────────────────────────
  const ratio = st.aspect ? Number(st.aspect.split(':')[0]) / Number(st.aspect.split(':')[1]) : 0;
  const drag = useRef<null | { mode: 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'new'; x: number; y: number; ox: number; oy: number }>(null);
  const norm = (e: React.PointerEvent) => {
    const r = stageEl.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1), rw: r.width, rh: r.height };
  };
  const onDown = (e: React.PointerEvent) => {
    if (picker) {
      pickColor(e);
      return;
    }
    if (tab !== 'crop' || !pre || !src) return;
    const p = norm(e);
    const c = st.crop;
    const near = (a: number, b: number) => Math.abs(a - b) < 0.03;
    const ex = near(p.x, c.x) ? 'w' : near(p.x, c.x + c.w) ? 'e' : '';
    const ey = near(p.y, c.y) ? 'n' : near(p.y, c.y + c.h) ? 's' : '';
    const corner = ex && ey ? (ey === 'n' ? (ex === 'w' ? 'nw' : 'ne') : ex === 'w' ? 'sw' : 'se') : '';
    const full = c.w >= 0.999 && c.h >= 0.999;
    const inside = p.x > c.x && p.x < c.x + c.w && p.y > c.y && p.y < c.y + c.h;
    const mode: NonNullable<typeof drag.current>['mode'] = corner || (!full && inside ? 'move' : 'new');
    if (mode === 'new') drag.current = { mode, x: p.x, y: p.y, ox: p.x, oy: p.y };
    else drag.current = { mode, x: p.x, y: p.y, ox: c.x, oy: c.y };
    stageEl.current!.setPointerCapture(e.pointerId);
    onMove(e);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!loupe || !stageEl.current) return;
    const r = stageEl.current.getBoundingClientRect();
    setLp({ x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const onStageMove = (e: React.PointerEvent) => {
    if (!loupe && stageEl.current) {
      const r = stageEl.current.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) setLp({ x: e.clientX - r.left, y: e.clientY - r.top });
    }
    const d = drag.current;
    if (!d || !pre) return;
    const p = norm(e);
    const c = { ...st.crop };
    const aR = ratio ? (ratio * pre.h) / pre.w : 0; // aspect expressed in normalized units
    if (d.mode === 'new') {
      c.x = Math.min(d.ox, p.x);
      c.y = Math.min(d.oy, p.y);
      c.w = Math.abs(p.x - d.ox);
      c.h = Math.abs(p.y - d.oy);
      d.x = p.x;
      d.y = p.y;
    } else if (d.mode === 'move') {
      c.x = clamp(st.crop.x + (p.x - d.x), 0, 1 - c.w);
      c.y = clamp(st.crop.y + (p.y - d.y), 0, 1 - c.h);
      d.x = p.x;
      d.y = p.y;
    } else {
      const { x, y } = d;
      const dx = p.x - x;
      const dy = p.y - y;
      d.x = p.x;
      d.y = p.y;
      if (d.mode.includes('e')) c.w = clamp(c.w + dx, 0.02, 1 - c.x);
      if (d.mode.includes('s')) c.h = clamp(c.h + dy, 0.02, 1 - c.y);
      if (d.mode.includes('w')) {
        const nw = clamp(c.w - dx, 0.02, c.x + c.w);
        c.x = c.x + c.w - nw;
        c.w = nw;
      }
      if (d.mode.includes('n')) {
        const nh = clamp(c.h - dy, 0.02, c.y + c.h);
        c.y = c.y + c.h - nh;
        c.h = nh;
      }
    }
    if (ratio && d.mode !== 'move') {
      if (d.mode === 'nw' || d.mode === 'se' || d.mode === 'ne' || d.mode === 'sw' || d.mode === 'new') c.h = clamp(c.w / aR, 0.02, 1 - c.y);
    }
    patch({ crop: c });
  };
  const onUp = (e: React.PointerEvent) => {
    if (drag.current?.mode === 'new' && (st.crop.w < 0.02 || st.crop.h < 0.02)) patch({ crop: { x: 0, y: 0, w: 1, h: 1 } });
    drag.current = null;
    stageEl.current?.releasePointerCapture(e.pointerId);
    void e;
  };

  const applyCrop = () => {
    if (!src || !pre) return;
    const c = st.crop;
    if (c.w >= 0.999 || c.h >= 0.999) return;
    const cw = Math.round(c.w * pre.w);
    const ch = Math.round(c.h * pre.h);
    if (cw < 2 || ch < 2) return;
    patch({ baked: [...st.baked, { op: 'crop', x: Math.round(c.x * pre.w), y: Math.round(c.y * pre.h), w: cw, h: ch }], crop: { x: 0, y: 0, w: 1, h: 1 }, aspect: '' });
  };

  const pickColor = (e: React.PointerEvent) => {
    const url = artUrl;
    if (!url || !stageEl.current) return;
    const r = stageEl.current.getBoundingClientRect();
    const fx = clamp((e.clientX - r.left) / r.width, 0, 1);
    const fy = clamp((e.clientY - r.top) / r.height, 0, 1);
    void (async () => {
      const im = new Image();
      im.src = url;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = im.naturalWidth;
      c.height = im.naturalHeight;
      const x = c.getContext('2d', { willReadFrequently: true });
      if (!x) return;
      x.drawImage(im, 0, 0);
      const d = x.getImageData(Math.round(fx * (c.width - 1)), Math.round(fy * (c.height - 1)), 1, 1).data;
      setHex('#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join(''));
    })();
  };

  const autoEnhance = async () => {
    const url = artUrl ?? item.url;
    try {
      const im = new Image();
      im.src = url;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = Math.max(1, Math.round((160 * im.naturalHeight) / Math.max(1, im.naturalWidth)));
      const x = c.getContext('2d', { willReadFrequently: true });
      if (!x) return;
      x.drawImage(im, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      const hist = new Uint32Array(256);
      for (let i = 0; i < d.length; i += 4) hist[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
      const pct = (q: number) => {
        const want = (d.length / 4) * q;
        let run = 0;
        for (let i = 0; i < 256; i++) {
          run += hist[i];
          if (run >= want) return i;
        }
        return 255;
      };
      const lo = pct(0.02);
      const hi = pct(0.98);
      const mid = pct(0.5);
      patch({
        contrast: clamp(Math.round(100 + (196 - (hi - lo)) * 0.6), 100, 165),
        brightness: clamp(Math.round(100 + (124 - mid) * 0.22), 80, 135),
        saturation: clamp(Math.round(100 + (250 - hi) * 0.22 + lo * 0.12), 100, 155),
      });
      setTab('adjust');
    } catch {
      /* decorative */
    }
  };

  // stage aspect-ratio comes from the no-crop preview dims
  const ar = pre ? pre.w / pre.h : 1;
  const shown = compare ? item.url : artUrl;
  const c = st.crop;

  return (
    <div className="ps">
      <div className="ps__tools">
        <div className="ps__tabs" role="tablist" aria-label={t('img.photo.tabs')}>
          {TAB_KEYS.map((tb) => (
            <button key={tb} role="tab" aria-selected={tab === tb} className={`ps__tab ${tab === tb ? 'is-on' : ''}`} onClick={() => setTab(tb)}>
              {t('img.photo.tab.' + tb)}
            </button>
          ))}
        </div>
        <div className="ps__acts">
          <Btn small title={t('img.photo.undo')} disabled={!undoDepth && !undoStack.current.length} onClick={() => swap(undoStack, redoStack)}>↶</Btn>
          <Btn small title={t('img.photo.redo')} disabled={!redoDepth && !redoStack.current.length} onClick={() => swap(redoStack, undoStack)}>↷</Btn>
          {tab === 'crop' && (
            <>
              <Btn small title={t('img.photo.rotate90')} onClick={() => patch({ rot90: (st.rot90 + 1) % 4 })}>⟳</Btn>
              <Btn small title={t('img.photo.rotate270')} onClick={() => patch({ rot90: (st.rot90 + 3) % 4 })}>⟲</Btn>
              <Btn small title={t('img.photo.flipH')} onClick={() => patch({ flipH: !st.flipH })}>⇋</Btn>
              <Btn small title={t('img.photo.flipV')} onClick={() => patch({ flipV: !st.flipV })}>⇅</Btn>
              <Btn small kind="accent" onClick={applyCrop} title={t('img.photo.applyCrop')}>{t('img.photo.applyCrop')}</Btn>
            </>
          )}
          <span className="ps__spacer" />
          <Btn small onClick={() => setCompare((v) => !v)} title={t('img.photo.compare')}>{compare ? '●' : '○'}</Btn>
          <Btn small title={t('img.photo.reset')} onClick={() => { undoStack.current.push(st); setUndoDepth(undoStack.current.length); setSaved(BASE); }}>{t('img.photo.reset')}</Btn>
        </div>
      </div>

      <div
        className={`ps-stage ${checker || item.blob.type === 'image/png' ? 'ps-stage--alpha' : ''}`}
        ref={stageEl}
        aria-label={t('img.photo.stage')}
        onPointerDown={onDown}
        onPointerMove={(e) => {
          onStageMove(e);
          onMove(e);
        }}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{ aspectRatio: `${ar}`, cursor: picker ? 'crosshair' : loupe ? 'none' : tab === 'crop' ? 'crosshair' : 'default' }}
      >
        {src && shown && <img ref={imgEl} className="ps-stage__img" src={shown} alt={item.name} decoding="async" draggable={false} />}
        {!src && <img className="ps-stage__img" src={item.url} alt={item.name} onLoad={(e) => setSrc({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} style={{ visibility: 'hidden' }} />}
        {tab === 'crop' && src && !compare && !picker && (
          <div className="ps-crop" aria-hidden="true" style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}>
            {st.grid && <span className="ps-crop__grid"><i /><i /><i /><i /></span>}
            <span className="ps-crop__h ps-crop__h--nw" />
            <span className="ps-crop__h ps-crop__h--ne" />
            <span className="ps-crop__h ps-crop__h--sw" />
            <span className="ps-crop__h ps-crop__h--se" />
          </div>
        )}
        {busy && !compare && <div className="ps-busy">{t('img.preview.busy')}</div>}
        {loupe && lp && shown && imgEl.current && (
          <div
            className="ps-loupe"
            aria-hidden="true"
            style={{
              left: Math.max(0, lp.x - 48),
              top: Math.max(0, lp.y - 48),
              backgroundImage: `url(${shown})`,
              backgroundSize: `${imgEl.current.clientWidth * 4}px ${imgEl.current.clientHeight * 4}px`,
              backgroundPosition: `${48 - lp.x * 4}px ${48 - lp.y * 4}px`,
            }}
          />
        )}
      </div>

      <aside className="ps__panel" aria-label={t('img.photo.panel')}>
        {tab === 'crop' && (
          <OptionsPanel title={t('img.photo.tab.crop')}>
            <Seg label={t('img.photo.aspect')} options={ASPECTS} value={st.aspect} onChange={(v) => patch({ aspect: v })} />
            <NumSlider label={t('img.photo.straighten')} value={st.straighten} min={-45} max={45} unit="°" onChange={(v) => patch({ straighten: v })} />
            <Toggle label={t('img.photo.grid')} checked={st.grid} onChange={(v) => patch({ grid: v })} />
            <label className="img-field">
              <span className="img-field__label">{t('img.photo.name')}</span>
              <input className="img-text" type="text" value={tpl.template} onChange={(e) => void kv.set('img.opt.photo-export', { template: e.target.value }).then(() => setTpl({ template: e.target.value }))} />
            </label>
            {pre && <div className="muted text-2xs mono">{Math.round(c.w * pre.w)} × {Math.round(c.h * pre.h)} px</div>}
          </OptionsPanel>
        )}
        {tab === 'size' && (
          <OptionsPanel title={t('img.photo.tab.size')}>
            <Toggle label={t('img.photo.sizeOn')} checked={st.sizeOn} onChange={(v) => patch({ sizeOn: v, ...(v && !st.w && src ? { w: plan?.w ?? src.w, h: plan?.h ?? src.h } : {}) })} />
            <NumSlider label={t('img.photo.width')} value={st.sizeOn && st.w ? st.w : plan?.w ?? src?.w ?? 0} min={1} max={16384} unit="px" onChange={(v) => patch({ sizeOn: true, w: v, h: st.lock && plan ? Math.max(1, Math.round((v * plan.h) / Math.max(1, plan.w))) : st.h })} />
            <NumSlider label={t('img.photo.height')} value={st.sizeOn && st.h ? st.h : plan?.h ?? src?.h ?? 0} min={1} max={16384} unit="px" onChange={(v) => patch({ sizeOn: true, h: v, w: st.lock && plan ? Math.max(1, Math.round((v * plan.w) / Math.max(1, plan.h))) : st.w })} />
            <Toggle label={t('img.photo.lock')} checked={st.lock} onChange={(v) => patch({ lock: v })} />
            <Seg label={t('img.photo.fit')} options={[{ value: 'contain' as Fit, label: t('img.resize.contain') }, { value: 'cover' as Fit, label: t('img.resize.cover') }, { value: 'stretch' as Fit, label: t('img.resize.stretch') }]} value={st.fit} onChange={(v) => patch({ fit: v })} />
          </OptionsPanel>
        )}
        {tab === 'adjust' && (
          <OptionsPanel title={t('img.photo.tab.adjust')}>
            <NumSlider label={t('img.photo.brightness')} value={st.brightness} min={30} max={180} unit="%" onChange={(v) => patch({ brightness: v })} />
            <NumSlider label={t('img.photo.contrast')} value={st.contrast} min={30} max={180} unit="%" onChange={(v) => patch({ contrast: v })} />
            <NumSlider label={t('img.photo.saturation')} value={st.saturation} min={0} max={220} unit="%" onChange={(v) => patch({ saturation: v })} />
            <NumSlider label={t('img.photo.hue')} value={st.hue} min={-180} max={180} unit="°" onChange={(v) => patch({ hue: v })} />
            <NumSlider label={t('img.photo.temp')} value={st.temp} min={-50} max={50} onChange={(v) => patch({ temp: v })} />
          </OptionsPanel>
        )}
        {tab === 'filter' && (
          <OptionsPanel title={t('img.photo.tab.filter')}>
            <div className="ps-fx" role="group" aria-label={t('img.photo.looks')}>
              {LOOKS.map((l) => (
                <button key={l.id} aria-pressed={st.look === l.id} className={`ps-fx__b ${st.look === l.id ? 'is-on' : ''}`} onClick={() => patch({ look: l.id })}>
                  {l.name}
                </button>
              ))}
            </div>
            <NumSlider label={t('img.photo.blur')} value={st.blur} min={0} max={24} unit="px" onChange={(v) => patch({ blur: v })} />
            <NumSlider label={t('img.photo.vignette')} value={st.vig} min={0} max={80} unit="%" onChange={(v) => patch({ vig: v })} />
            <Toggle label={t('img.photo.sharpen')} checked={st.sharp} onChange={(v) => patch({ sharp: v })} />
            <Btn small kind="accent" onClick={() => void autoEnhance()}>{t('img.photo.auto')}</Btn>
          </OptionsPanel>
        )}
        {tab === 'inspect' && (
          <OptionsPanel title={t('img.photo.tab.inspect')}>
            <Toggle label={t('img.photo.loupe')} checked={loupe} onChange={setLoupe} />
            <Toggle label={t('img.photo.picker')} checked={picker} onChange={setPicker} />
            <Toggle label={t('img.photo.checker')} checked={checker} onChange={setChecker} />
            {hex && (
              <div className="ps-hex">
                <span className="ps-hex__sw" style={{ background: hex }} aria-hidden="true" />
                <span className="mono">{hex}</span>
                <Btn small onClick={() => void ctx.copy(new Blob([hex], { type: 'text/plain' }), hex)}>{t('img.export.copy')}</Btn>
              </div>
            )}
            <div className="muted text-2xs">{item.blob.type === 'image/jpeg' ? t('img.photo.noAlpha') : t('img.photo.mayAlpha')}</div>
          </OptionsPanel>
        )}
        <div className="ps-export">
          <SizeEstimate before={item.blob.size} after={res?.blob?.size ?? null} />
          <div className="cl-export__row">
            <Btn small onClick={() => void doExport('copy')}>{t('img.export.copy')}</Btn>
            <Btn small onClick={() => void doExport('save')}>{t('img.export.save')}</Btn>
            <Btn small kind="accent" disabled={!src} onClick={() => void doExport('download')}>{t('img.export.download')}</Btn>
            {ctx.canShare && <Btn small onClick={() => void doExport('share')}>{t('img.export.share')}</Btn>}
          </div>
        </div>
      </aside>
    </div>
  );
}
