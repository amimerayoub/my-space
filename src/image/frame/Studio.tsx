import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { Btn, NumSlider, OptionsPanel, Seg, SizeEstimate, TextField, Toggle } from '../ui/kit';
import { prepBlob, useToolOpts, type ToolCtx } from '../convert/toolctx';
import { kv } from '@/services/kv';
import { applyTemplate, extForMime } from '../convert/export';
import { decodeFile } from '../engine/decode';
import { formatBytes } from '../engine/limits';
import { DEFAULT_THEME, DRAWERS, frameLayout, gridCells, type FrameTheme, type Layout } from './frames';
import type { DropItem } from '../ui/kit';
import type { FrameKind, ToolDef } from '../engine/registry';

/* ---------------------------------------------------------------------------
   Frame Studio workspace: picks the painter for the sidebar tool, renders a
   live proxy-size preview canvas, and repaints the same composition at full
   resolution for export. All drawing is local canvas 2D — no network, no
   worker round-trip needed (chrome is a few paths + one drawImage).
   ------------------------------------------------------------------------- */

type Opt = Partial<FrameTheme>;

/** one-shot looks per sidebar tool (user edits win afterwards) */
const PRESETS: Record<string, Opt> = {
  'browser-frame': { pad: 56, bg: '#151a26', chrome: '#1e2432' },
  'browser-frame-mac': { pad: 48, bg: '#0f1219', chrome: '#22262f' },
  'window-frame-linux': { pad: 48, bg: '#1b1d23', chrome: '#2a2e38', title: 'Files' },
  'phone-mockup': { pad: 22, bg: '#0d1017', radius: 34 },
  'device-mockup': { pad: 30, bg: '#12151d', radius: 6 },
  'screenshot-frame': { pad: 44, bg: '#0f1219', radius: 10 },
  polaroid: { pad: 26, bg: '#cfcabf', radius: 0, shadow: 22, offsetY: 10 },
  'outer-border': { bg: '#f2f0ea', border: 24, radius: 0 },
  'gradient-border': { bg: '#4f8cff', chrome: '#7b5cff', accent: '#ff7ac0', border: 14, radius: 22 },
  'rounded-corners': { bg: 'transparent', radius: 36 },
  'drop-shadow': { bg: 'transparent', radius: 10, shadow: 28, offsetY: 12 },
  'soft-shadow': { bg: '#eef1f6', radius: 16, shadow: 56, offsetY: 24 },
  'mirror-reflection': { bg: '#0b0d12', radius: 0 },
  'og-image-maker': { textPct: 46, chrome: '#141926', bg: '#0b0f18', accent: '#4f8cff' },
  'twitter-card': { textPct: 44, chrome: '#10141d', bg: '#0a0c12', accent: '#1d9bf0' },
  'youtube-thumbnail': { bg: '#000000', title: '' },
  'collage-grid': { bg: '#0d0f14', cols: 4, gap: 8 },
};

interface Props {
  def: ToolDef;
  item: DropItem;
  items: DropItem[];
  ctx: ToolCtx;
}

const scaleL = (l: Layout, f: number): Layout => ({ w: l.w * f, h: l.h * f, ix: l.ix * f, iy: l.iy * f, iw: l.iw * f, ih: l.ih * f });

async function proxyBitmap(item: DropItem, maxSide: number): Promise<{ bmp: ImageBitmap; w: number; h: number } | null> {
  try {
    const src = await prepBlob(item);
    const d = await decodeFile(src, { maxSide });
    return { bmp: d.bitmap, w: d.bitmap.width, h: d.bitmap.height };
  } catch {
    return null;
  }
}

