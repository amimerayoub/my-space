import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import type { ToolDef } from '../engine/registry';
import type { EncodeSpec, Fit, Op } from '../engine/types';
import { checkBatchCount, formatBytes } from '../engine/limits';
import { applyTemplate, extForMime } from './export';
import { zipStream } from '../engine/zip';
import { Btn, NumSlider, OptionsPanel, Seg, TextField, Toggle, type DropItem } from '../ui/kit';
import type { ToolCtx } from './toolctx';
import { prepBlob, useToolOpts } from './toolctx';

/* ---------------------------------------------------------------------------
   Batch tools: one queue UI shared by Batch Resize / Batch Compressor /
   Batch Converter / Batch Image Processor. Concurrency 2 (1 in Low-resource),
   per-file status + cancel + retry, 200-file cap (50 in Low-resource),
   streaming ZIP export or straight into emu Files.
   ------------------------------------------------------------------------- */

interface Row {
  item: DropItem;
  status: 'wait' | 'run' | 'ok' | 'err' | 'cancel';
  after: number | null;
  error?: string;
  out?: Blob;
  w?: number;
  h?: number;
}

type BatchOpts = {
  format: 'webp' | 'jpeg' | 'png' | 'avif' | 'bmp';
  quality: number;
  w: number;
  h: number;
  fit: Fit;
  resizeOn: boolean;
  strip: boolean;
  template: string;
};

const DEF: BatchOpts = { format: 'webp', quality: 0.85, w: 1280, h: 720, fit: 'contain', resizeOn: false, strip: true, template: '{name}-{width}x{height}' };

