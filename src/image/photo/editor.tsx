import { useEffect, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { Btn, ColorField, NumSlider, OptionsPanel, Seg, SizeEstimate, TextField, Toggle } from '../ui/kit';
import { Icon } from '@/components/Icon';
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
  extra: Op[]; // non-destructive FX chips from the Effects tab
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
  extra: [],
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
  curves: { extra: [{ op: 'tone', shadow: -14, high: 12 }] },
  levels: { extra: [{ op: 'tone', blk: 8, wht: 6 }] },
  gamma: { extra: [{ op: 'tone', gamma: 1.25 }] },
  'hdr-effect': { extra: [{ op: 'tone', shadow: 28, high: -16, gamma: 1.05 }, { op: 'sharpen', amount: 0.35 }] },
  colorize: { extra: [{ op: 'duotone', dark: '#1c2a5e', light: '#f2b632', mix: 88 }] },
  'film-grain': { extra: [{ op: 'filmgrain', amount: 38 }] },
  bokeh: { extra: [{ op: 'blurbokeh', radius: 26, focus: 0.32 }] },
  'skin-smooth': { extra: [{ op: 'skin', amount: 60 }] },
  perspective: { extra: [{ op: 'warp', skew: 12 }] },
  redeye: { extra: [{ op: 'redeye' }] },
  'watermark-stamp': { extra: [{ op: 'watermark', text: '© your name', pos: 9, scale: 5, opacity: 55 }] },
  'tiled-watermark': { extra: [{ op: 'watermark', text: 'CONFIDENTIAL', tile: true, scale: 6, opacity: 16 }] },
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
  for (const o of s.extra) p.ops.push(o);
  if (s.sizeOn && s.w > 0 && s.h > 0 && (p.w !== s.w || p.h !== s.h)) {
    p.ops.push({ op: 'resize', w: clamp(Math.round(s.w), 1, 16384), h: clamp(Math.round(s.h), 1, 16384), fit: s.fit });
    p.w = clamp(Math.round(s.w), 1, 16384);
    p.h = clamp(Math.round(s.h), 1, 16384);
  }
  if (s.sharp) p.ops.push({ op: 'sharpen', amount: 0.6 });
  return p;
}

const TAB_KEYS: EditorTab[] = ['crop', 'size', 'adjust', 'filter', 'fx', 'inspect'];