export default function Studio({ def, item, items, ctx }: Props) {
  const t = useT() as (k: string) => string;
  const kind = def.frame as FrameKind;
  const [theme, setTheme] = useToolOpts<FrameTheme>('frame', DEFAULT_THEME);
  const th = { ...DEFAULT_THEME, ...theme };
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(true);
  const [lastBlob, setLastBlob] = useState<{ size: number } | null>(null);
  const [fmt, setFmt] = useToolOpts<{ fmt: 'png' | 'jpeg' | 'webp'; q: number }>('frame-fmt', { fmt: 'png', q: 90 });
  const [expTpl, setExpTpl] = useToolOpts<{ template: string }>('photo-export', { template: '{name}-framed' });
  // Apply the tool's look once per session, explicitly LAST: the platform
  // may restore app layout around first paint (sidebar collapse → reflow),
  // which can remount the Studio; the guard keeps the look stable then.
  useEffect(() => {
    let on = true;
    void kv.get<{ theme?: FrameTheme; applied?: Record<string, boolean> } | null>('img.frame.theme', null).then((saved) => {
      if (!on) return;
      const seen = saved?.applied ?? {};
      if (seen[def.slug]) {
        if (saved?.theme) setTheme(saved.theme);
        return;
      }
      const p = PRESETS[def.slug];
      if (saved?.theme) setTheme({ ...saved.theme, ...(p ?? {}) });
      else if (p) setTheme(p);
      void kv.set('img.frame.theme', { theme: { ...saved?.theme, ...(p ?? {}) } as FrameTheme, applied: { ...seen, [def.slug]: true } });
    });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.slug]);
  // persist user edits (unthrottled: they follow the control's own changes)
  useEffect(() => {
    void kv.get<{ theme?: FrameTheme; applied?: Record<string, boolean> } | null>('img.frame.theme', null).then((saved) => {
      void kv.set('img.frame.theme', { theme: th, applied: saved?.applied ?? {} });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(th)]);

  const drawTo = useCallback(
    async (target: HTMLCanvasElement, maxSide: number) => {
      const d = await proxyBitmap(item, maxSide);
      if (!d) return null;
      let cells: { bmp: ImageBitmap; w: number; h: number }[] = [];
      if (kind === 'grid') {
        const chosen = items.slice(0, Math.max(2, Math.min(9, th.cols)));
        cells = (await Promise.all(chosen.map(async (it) => (it.id === item.id ? d : await proxyBitmap(it, maxSide))))).filter(Boolean) as typeof cells;
      }
      const primary = kind === 'grid' ? cells[0] : d;
      if (!primary) return null;
      const l0 = frameLayout(kind, primary.w, primary.h, th);
      const f = Math.min(1, maxSide / Math.max(1, l0.w, l0.h));
      const l = scaleL(l0, f);
      target.width = Math.max(1, Math.round(l.w));
      target.height = Math.max(1, Math.round(l.h));
      const x = target.getContext('2d', { alpha: true })!;
      x.clearRect(0, 0, target.width, target.height);
      x.imageSmoothingQuality = 'high';
      const thScaled: FrameTheme = { ...th, pad: th.pad * f, radius: th.radius * f, border: th.border * f, shadow: th.shadow * f, offsetY: th.offsetY * f, gap: th.gap * f };
      if (kind === 'grid') {
        const cs = gridCells(l, cells.length, thScaled.gap);
        cs.forEach((cell, i) => {
          const c = cells[i];
          if (!c) return;
          const s = Math.max(cell.w / c.w, cell.h / c.h);
          x.save();
          x.beginPath();
          x.rect(cell.x, cell.y, cell.w, cell.h);
          x.clip();
          x.drawImage(c.bmp, (c.w - cell.w / s) / 2, (c.h - cell.h / s) / 2, cell.w / s, cell.h / s, cell.x, cell.y, cell.w, cell.h);
          x.restore();
        });
        // background under cells
        if (th.bg !== 'transparent') {
          x.globalCompositeOperation = 'destination-over';
          x.fillStyle = th.bg;
          x.fillRect(0, 0, target.width, target.height);
          x.globalCompositeOperation = 'source-over';
        }
      } else {
        DRAWERS[kind]({ ctx: x, canvas: target, layout: l, theme: thScaled, img: d.bmp, sw: d.w, sh: d.h });
      }
      d.bmp.close();
      cells.forEach((c) => c && c !== d && c !== primary && c.bmp.close());
      setDims({ w: target.width, h: target.height });
      return target;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [item, kind, JSON.stringify(th), items],
  );

  // preview repaint
  useEffect(() => {
    let on = true;
    setBusy(true);
    const cv = canvasEl.current;
    if (!cv) return;
    void drawTo(cv, 1100).then(() => on && setBusy(false));
    return () => {
      on = false;
    };
  }, [drawTo]);

  const exportFull = async (): Promise<Blob | null> => {
    const cv = document.createElement('canvas');
    const r = await drawTo(cv, 8192);
    if (!r) return null;
    const mime = fmt.fmt === 'png' ? 'image/png' : fmt.fmt === 'webp' ? 'image/webp' : 'image/jpeg';
    return new Promise((resolve) => r.toBlob((b) => resolve(b), mime, fmt.fmt === 'png' ? undefined : fmt.q / 100));
  };

  const doExport = async (mode: 'download' | 'copy' | 'save' | 'share') => {
    setBusy(true);
    try {
      const blob = (await exportFull()) ?? (await canvasToBlobFallback(canvasEl.current));
      if (!blob) throw new Error('canvas encode failed');
      const name = applyTemplate(expTpl.template, item, dims?.w ?? 0, dims?.h ?? 0, extForMime(blob.type));
      setLastBlob({ size: blob.size });
      if (mode === 'download') ctx.download(blob, name);
      else if (mode === 'copy') await ctx.copy(blob, name);
      else if (mode === 'save') await ctx.save(blob, name);
      else await ctx.share(blob, name);
    } catch (e) {
      ctx.notify({ title: 'Frame export failed', body: e instanceof Error ? e.message : undefined, kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const isSocial = kind === 'og' || kind === 'card' || kind === 'thumb';
  const isChrome = kind === 'browser' || kind === 'mac' || kind === 'linux';
  const needsAlpha = th.bg === 'transparent';

  return (
    <div className="fs">
      <div className="fs-stage" aria-label={t('img.fs.stage')}>
        <canvas ref={canvasEl} className="fs-canvas" />
        {busy && <div className="ps-busy">{t('img.preview.busy')}</div>}
      </div>
      <aside className="fs__panel">
        <OptionsPanel title={t('img.fs.look')}>
          <Toggle label={t('img.fs.transparent')} checked={needsAlpha} onChange={(v) => setTheme({ bg: v ? 'transparent' : '#10141d' })} />
          {!needsAlpha && <ColorField label={t('img.fs.bg')} value={th.bg} onChange={(v) => setTheme({ bg: v })} title={t('img.fs.bg')} />}
          {(isChrome || isSocial || kind === 'phone' || kind === 'laptop' || kind === 'gradient' || kind === 'screenshot') && (
            <ColorField label={t('img.fs.chrome')} value={th.chrome} onChange={(v) => setTheme({ chrome: v })} title={t('img.fs.chrome')} />
          )}
          {(isSocial || kind === 'gradient' || kind === 'screenshot') && (
            <ColorField label={t('img.fs.accent')} value={th.accent} onChange={(v) => setTheme({ accent: v })} title={t('img.fs.accent')} />
          )}
          {!isSocial && <NumSlider label={t('img.fs.pad')} value={th.pad} min={0} max={160} unit="px" onChange={(v) => setTheme({ pad: v })} />}
          {kind !== 'polaroid' && kind !== 'border' && <NumSlider label={t('img.fs.radius')} value={th.radius} min={0} max={120} unit="px" onChange={(v) => setTheme({ radius: v })} />}
        </OptionsPanel>

        {(kind === 'border' || kind === 'gradient') && <OptionsPanel title={t('img.fs.border')}><NumSlider label={t('img.fs.width')} value={th.border} min={2} max={160} unit="px" onChange={(v) => setTheme({ border: v })} /></OptionsPanel>}

        {(kind === 'shadow' || kind === 'mirror' || isChrome || kind === 'phone' || kind === 'laptop' || kind === 'polaroid') && (
          <OptionsPanel title={t('img.fs.shadow')}>
            <NumSlider label={t('img.fs.blur')} value={th.shadow} min={0} max={120} unit="px" onChange={(v) => setTheme({ shadow: v })} />
            <NumSlider label={t('img.fs.drop')} value={th.offsetY} min={0} max={80} unit="px" onChange={(v) => setTheme({ offsetY: v })} />
          </OptionsPanel>
        )}

        {(isChrome || kind === 'screenshot') && (
          <OptionsPanel title={t('img.fs.chromeText')}>
            <TextField label={kind === 'screenshot' ? t('img.fs.url') : t('img.fs.title')} value={kind === 'screenshot' ? th.url : th.title} onChange={(v) => setTheme(kind === 'screenshot' ? { url: v } : { title: v })} />
            {isChrome && <TextField label={t('img.fs.url')} value={th.url} onChange={(v) => setTheme({ url: v })} />}
          </OptionsPanel>
        )}

        {kind === 'polaroid' && <OptionsPanel title={t('img.fs.polaroid')}><TextField label={t('img.fs.caption')} value={th.caption} onChange={(v) => setTheme({ caption: v })} /></OptionsPanel>}

        {isSocial && (
          <OptionsPanel title={t('img.fs.text')}>
            <TextField label={t('img.fs.title')} value={th.title} onChange={(v) => setTheme({ title: v })} />
            {kind !== 'thumb' && <TextField label={t('img.fs.subtitle')} value={th.subtitle} onChange={(v) => setTheme({ subtitle: v })} />}
            {kind !== 'thumb' && <TextField label={t('img.fs.badge')} value={th.badge} onChange={(v) => setTheme({ badge: v })} />}
            {kind !== 'thumb' && <NumSlider label={t('img.fs.textZone')} value={th.textPct} min={30} max={60} unit="%" onChange={(v) => setTheme({ textPct: v })} />}
          </OptionsPanel>
        )}

        {kind === 'grid' && (
          <OptionsPanel title={t('img.fs.collage')}>
            <NumSlider label={t('img.fs.cells')} value={th.cols} min={2} max={9} onChange={(v) => setTheme({ cols: v })} />
            <NumSlider label={t('img.fs.gap')} value={th.gap} min={0} max={64} unit="px" onChange={(v) => setTheme({ gap: v })} />
            <div className="muted text-2xs">{t('img.fs.needed').replace('{0}', String(Math.max(2, Math.min(9, th.cols))))}</div>
          </OptionsPanel>
        )}

        <OptionsPanel title={t('img.photo.export')}>
          <Seg
            label={t('img.fs.format')}
            options={[
              { value: 'png', label: 'PNG' },
              { value: 'webp', label: 'WebP' },
              { value: 'jpeg', label: 'JPG' },
            ]}
            value={fmt.fmt}
            onChange={(v) => setFmt({ ...fmt, fmt: v as 'png' | 'jpeg' | 'webp' })}
          />
          {fmt.fmt !== 'png' && <NumSlider label="Q" value={fmt.q} min={40} max={98} onChange={(v) => setFmt({ q: v })} unit="%" />}
          <TextField label={t('img.photo.name')} value={expTpl.template} onChange={(v) => setExpTpl({ template: v })} mono />
          <SizeEstimate before={item.blob.size} after={lastBlob?.size ?? null} />
          <div className="cl-export__row">
            <Btn small onClick={() => void doExport('copy')}>{t('img.export.copy')}</Btn>
            <Btn small onClick={() => void doExport('save')}>{t('img.export.save')}</Btn>
            <Btn small kind="accent" disabled={busy || !dims} onClick={() => void doExport('download')}>{t('img.export.download')}</Btn>
            {ctx.canShare && <Btn small onClick={() => void doExport('share')}>{t('img.export.share')}</Btn>}
          </div>
          {dims && (
            <div className="muted text-2xs mono">
              {dims.w} × {dims.h}px{lastBlob ? ` · ${formatBytes(lastBlob.size)}` : ''}
            </div>
          )}
        </OptionsPanel>
      </aside>
    </div>
  );
}

function ColorField({ label, value, onChange, title }: { label: string; value: string; onChange: (v: string) => void; title: string }) {
  return (
    <label className="img-field">
      <span className="img-field__label">{label}</span>
      <span className="fs-color">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#10141d'} onChange={(e) => onChange(e.target.value)} aria-label={title} />
        <span className="mono text-2xs">{value}</span>
      </span>
    </label>
  );
}

/** png fallback straight from the preview canvas if the full repaint fails */
function canvasToBlobFallback(cv: HTMLCanvasElement | null): Promise<Blob> | null {
  if (!cv) return null;
  return new Promise((resolve) => cv.toBlob((b) => resolve(b ?? new Blob()), 'image/png'));
}