export function BatchView({ def, items, ctx }: { def: ToolDef; items: DropItem[]; ctx: ToolCtx }) {
  const t = useT();
  const [o, set] = useToolOpts<BatchOpts>(def.slug, { ...DEF, resizeOn: def.slug === 'bulk-resize' });
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const cancelRef = useRef(false);
  const rowsRef = useRef<Row[]>([]);
  rowsRef.current = rows;

  useEffect(() => {
    setRows(items.map((item) => ({ item, status: 'wait' as const, after: null })));
  }, [items]);

  const ops = useMemo<Op[]>(() => {
    const list: Op[] = [];
    if (o.resizeOn) list.push({ op: 'resize', w: o.w, h: o.h, fit: o.fit });
    if (o.format === 'jpeg' || o.format === 'bmp') list.push({ op: 'flatten', color: '#ffffff' });
    return list;
  }, [o.resizeOn, o.w, o.h, o.fit, o.format]);
  const encode = useMemo<EncodeSpec>(() => ({ format: o.format, quality: o.quality }), [o.format, o.quality]);

  const patchRow = (id: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.item.id === id ? { ...r, ...p } : r)));

  const runOne = useCallback(
    async (row: Row) => {
      patchRow(row.item.id, { status: 'run', error: undefined });
      const src = await prepBlob(row.item);
      const r = await ctx.pipeline.run(`batch:${row.item.id}`, src, ops, encode, 0);
      if (cancelRef.current) {
        patchRow(row.item.id, { status: 'cancel' });
        return;
      }
      if (r.ok && r.blob) patchRow(row.item.id, { status: 'ok', after: r.blob.size, out: r.blob, w: r.w, h: r.h });
      else patchRow(row.item.id, { status: 'err', error: r.error ?? 'failed', after: null });
    },
    [ctx, ops, encode],
  );

  const run = useCallback(async () => {
    const check = checkBatchCount(rowsRef.current.length, ctx.lowResource);
    if (!check.ok) {
      ctx.notify({ title: 'Batch too large', body: check.error, kind: 'error' });
      return;
    }
    cancelRef.current = false;
    setRunning(true);
    const queue = rowsRef.current.filter((r) => r.status === 'wait' || r.status === 'err');
    const conc = ctx.lowResource ? 1 : 2;
    const workers = Array.from({ length: conc }, async () => {
      for (;;) {
        const next = queue.shift();
        if (!next || cancelRef.current) return;
        await runOne(next);
      }
    });
    await Promise.all(workers);
    setRunning(false);
  }, [ctx, runOne]);

  const stop = () => {
    cancelRef.current = true;
    setRows((rs) => rs.map((r) => (r.status === 'wait' ? { ...r, status: 'cancel' } : r)));
  };
  const retry = () => {
    setRows((rs) => rs.map((r) => (r.status === 'err' ? { ...r, status: 'wait' } : r)));
    setTimeout(() => void run(), 0);
  };

  const done = rows.filter((r) => r.status === 'ok');
  const failed = rows.filter((r) => r.status === 'err');
  const before = rows.reduce((a, r) => a + r.item.bytes, 0);
  const after = done.reduce((a, r) => a + (r.after ?? 0), 0);

  const outName = (r: Row) => applyTemplate(o.template, r.item, r.w ?? 0, r.h ?? 0, extForMime(`image/${o.format}`));

  const exportZip = async () => {
    if (!done.length) return;
    const blob = await zipStream(done.map((r) => ({ name: outName(r), data: r.out! })));
    ctx.save(blob, 'converted.zip');
  };
  const saveAll = async () => {
    for (const r of done) await ctx.save(r.out!, outName(r));
  };

  return (
    <>
      <div className="cl-preview cl-preview--batch">
        <div className="img-batch" role="list" aria-label={def.name}>
          {rows.map((r) => (
            <div key={r.item.id} className="img-batch__row" role="listitem">
              <span className="img-batch__name">{r.item.name}</span>
              <span className="img-batch__bytes">
                {formatBytes(r.item.bytes)}
                {r.after != null && ` → ${formatBytes(r.after)}`}
              </span>
              <span className={`img-batch__st ${r.status === 'ok' ? 'ok' : r.status === 'err' ? 'err' : r.status === 'run' ? 'run' : r.status === 'cancel' ? 'cancel' : 'wait'}`}>
                {r.status === 'err' ? (r.error ?? '').slice(0, 48) : r.status}
              </span>
              {r.status === 'run' && (
                <span className="img-batch__prog">
                  <i style={{ width: '100%' }} />
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      <OptionsPanel title={def.name}>
        <Seg label={t('img.convert.to')} value={o.format} onChange={(v) => set({ format: v })} options={[{ value: 'webp', label: 'WebP' }, { value: 'jpeg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'avif', label: 'AVIF' }, { value: 'bmp', label: 'BMP' }]} />
        {o.format !== 'png' && o.format !== 'bmp' && <NumSlider label={t('img.convert.quality')} value={Math.round(o.quality * 100)} min={5} max={98} onChange={(v) => set({ quality: v / 100 })} unit="%" />}
        {def.slug !== 'bulk-compress' && (
          <>
            <Toggle label={t('img.resize.mode') + ' - ' + t('img.resize.w') + '/' + t('img.resize.h')} checked={o.resizeOn} onChange={(v) => set({ resizeOn: v })} />
            {o.resizeOn && (
              <>
                <NumSlider label={t('img.resize.w')} value={o.w} min={1} max={8192} unit="px" onChange={(v) => set({ w: v })} />
                <NumSlider label={t('img.resize.h')} value={o.h} min={1} max={8192} unit="px" onChange={(v) => set({ h: v })} />
                <Seg label={t('img.resize.mode')} value={o.fit} onChange={(v) => set({ fit: v })} options={[{ value: 'contain', label: 'fit' }, { value: 'cover', label: 'fill' }, { value: 'stretch', label: 'stretch' }]} />
              </>
            )}
          </>
        )}
        <TextField label={t('img.export.name')} value={o.template} onChange={(v) => set({ template: v })} mono />
        <Toggle label={t('img.export.stripped')} checked={o.strip} onChange={(v) => set({ strip: v })} />
        <div className="cl-batch-actions">
          {!running ? (
            <Btn kind="accent" onClick={() => void run()} disabled={!rows.length}>
              {t('img.batch.run')} ({rows.length})
            </Btn>
          ) : (
            <Btn kind="danger" onClick={stop}>
              {t('img.batch.cancel')}
            </Btn>
          )}
          {!!failed.length && (
            <Btn onClick={retry} disabled={running}>
              {t('img.batch.retry')} ({failed.length})
            </Btn>
          )}
          {!!done.length && (
            <>
              <Btn onClick={() => void exportZip()} disabled={running}>
                {t('img.export.zip')}
              </Btn>
              <Btn onClick={() => void saveAll()} disabled={running}>
                {t('img.batch.toFiles')}
              </Btn>
            </>
          )}
        </div>
        <p className="muted text-xs mono" style={{ margin: 0 }}>
          {t('img.batch.done', { n: done.length, f: failed.length })} · {formatBytes(before)} → {formatBytes(after)}
        </p>
        <p className="muted text-2xs" style={{ margin: 0 }}>
          {t('img.batch.concurrency')}: {ctx.lowResource ? 1 : 2}
        </p>
      </OptionsPanel>
    </>
  );
}

export default BatchView;