export default function Editor({ def, item, ctx, siblings = [] }: { def: ToolDef; item: DropItem; ctx: ToolCtx; siblings?: { name: string; url: string }[] }) {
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
          <Btn small title={t('img.photo.undo')} disabled={!undoDepth && !undoStack.current.length} onClick={() => swap(undoStack, redoStack)}><Icon name="undo" size={14} /></Btn>
          <Btn small title={t('img.photo.redo')} disabled={!redoDepth && !redoStack.current.length} onClick={() => swap(redoStack, undoStack)}><Icon name="redo" size={14} /></Btn>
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
        {tab === 'fx' && <FxPanel st={st} patch={patch} t={t} />}
        {tab === 'inspect' && def.analyze === 'ruler' && (
          <OptionsPanel title={t('img.fx.analyze')}>
            <div className="muted text-2xs">{t('img.fx.analyze.rulerhint')}</div>
          </OptionsPanel>
        )}
        {tab === 'inspect' && def.analyze === 'ruler' && <RulerOverlay url={item.url} imgEl={imgEl} />}
        {tab === 'inspect' && def.analyze && def.analyze !== 'ruler' && <AnalyzeView kind={def.analyze} url={item.url} name={item.name} siblings={siblings} />}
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

/* ------------------------------------------------ FX chips + analyzers ---- */

const FX_NUMBER = (o: Op, k: string, def = 0): number => (o as unknown as Record<string, number>)[k] ?? def;

const FX_CHIPS: { id: Op['op']; name: string; make: () => Op }[] = [
  { id: 'tone', name: 'Tone / curves', make: () => ({ op: 'tone', blk: 0, wht: 0, gamma: 1, shadow: 0, high: 0 }) },
  { id: 'duotone', name: 'Duotone', make: () => ({ op: 'duotone', dark: '#1c2a5e', light: '#f2b632', mix: 88 }) },
  { id: 'watermark', name: 'Watermark', make: () => ({ op: 'watermark', text: '\u00a9 your name', pos: 9, scale: 5, opacity: 55 }) },
  { id: 'pixelate', name: 'Pixelate', make: () => ({ op: 'pixelate', size: 14 }) },
  { id: 'filmgrain', name: 'Film grain', make: () => ({ op: 'filmgrain', amount: 38 }) },
  { id: 'blurbokeh', name: 'Bokeh focus', make: () => ({ op: 'blurbokeh', radius: 26, focus: 0.32 }) },
  { id: 'skin', name: 'Skin smooth', make: () => ({ op: 'skin', amount: 60 }) },
  { id: 'warp', name: 'Perspective', make: () => ({ op: 'warp', skew: 12 }) },
  { id: 'redeye', name: 'Red-eye', make: () => ({ op: 'redeye' }) },
];

function FxPanel({ st, patch, t }: { st: PhotoState; patch: (p: Partial<PhotoState>) => void; t: (k: string) => string }) {
  const idxOf = (k: Op['op']) => st.extra.findIndex((o) => o.op === k && !(k === 'watermark' && o.op === 'watermark' && false));
  const setAt = (i: number, op: Op) => patch({ extra: st.extra.map((o, j) => (j === i ? op : o)) });
  const rm = (k: Op['op']) => patch({ extra: st.extra.filter((o) => o.op !== k) });
  const toggle = (c: (typeof FX_CHIPS)[number]) => {
    const i = idxOf(c.id);
    if (i > -1) rm(c.id);
    else patch({ extra: [...st.extra, c.make()] });
  };
  const ti = idxOf('tone');
  const di = idxOf('duotone');
  const wi = idxOf('watermark');
  const pi = idxOf('pixelate');
  const gi = idxOf('filmgrain');
  const bi = idxOf('blurbokeh');
  const si = idxOf('skin');
  const piw = idxOf('warp');
  const num = (i: number, k: string, def = 0) => (i > -1 ? FX_NUMBER(st.extra[i], k, def) : def);
  return (
    <OptionsPanel title={t('img.photo.tab.fx')}>
      <div className="ps-fx" role="group" aria-label={t('img.photo.tab.fx')}>
        {FX_CHIPS.map((c) => (
          <button key={c.id} className={`ps-fx__b ${idxOf(c.id) > -1 ? 'is-on' : ''}`} onClick={() => toggle(c)} aria-pressed={idxOf(c.id) > -1}>
            {c.name}
          </button>
        ))}
      </div>
      {ti > -1 && (
        <>
          <NumSlider label="Black point" value={num(ti, 'blk')} min={0} max={40} unit="%" onChange={(v) => setAt(ti, { ...st.extra[ti], blk: v } as Op)} />
          <NumSlider label="White point" value={num(ti, 'wht')} min={0} max={40} unit="%" onChange={(v) => setAt(ti, { ...st.extra[ti], wht: v } as Op)} />
          <NumSlider label="Gamma" value={Math.round(num(ti, 'gamma', 1) * 100)} min={30} max={300} unit="" onChange={(v) => setAt(ti, { ...st.extra[ti], gamma: v / 100 } as Op)} />
          <NumSlider label="Shadows" value={num(ti, 'shadow')} min={-50} max={50} onChange={(v) => setAt(ti, { ...st.extra[ti], shadow: v } as Op)} />
          <NumSlider label="Highlights" value={num(ti, 'high')} min={-50} max={50} onChange={(v) => setAt(ti, { ...st.extra[ti], high: v } as Op)} />
        </>
      )}
      {di > -1 && (
        <>
          <ColorField label="Shadows" value={String((st.extra[di] as unknown as { dark: string }).dark)} onChange={(v) => setAt(di, { ...st.extra[di], dark: v } as Op)} title="Shadow color" />
          <ColorField label="Highlights" value={String((st.extra[di] as unknown as { light: string }).light)} onChange={(v) => setAt(di, { ...st.extra[di], light: v } as Op)} title="Highlight color" />
          <NumSlider label="Mix" value={num(di, 'mix', 100)} min={0} max={100} unit="%" onChange={(v) => setAt(di, { ...st.extra[di], mix: v } as Op)} />
        </>
      )}
      {wi > -1 && (
        <>
          <TextField label="Text" value={String((st.extra[wi] as unknown as { text: string }).text)} onChange={(v) => setAt(wi, { ...st.extra[wi], text: v } as Op)} />
          <NumSlider label="Size" value={num(wi, 'scale', 6)} min={1} max={20} unit="%" onChange={(v) => setAt(wi, { ...st.extra[wi], scale: v } as Op)} />
          <NumSlider label="Opacity" value={num(wi, 'opacity', 55)} min={3} max={100} unit="%" onChange={(v) => setAt(wi, { ...st.extra[wi], opacity: v } as Op)} />
          <NumSlider label="Position (1–9 grid)" value={num(wi, 'pos', 9)} min={1} max={9} onChange={(v) => setAt(wi, { ...st.extra[wi], pos: v } as Op)} />
          <Toggle label="Tiled" checked={Boolean((st.extra[wi] as unknown as { tile?: boolean }).tile)} onChange={(v) => setAt(wi, { ...st.extra[wi], tile: v } as Op)} />
        </>
      )}
      {pi > -1 && <NumSlider label="Block size" value={num(pi, 'size', 14)} min={2} max={80} unit="px" onChange={(v) => setAt(pi, { ...st.extra[pi], size: v } as Op)} />}
      {gi > -1 && <NumSlider label="Amount" value={num(gi, 'amount', 38)} min={0} max={100} onChange={(v) => setAt(gi, { ...st.extra[gi], amount: v } as Op)} />}
      {bi > -1 && (
        <>
          <NumSlider label="Blur radius" value={num(bi, 'radius', 26)} min={4} max={80} unit="px" onChange={(v) => setAt(bi, { ...st.extra[bi], radius: v } as Op)} />
          <NumSlider label="Focus area" value={Math.round(num(bi, 'focus', 0.32) * 100)} min={5} max={90} unit="%" onChange={(v) => setAt(bi, { ...st.extra[bi], focus: v / 100 } as Op)} />
        </>
      )}
      {si > -1 && <NumSlider label="Smoothing" value={num(si, 'amount', 60)} min={0} max={100} onChange={(v) => setAt(si, { ...st.extra[si], amount: v } as Op)} />}
      {piw > -1 && <NumSlider label="Skew" value={num(piw, 'skew', 12)} min={0} max={40} onChange={(v) => setAt(piw, { ...st.extra[piw], skew: v } as Op)} />}
    </OptionsPanel>
  );
}

/** Main-thread sample for analyzer cards (kept small; analysis is cheap). */
async function analyzeSample(url: string, max = 460): Promise<ImageData | null> {
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const f = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
    const c = new OffscreenCanvas(Math.max(1, Math.round(im.naturalWidth * f)), Math.max(1, Math.round(im.naturalHeight * f)));
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(im, 0, 0, c.width, c.height);
    return x.getImageData(0, 0, c.width, c.height);
  } catch {
    return null;
  }
}

