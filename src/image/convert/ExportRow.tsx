import { useT } from '@/services/i18n';
import { Btn, TextField } from '../ui/kit';
import { applyTemplate, extForMime } from './export';
import type { DropItem } from '../ui/kit';
import type { ToolCtx } from './toolctx';
import { useToolOpts } from './toolctx';

/* ---------------------------------------------------------------------------
   The export row shared by all single-image tools: filename template plus
   Copy / Save to Files / Download / Share. Everything stays local; Share uses
   the Web Share API only where the browser offers it.
   ------------------------------------------------------------------------- */

export function ExportRow({
  ctx,
  blob,
  item,
  w,
  h,
  mime,
  keepName,
}: {
  ctx: ToolCtx;
  blob: Blob | null;
  item: DropItem;
  w: number;
  h: number;
  mime: string;
  keepName?: boolean;
}) {
  const t = useT();
  const [tpl, setTpl] = useToolOpts<{ template: string }>('export', { template: '{name}-{width}x{height}' });
  const ext = extForMime(mime || blob?.type || 'image/png');
  const name = keepName ? item.name.replace(/\.[^.]+$/, '') + '.' + ext : applyTemplate(tpl.template, item, w, h, ext);
  const off = !blob;
  return (
    <div className="cl-export">
      {!keepName && <TextField label={t('img.export.name')} value={tpl.template} onChange={(v) => setTpl({ template: v })} mono />}
      <div className="cl-export__row">
        <Btn
          small
          disabled={off}
          onClick={() => {
            if (blob) void ctx.copy(blob, name);
          }}
        >
          {t('img.export.copy')}
        </Btn>
        <Btn
          small
          disabled={off}
          onClick={() => {
            if (blob) void ctx.save(blob, name);
          }}
        >
          {t('img.export.save')}
        </Btn>
        <Btn
          small
          kind="accent"
          disabled={off}
          onClick={() => {
            if (blob) ctx.download(blob, name);
          }}
        >
          {t('img.export.download')}
        </Btn>
        {ctx.canShare && (
          <Btn
            small
            disabled={off}
            onClick={() => {
              if (blob) void ctx.share(blob, name);
            }}
          >
            {t('img.export.share')}
          </Btn>
        )}
      </div>
      <div className="muted text-2xs mono" title={name}>
        {name}
      </div>
    </div>
  );
}
