import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import type { ToolDef } from '../engine/registry';
import type { EncodeSpec, Op } from '../engine/types';
import { searchTargetSize } from '../engine/encode';
import { readMetadata, stripMetadata, type MetaReport } from '../engine/metadata';
import { sniffFormat } from '../engine/decode';
import { probeSize } from '../engine/probe';
import { formatBytes } from '../engine/limits';
import { BeforeAfter, NumSlider, OptionsPanel, Seg, SizeEstimate, TextField, Toggle, type DropItem } from '../ui/kit';
import { ExportRow } from './ExportRow';
import type { ToolCtx } from './toolctx';
import { prepBlob, useToolOpts } from './toolctx';

/* ---------------------------------------------------------------------------
   Single-image Convert Lab tools. Every tool is a stateless mapping
   (options in, blob out) — selecting another tool keeps the loaded images.
   Previews run through the worker pool at proxy size with latest-wins
   cancellation; exports run on the full image.
   ------------------------------------------------------------------------- */

const PREVIEW = 2048;

interface PreviewState {
  url: string | null;
  blob: Blob | null;
  bytes: number | null;
  w: number;
  h: number;
  busy: boolean;
  error: string | null;
}

export function usePreview(ctx: ToolCtx, key: string, item: DropItem | null, ops: Op[], encode: EncodeSpec, deps: unknown[] = []) {
  const [st, setSt] = useState<PreviewState>({ url: null, blob: null, bytes: null, w: 0, h: 0, busy: false, error: null });
  const urlRef = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!item) {
      setSt({ url: null, blob: null, bytes: null, w: 0, h: 0, busy: false, error: null });
      return;
    }
    setSt((s) => ({ ...s, busy: true, error: null }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void (async () => {
        try {
          const blob = await prepBlob(item);
          const r = await ctx.pipeline.run(key, blob, ops, encode, ctx.lowResource ? 1280 : PREVIEW);
          if (r.error === 'cancelled') return;
          if (urlRef.current) URL.revokeObjectURL(urlRef.current);
          if (r.ok && r.blob) {
            urlRef.current = URL.createObjectURL(r.blob);
            setSt({ url: urlRef.current, blob: r.blob, bytes: r.blob.size, w: r.w ?? 0, h: r.h ?? 0, busy: false, error: null });
          } else setSt((s) => ({ ...s, busy: false, error: r.error ?? 'failed' }));
        } catch (e) {
          setSt((s) => ({ ...s, busy: false, error: (e as Error).message }));
        }
      })();
    }, 80);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, ...deps, ctx.lowResource]);
  useEffect(() => () => void (urlRef.current && URL.revokeObjectURL(urlRef.current)), []);
  return st;
}

function PreviewPane({ st, item, busyLabel }: { st: PreviewState; item: DropItem; busyLabel: string }) {
  return (
    <div className="cl-preview">
      {st.error ? <div className="cl-error">{st.error}</div> : null}
      {st.url ? <BeforeAfter beforeUrl={item.url} afterUrl={st.url} alt={item.name} /> : <img className="cl-preview__plain" src={item.url} alt={item.name} decoding="async" />}
      {st.busy && <span className="cl-busy">{busyLabel}</span>}
    </div>
  );
}

/* ------------------------------------------------------------- Converter */

type ConvOpts = { format: EncodeSpec['format']; quality: number; background: string; strip: boolean };