function gray(id: ImageData): Float32Array {
  const g = new Float32Array(id.width * id.height);
  for (let i = 0, j = 0; i < id.data.length; i += 4, j++) g[j] = 0.299 * id.data[i] + 0.587 * id.data[i + 1] + 0.114 * id.data[i + 2];
  return g;
}
function laplacianVar(id: ImageData): number {
  const { width: w, height: h } = id;
  const g = gray(id);
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      sum += v;
      sum2 += v * v;
      n++;
    }
  }
  return n ? sum2 / n - (sum / n) ** 2 : 0;
}
function noiseSigma(id: ImageData): number {
  const { width: w, height: h } = id;
  const g = gray(id);
  let acc = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const d = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; // same kernel, |.| estimates sigma up to a constant
      acc += Math.abs(d);
      n++;
    }
  }
  return n ? (acc / n) * 1.4826 : 0; // MAD-to-sigma factor
}
function dHash(id: ImageData): bigint {
  const g = gray(id);
  const { width: w } = id;
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const sx = Math.round(((x + 0.5) * w) / 9);
      const sy = Math.round(((y + 0.5) * id.height) / 9);
      const a = g[sy * w + sx];
      const b = g[sy * w + sx + Math.max(1, Math.round(w / 9))];
      bits = (bits << 1n) | (a > b ? 1n : 0n);
    }
  }
  return bits;
}
const hamming = (a: bigint, b: bigint) => {
  let x = a ^ b;
  let c = 0;
  while (x) {
    x &= x - 1n;
    c++;
  }
  return c;
};

function AnalyzeView({ kind, url, name, siblings }: { kind: 'blur' | 'noise' | 'dupes' | 'contrast' | 'ruler'; url: string; name: string; siblings: { name: string; url: string }[] }) {
  const t = useT() as (k: string) => string;
  const [rows, setRows] = useState<{ k: string; v: string }[] | null>(null);
  useEffect(() => {
    let on = true;
    setRows(null);
    void (async () => {
      const id = await analyzeSample(url);
      if (!id || !on) return;
      const out: { k: string; v: string }[] = [];
      if (kind === 'blur') {
        const v = laplacianVar(id);
        out.push({ k: 'Laplacian variance', v: v.toFixed(1) });
        out.push({ k: 'Verdict', v: v < 35 ? t('img.fx.analyze.soft') : v < 120 ? t('img.fx.analyze.ok') : t('img.fx.analyze.sharp') });
      } else if (kind === 'noise') {
        const s = noiseSigma(id);
        out.push({ k: 'Noise σ (proxy)', v: s.toFixed(1) });
        out.push({ k: 'Level', v: s < 3 ? 'clean' : s < 8 ? 'mild' : s < 16 ? 'visible' : 'heavy' });
      } else if (kind === 'contrast') {
        const g = gray(id);
        let sum = 0;
        for (const x of g) sum += x;
        const avg = sum / Math.max(1, g.length);
        const ratio = (l: number) => (Math.max(l, 10) + 5) / (Math.min(l, 10) + 5);
        const lum = (avg / 255) ** 2.2;
        out.push({ k: 'Mean luminance', v: (avg / 255).toFixed(2) });
        out.push({ k: 'White text contrast', v: `${ratio(Math.max(lum, 0.001)).toFixed(2)}:1` });
        out.push({ k: 'Black text contrast', v: `${ratio(Math.max(1, lum)).toFixed(2)}:1` });
        out.push({ k: 'Best overlay', v: lum > 0.42 ? t('img.fx.analyze.black') : t('img.fx.analyze.white') });
      } else if (kind === 'dupes') {
        const mine = dHash(id);
        const near: { name: string; d: number }[] = [];
        for (const sib of siblings.slice(0, 11)) {
          const sid = await analyzeSample(sib.url);
          if (!sid) continue;
          near.push({ name: sib.name, d: hamming(mine, dHash(sid)) });
        }
        near.sort((a, b) => a.d - b.d);
        out.push({ k: t('img.fx.analyze.closestdist'), v: near.length ? `${near[0].name} · ${near[0].d}/64` : '—' });
        for (const n0 of near.slice(0, 3)) out.push({ k: n0.name, v: `${n0.d}/64 ${n0.d <= 6 ? '≈ duplicate' : n0.d <= 12 ? 'similar' : 'different'}` });
      } else if (kind === 'ruler') {
        out.push({ k: t('img.fx.analyze.rulerhint'), v: '' });
      }
      if (on) setRows(out);
    })();
    return () => {
      on = false;
    };
  }, [kind, url, siblings, name, t]);
  if (kind === 'ruler') return null;
  return (
    <OptionsPanel title={t('img.fx.analyze')}>
      {!rows && <div className="muted text-2xs">{t('img.fx.analyze.wait')}</div>}
      {rows?.map((r) => (
        <div key={r.k} className="img-kv-row">
          <span className="muted">{r.k}</span>
          <span className="mono">{r.v}</span>
        </div>
      ))}
    </OptionsPanel>
  );
}

function RulerOverlay({ url, imgEl }: { url: string; imgEl: React.RefObject<HTMLImageElement | null> }) {
  const [pts, setPts] = useState<{ x: number; y: number }[]>([]);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    let on = true;
    void (async () => {
      const im = new Image();
      im.src = url;
      await im.decode().catch(() => null);
      if (on) setDims({ w: im.naturalWidth, h: im.naturalHeight });
    })();
    return () => {
      on = false;
    };
  }, [url]);
  const add = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const el = imgEl.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / Math.max(1, r.width)) * 100;
    const y = ((ev.clientY - r.top) / Math.max(1, r.height)) * 100;
    setPts((p) => (p.length >= 2 ? [{ x, y }] : [...p, { x, y }]));
  };
  let measure = '';
  if (pts.length === 2 && dims) {
    const dx = ((pts[1].x - pts[0].x) / 100) * dims.w;
    const dy = ((pts[1].y - pts[0].y) / 100) * dims.h;
    measure = `${Math.round(Math.hypot(dx, dy))} px · ${Math.round((Math.atan2(dy, dx) * 180) / Math.PI)}°`;
    measure += `
image ${dims.w}×${dims.h}`;
  }
  return (
    <div className="ps-ruler" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <canvas
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'auto', cursor: 'crosshair' }}
        onPointerDown={add}
        ref={(cv) => {
          if (!cv) return;
          const r = cv.getBoundingClientRect();
          cv.width = Math.max(1, Math.round(r.width));
          cv.height = Math.max(1, Math.round(r.height));
          const x = cv.getContext('2d')!;
          x.clearRect(0, 0, cv.width, cv.height);
          if (pts.length) {
            x.strokeStyle = '#7dd3fc';
            x.fillStyle = '#7dd3fc';
            x.lineWidth = 1.5;
            x.setLineDash([5, 4]);
            const px = pts.map((p) => [(p.x / 100) * cv.width, (p.y / 100) * cv.height] as const);
            if (px.length === 2) {
              x.beginPath();
              x.moveTo(px[0][0], px[0][1]);
              x.lineTo(px[1][0], px[1][1]);
              x.stroke();
            }
            for (const p of px) {
              x.beginPath();
              x.arc(p[0], p[1], 3.5, 0, 7);
              x.fill();
            }
          }
        }}
      />
      {measure && <div className="ps-ruler__val mono" style={{ position: 'absolute', left: 8, bottom: 8, background: 'rgba(0,0,0,0.55)', padding: '2px 6px', borderRadius: 4, color: '#e2e8f0', fontSize: 11, whiteSpace: 'pre' }}>{measure}</div>}
      <button className="img-btn img-btn--sm" style={{ position: 'absolute', right: 8, top: 8 }} onClick={() => setPts([])}>
        Clear
      </button>
    </div>
  );
}

export { };