export function ConverterView({ def, item, ctx }: { def: ToolDef; item: DropItem; ctx: ToolCtx }) {
  const t = useT();
  const locked = def.preset?.target;
  const [o, set] = useToolOpts<ConvOpts>(def.slug, { format: 'webp', quality: 0.85, background: '#ffffff', strip: true });
  const format = locked ?? o.format;
  const ops = useMemo<Op[]>(() => (format === 'jpeg' || format === 'bmp' ? [{ op: 'flatten', color: o.background }] : []), [format, o.background]);
  const encode: EncodeSpec = { format, quality: o.quality, background: o.background };
  const pv = usePreview(ctx, `conv:${item.id}`, item, ops, encode, [format, o.quality, o.background, o.strip]);

  return (
    <>
      <PreviewPane st={pv} item={item} busyLabel={t('img.preview.busy')} />
      <OptionsPanel title={def.name}>
        {!locked && (
          <Seg label={t('img.convert.to')} value={o.format} onChange={(v) => set({ format: v })} options={[{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPG' }, { value: 'webp', label: 'WebP' }, { value: 'avif', label: 'AVIF' }, { value: 'bmp', label: 'BMP' }]} />
        )}
        {format !== 'png' && format !== 'bmp' && format !== 'ico' && <NumSlider label={t('img.convert.quality')} value={Math.round(o.quality * 100)} min={5} max={98} onChange={(v) => set({ quality: v / 100 })} unit="%" />}
        {(format === 'jpeg' || format === 'bmp') && <TextField label={t('img.convert.flatten')} value={o.background} onChange={(v) => set({ background: v })} mono />}
        <Toggle label={t('img.export.stripped')} checked={o.strip} onChange={(v) => set({ strip: v })} />
        <SizeEstimate before={item.bytes} after={pv.bytes} />
        <ExportRow ctx={ctx} blob={pv.blob} item={item} w={pv.w} h={pv.h} mime={`image/${format === 'jpeg' ? 'jpeg' : format}`} />
      </OptionsPanel>
    </>
  );
}

/* ------------------------------------------------------------- Compressor */

type CompOpts = { format: 'webp' | 'jpeg' | 'png'; quality: number; targetOn: boolean; targetKb: number; strip: boolean };

export function CompressorView({ def, item, ctx }: { def: ToolDef; item: DropItem; ctx: ToolCtx }) {
  const t = useT();
  const [o, set] = useToolOpts<CompOpts>(def.slug, { format: 'webp', quality: 0.8, targetOn: false, targetKb: 200, strip: true });
  const [targetBlob, setTarget] = useState<{ blob: Blob; url: string; q: number } | null>(null);
  const effectRun = useRef(0);
  const encode: EncodeSpec = { format: o.format, quality: o.quality, background: '#ffffff' };
  const pv = usePreview(ctx, `comp:${item.id}`, item, o.format === 'jpeg' ? [{ op: 'flatten', color: '#ffffff' } as Op] : [], encode, [o.format, o.quality, o.targetOn]);

  // Target-size mode: binary-search full-size exports (can't be proxied).
  useEffect(() => {
    let on = true;
    if (!o.targetOn || !item) {
      setTarget(null);
      return;
    }
    const runId = ++effectRun.current;
    void (async () => {
      const { pipeline } = ctx;
      try {
        const src = await prepBlob(item);
        // unique key per effect run: no cross-run cancellation, stale runs
        // simply get their results ignored via `on`.
        const r = await searchTargetSize(async (q) => {
          const res = await pipeline.run(`target:${item.id}:${runId}`, src, o.format === 'jpeg' ? [{ op: 'flatten', color: '#ffffff' }] : [], { format: o.format, quality: q }, 0);
          if (!res.ok || !res.blob) throw new Error(res.error ?? 'encode failed');
          return res.blob;
        }, o.targetKb * 1024);
        if (on) setTarget({ blob: r.blob, url: URL.createObjectURL(r.blob), q: r.quality });
      } catch {
        if (on) ctx.notify({ title: 'Target size failed', body: 'The encoder could not reach that size. Try a larger target or another format.', kind: 'error' });
      }
    })();
    return () => {
      on = false;
      setTarget((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return null;
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.targetOn, o.targetKb, o.format, item?.id]);

  const shown = o.targetOn && targetBlob ? { url: targetBlob.url, blob: targetBlob.blob, bytes: targetBlob.blob.size, w: 0, h: 0, busy: false, error: null } : pv;
  return (
    <>
      <PreviewPane st={shown} item={item} busyLabel={t('img.preview.busy')} />
      <OptionsPanel title={def.name}>
        <Seg label={t('img.convert.to')} value={o.format} onChange={(v) => set({ format: v })} options={[{ value: 'webp', label: 'WebP' }, { value: 'jpeg', label: 'JPG' }, { value: 'png', label: 'PNG' }]} />
        {!o.targetOn && <NumSlider label={t('img.compress.q')} value={Math.round(o.quality * 100)} min={5} max={98} onChange={(v) => set({ quality: v / 100 })} unit="%" />}
        <Toggle label={t('img.compress.target')} checked={o.targetOn} onChange={(v) => set({ targetOn: v })} />
        {o.targetOn && <NumSlider label={t('img.compress.target')} value={o.targetKb} min={5} max={20000} step={5} unit="KB" onChange={(v) => set({ targetKb: v })} />}
        <Toggle label={t('img.export.stripped')} checked={o.strip} onChange={(v) => set({ strip: v })} />
        <SizeEstimate before={item.bytes} after={shown.bytes} />
        <ExportRow ctx={ctx} blob={shown.blob ?? null} item={item} w={shown.w} h={shown.h} mime={`image/${o.format}`} />
      </OptionsPanel>
    </>
  );
}

/* -------------------------------------------------------------- Optimizer */

type OptOpts = { preset: 'webp' | 'websafe' | 'png'; strip: boolean };

export function OptimizerView({ def, item, ctx }: { def: ToolDef; item: DropItem; ctx: ToolCtx }) {
  const t = useT();
  const [o, set] = useToolOpts<OptOpts>(def.slug, { preset: 'webp', strip: true });
  const spec = useMemo(() => {
    if (o.preset === 'webp') return { encode: { format: 'webp' as const, quality: 0.8 }, ops: [] as Op[] };
    if (o.preset === 'websafe') return { encode: { format: 'jpeg' as const, quality: 0.85 }, ops: [{ op: 'resize', w: 1920, h: 1920, fit: 'contain' as const, sharpen: 0.35 } as Op, { op: 'flatten', color: '#ffffff' } as Op] };
    return { encode: { format: 'png' as const, quality: 0.92 }, ops: [] as Op[] };
  }, [o.preset]);
  const pv = usePreview(ctx, `opt:${item.id}`, item, spec.ops, spec.encode, [o.preset]);
  return (
    <>
      <PreviewPane st={pv} item={item} busyLabel={t('img.preview.busy')} />
      <OptionsPanel title={def.name}>
        <p className="muted text-xs" style={{ margin: 0 }}>
          {t('img.optimizer.hint')}
        </p>
        <Seg
          label={def.name}
          value={o.preset}
          onChange={(v) => set({ preset: v })}
          options={[
            { value: 'webp', label: t('img.optimizer.webp') },
            { value: 'websafe', label: t('img.optimizer.websafe') },
            { value: 'png', label: t('img.optimizer.lossypng') },
          ]}
        />
        <Toggle label={t('img.export.stripped')} checked={o.strip} onChange={(v) => set({ strip: v })} />
        <SizeEstimate before={item.bytes} after={pv.bytes} />
        <ExportRow ctx={ctx} blob={pv.blob} item={item} w={pv.w} h={pv.h} mime={`image/${spec.encode.format}`} />
      </OptionsPanel>
    </>
  );
}

/* ---------------------------------------------------------------- Resizer */

type ResOpts = { mode: 'px' | 'pct'; w: number; h: number; pct: number; lock: boolean; fit: 'contain' | 'cover' | 'stretch'; sharpen: boolean; strip: boolean };

export function ResizerView({ def, item, ctx }: { def: ToolDef; item: DropItem; ctx: ToolCtx }) {
  const t = useT();
  const [o, set] = useToolOpts<ResOpts>(def.slug, { mode: 'px', w: 1280, h: 720, pct: 50, lock: true, fit: 'contain', sharpen: false, strip: true });
  const srcRef = useRef({ w: 0, h: 0 });
  const aspect = useRef(1);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      srcRef.current = { w: img.naturalWidth, h: img.naturalHeight };
      aspect.current = img.naturalWidth / img.naturalHeight;
      setDims(srcRef.current);
    };
    img.src = item.url;
    return () => {
      img.src = '';
    };
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [item.id]);
  const target = useMemo(() => {
    const s = srcRef.current;
    if (o.mode === 'pct') return { w: Math.max(1, Math.round((s.w * o.pct) / 100)), h: Math.max(1, Math.round((s.h * o.pct) / 100)) };
    return { w: o.w, h: o.h };
  }, [o.mode, o.pct, o.w, o.h]);
  const ops = useMemo<Op[]>(() => {
    const list: Op[] = [{ op: 'resize', w: target.w, h: target.h, fit: o.fit }];
    if (o.sharpen) list.push({ op: 'sharpen', amount: 0.5 });
    return list;
  }, [target.w, target.h, o.fit, o.sharpen]);
  const pv = usePreview(ctx, `res:${item.id}`, item, ops, { format: 'png' }, [target.w, target.h, o.fit, o.sharpen]);
  return (
    <>
      <PreviewPane st={pv} item={item} busyLabel={t('img.preview.busy')} />
      <OptionsPanel title={def.name}>
        <Seg label={t('img.resize.mode')} value={o.mode} onChange={(v) => set({ mode: v })} options={[{ value: 'px', label: 'px' }, { value: 'pct', label: '%' }]} />
        {o.mode === 'px' ? (
          <>
            <NumSlider
              label={t('img.resize.w')}
              value={o.w}
              min={1}
              max={8192}
              onChange={(v) => set(o.lock ? { w: v, h: Math.max(1, Math.round(v / (aspect.current || 1))) } : { w: v })}
              unit="px"
            />
            <NumSlider
              label={t('img.resize.h')}
              value={o.h}
              min={1}
              max={8192}
              onChange={(v) => set(o.lock ? { h: v, w: Math.max(1, Math.round(v * (aspect.current || 1))) } : { h: v })}
              unit="px"
            />
          </>
        ) : (
          <NumSlider label={t('img.resize.pct')} value={o.pct} min={1} max={400} unit="%" onChange={(v) => set({ pct: v })} />
        )}
        <Toggle label={t('img.resize.lock')} checked={o.lock} onChange={(v) => set({ lock: v })} />
        <Seg label={t('img.resize.mode')} value={o.fit} onChange={(v) => set({ fit: v })} options={[{ value: 'contain', label: 'fit' }, { value: 'cover', label: 'fill' }, { value: 'stretch', label: 'stretch' }]} />
        <Toggle label={t('img.resize.sharpen')} checked={o.sharpen} onChange={(v) => set({ sharpen: v })} />
        <Toggle label={t('img.export.stripped')} checked={o.strip} onChange={(v) => set({ strip: v })} />
        <p className="muted text-xs mono" style={{ margin: 0 }}>
          {dims ? `${dims.w}×${dims.h} → ${target.w}×${target.h}` : ''}
        </p>
        <SizeEstimate before={item.bytes} after={pv.bytes} />
        <ExportRow ctx={ctx} blob={pv.blob} item={item} w={target.w} h={target.h} mime="image/png" />
      </OptionsPanel>
    </>
  );
}

/* ---------------------------------------------------------- Remove metadata */

export function StripView({ def, item, ctx }: { def: ToolDef; item: DropItem; ctx: ToolCtx }) {
  const t = useT();
  const [o, set] = useToolOpts<{ keepIcc: boolean }>(def.slug, { keepIcc: true });
  const [rep, setRep] = useState<{ found: string[]; removed: MetaReport[]; before: number; after: number; blob: Blob | null } | null>(null);
  useEffect(() => {
    let on = true;
    void (async () => {
      const bytes = new Uint8Array(await item.blob.arrayBuffer());
      const meta = readMetadata(bytes);
      const found: string[] = [];
      if (meta.make || meta.model) found.push(`EXIF camera (${[meta.make, meta.model].filter(Boolean).join(' ')})`);
      if (meta.dateTime || meta.dateTimeOriginal) found.push(`EXIF date (${meta.dateTimeOriginal ?? meta.dateTime})`);
      if (meta.gps) found.push(`GPS (${meta.gps.lat.toFixed(4)}, ${meta.gps.lon.toFixed(4)})`);
      if (meta.orientation) found.push(`EXIF orientation (${meta.orientation})`);
      if (meta.software) found.push(`software (${meta.software})`);
      if (meta.xmp) found.push('XMP packet');
      if (meta.icc) found.push('ICC profile');
      const r = stripMetadata(bytes, { keepIcc: o.keepIcc });
      if (on) setRep({ found, removed: r.removed, before: bytes.length, after: r.bytes.length, blob: new Blob([r.bytes.slice().buffer], { type: item.blob.type }) });
    })();
    return () => {
      on = false;
    };
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [item.id, o.keepIcc]);
  return (
    <>
      <div className="cl-preview cl-preview--report">
        <img src={item.url} alt={item.name} decoding="async" className="cl-preview__plain" />
        <div className="cl-report" aria-live="polite">
          <h4>{t('img.strip.will')}</h4>
          {rep?.found.length ? rep.found.map((f) => <div key={f} className="cl-report__row">{f}</div>) : <div className="muted">{rep ? '—' : t('img.preview.busy')}</div>}
          <h4>{t('img.strip.did')}</h4>
          {rep?.removed.length ? (
            rep.removed.map((r) => (
              <div key={r.name} className="cl-report__row">
                {r.name} <span className="mono muted">−{formatBytes(r.bytes)}</span>
              </div>
            ))
          ) : (
            <div className="muted">—</div>
          )}
          {rep && (
            <div className="cl-report__row">
              <SizeEstimate before={rep.before} after={rep.after} />
            </div>
          )}
        </div>
      </div>
      <OptionsPanel title={def.name}>
        <Toggle label={t('img.strip.icc')} checked={o.keepIcc} onChange={(v) => set({ keepIcc: v })} />
        <p className="muted text-xs" style={{ margin: 0 }}>
          {t('img.drop.hint')}
        </p>
        <ExportRow ctx={ctx} blob={rep?.blob ?? null} item={item} w={0} h={0} mime={item.blob.type} keepName />
      </OptionsPanel>
    </>
  );
}

/* ------------------------------------------------------------- Format detect */

export function DetectView({ def, item }: { def: ToolDef; item: DropItem }) {
  const t = useT();
  const [info, setInfo] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    void item.blob.slice(0, 64).arrayBuffer().then((h) => {
      if (!on) return;
      const u = new Uint8Array(h);
      const fmt = sniffFormat(u, item.name);
      const dim = probeSize(u);
      setInfo(`${t('img.detect.title')}: ${fmt.toUpperCase()} · ${dim ? `${dim.w}×${dim.h}` : '?'} · ${formatBytes(item.bytes)}`);
    });
    return () => {
      on = false;
    };
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [item.id]);
  return (
    <>
      <div className="cl-preview">
        <img src={item.url} alt={item.name} decoding="async" className="cl-preview__plain" />
      </div>
      <OptionsPanel title={def.name}>
        <div className="mono text-sm">{info ?? t('img.preview.busy')}</div>
      </OptionsPanel>
    </>
  );
}

/* ------------------------------------------------------------- dispatcher */

export default function SingleTool({ def, item, ctx }: { def: ToolDef; item: DropItem; ctx: ToolCtx }) {
  switch (def.slug) {
    case 'image-compress':
      return <CompressorView def={def} item={item} ctx={ctx} />;
    case 'quantize-colors':
      return <OptimizerView def={def} item={item} ctx={ctx} />;
    case 'aspect-lock':
      return <ResizerView def={def} item={item} ctx={ctx} />;
    case 'strip-metadata':
      return <StripView def={def} item={item} ctx={ctx} />;
    case 'format-detect':
      return <DetectView def={def} item={item} />;
    default:
      // Image Converter + all format-shortcut presets share the same view.
      return <ConverterView def={def} item={item} ctx={ctx} />;
  }
}
