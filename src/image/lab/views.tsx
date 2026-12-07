import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/services/i18n';
import { Btn, NumSlider, OptionsPanel, Seg, SizeEstimate, TextField, Toggle } from '../ui/kit';
import type { DropItem } from '../ui/kit';
import type { LabView } from '../engine/registry';
import type { ToolCtx } from '../convert/toolctx';
import { useToolOpts } from '../convert/toolctx';
import { sniffFormat } from '../engine/decode';
import { probeSize } from '../engine/probe';
import { readMetadata } from '../engine/metadata';
import { formatBytes } from '../engine/limits';
import { averageColor, diffOverlay, diffStats, dominantColors, histogram, paletteCss, paletteJson, simulateColorBlind, toHex, aspectLabel, type Pixels } from './analyze';

/* ---------------------------------------------------------------------------
   Image Lab views. Each tool is a small read-only analysis over proxy-decoded
   pixels (≤900 px side) — no workers needed, no network, instant.
   ------------------------------------------------------------------------- */

interface Props {
  view: LabView;
  item: DropItem;
  bItem: DropItem | null;
  others: DropItem[];
  onPickB: (id: string) => void;
  ctx: ToolCtx;
  getSample: (item: DropItem) => Promise<Pixels | null>;
  getBytes: (item: DropItem) => Promise<Uint8Array>;
}

function usePixels(getSample: Props['getSample'], item: DropItem) {
  const [px, setPx] = useState<Pixels | null>(null);
  useEffect(() => {
    let on = true;
    setPx(null);
    void getSample(item).then((p) => on && setPx(p));
    return () => {
      on = false;
    };
  }, [item, getSample]);
  return px;
}

function useBytes(getBytes: Props['getBytes'], item: DropItem) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  useEffect(() => {
    let on = true;
    setBytes(null);
    void getBytes(item).then((b) => on && setBytes(b));
    return () => {
      on = false;
    };
  }, [item, getBytes]);
  return bytes;
}

/** render pixels to a PNG object URL (main thread; proxy size); latest-wins */
function useUrlFromPixels(px: Pixels | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const my = ++seq.current;
    if (!px) return;
    const c = document.createElement('canvas');
    c.width = px.w;
    c.height = px.h;
    c.getContext('2d')!.putImageData(new ImageData(px.data instanceof Uint8ClampedArray ? px.data : new Uint8ClampedArray(px.data), px.w, px.h), 0, 0);
    c.toBlob((b) => {
      if (!b || seq.current !== my) return; // stale render; blob is garbage
      const u = URL.createObjectURL(b);
      setUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return u;
      });
    }, 'image/png');
  }, [px]);
  return url;
}

function CopyChip({ text, label }: { text: string; label?: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <Btn
      small
      title={text}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => (setDone(true), setTimeout(() => setDone(false), 1200)));
      }}
    >
      {done ? '✓' : (label ?? t('img.lab.copy'))}
    </Btn>
  );
}

function SecondPicker({ others, bItem, onPickB }: { others: DropItem[]; bItem: DropItem | null; onPickB: (id: string) => void }) {
  const t = useT();
  if (!others.length) return <div className="il-note">{t('img.lab.noSecond')}</div>;
  return (
    <div className="il-pick" role="listbox" aria-label={t('img.lab.pickB')}>
      <span className="muted text-2xs">{t('img.lab.pickB')}</span>
      {others.map((o) => (
        <button key={o.id} role="option" aria-selected={bItem?.id === o.id} className={`il-pick__b ${bItem?.id === o.id ? 'is-on' : ''}`} onClick={() => onPickB(o.id)}>
          <img src={o.url} alt="" decoding="async" />
          <span>{o.name}</span>
        </button>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------- the views */

function InfoView({ item, getBytes, getSample }: Pick<Props, 'item' | 'getBytes' | 'getSample'>) {
  const t = useT();
  const bytes = useBytes(getBytes, item);
  const px = usePixels(getSample, item);
  const probed = bytes ? probeSize(bytes) : null;
  const fmt = bytes ? sniffFormat(bytes, item.name) : '?';
  const dims = probed ?? (px ? { w: px.w, h: px.h } : null);
  const rows: [string, string][] = [
    [t('img.lab.info.file'), item.name],
    [t('img.lab.info.type'), `${fmt.toUpperCase()} · ${item.blob.type || 'unknown'}`],
    [t('img.lab.info.size'), formatBytes(item.blob.size)],
    [t('img.lab.info.dims'), dims ? `${dims.w} × ${dims.h}` : '…'],
    [t('img.lab.info.mp'), dims ? `${((dims.w * dims.h) / 1e6).toFixed(1)} MP` : '…'],
    [t('img.lab.info.aspect'), dims ? aspectLabel(dims.w, dims.h) : '…'],
  ];
  return (
    <div className="il-grid">
      <img className="il-grid__img" src={item.url} alt={item.name} decoding="async" />
      <OptionsPanel title={t('img.lab.info.file')}>
        <table className="il-table">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td className="muted">{k}</td>
                <td className="mono">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <SizeEstimate before={item.blob.size} after={item.blob.size} />
        <CopyChip text={JSON.stringify(Object.fromEntries(rows.map(([k, v]) => [k, v])), null, 2)} label={t('img.lab.copyJson')} />
      </OptionsPanel>
    </div>
  );
}

function ExifView({ item, getBytes }: Pick<Props, 'item' | 'getBytes'>) {
  const t = useT();
  const bytes = useBytes(getBytes, item);
  const meta = bytes ? readMetadata(bytes) : null;
  const rows = meta
    ? (Object.entries(meta) as [string, unknown][])
        .filter(([, v]) => v !== undefined && v !== false && v !== null && v !== '')
        .map(([k, v]) => [k === 'gps' ? 'GPS' : k.replace(/([A-Z])/g, ' $1'), typeof v === 'object' ? (v as { lat: number; lon: number; alt?: number }).lat.toFixed(5) + ', ' + (v as { lon: number }).lon.toFixed(5) + ((v as { alt?: number }).alt !== undefined ? `, ${Math.round((v as { alt: number }).alt)} m` : '') : String(v)] as [string, string])
    : [];
  return (
    <div className="il-grid">
      <img className="il-grid__img" src={item.url} alt={item.name} decoding="async" />
      <OptionsPanel title="EXIF">
        {rows.length ? (
          <table className="il-table">
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k}>
                  <td className="muted">{k}</td>
                  <td className="mono">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="il-note">{bytes ? t('img.lab.exif.none') : t('img.preview.busy')}</div>
        )}
      </OptionsPanel>
    </div>
  );
}

function AverageView({ item, getSample }: Pick<Props, 'item' | 'getSample'>) {
  const t = useT();
  const px = usePixels(getSample, item);
  const avg = useMemo(() => (px ? averageColor(px) : null), [px]);
  const hex = avg ? toHex(avg.r, avg.g, avg.b) : null;
  return (
    <div className="il-grid">
      <img className="il-grid__img" src={item.url} alt={item.name} decoding="async" />
      <OptionsPanel title={t('img.lab.avg')}>
        {hex ? (
          <>
            <div className="il-swatch" style={{ background: hex }} aria-label={hex} />
            <div className="mono">{hex}</div>
            <div className="mono muted">rgb({Math.round(avg!.r)}, {Math.round(avg!.g)}, {Math.round(avg!.b)})</div>
            <CopyChip text={hex} />
          </>
        ) : (
          <div className="il-note">{t('img.preview.busy')}</div>
        )}
      </OptionsPanel>
    </div>
  );
}

function DominantView({ item, getSample, countKey }: Pick<Props, 'item' | 'getSample'> & { countKey: string }) {
  const t = useT();
  const px = usePixels(getSample, item);
  const [o, set] = useToolOpts<{ n: number }>(countKey, { n: 6 });
  const colors = useMemo(() => (px ? dominantColors(px, o.n) : []), [px, o.n]);
  return (
    <div className="il-grid">
      <img className="il-grid__img" src={item.url} alt={item.name} decoding="async" />
      <OptionsPanel title={t('img.lab.dominant')}>
        <NumSlider label={t('img.lab.dominant.n')} value={o.n} min={2} max={12} onChange={(v) => set({ n: v })} />
        {colors.map((c, i) => (
          <div key={i} className="il-row">
            <span className="il-row__sw" style={{ background: toHex(c.r, c.g, c.b) }} />
            <span className="mono">{toHex(c.r, c.g, c.b)}</span>
            <span className="il-row__bar"><i style={{ width: `${Math.round(c.share * 100)}%` }} /></span>
            <span className="muted text-2xs mono">{Math.round(c.share * 100)}%</span>
            <CopyChip text={toHex(c.r, c.g, c.b)} label="Copy" />
          </div>
        ))}
        {!colors.length && <div className="il-note">{t('img.preview.busy')}</div>}
      </OptionsPanel>
    </div>
  );
}

function PaletteView({ item, ctx, getSample }: Pick<Props, 'item' | 'ctx' | 'getSample'>) {
  const t = useT();
  const px = usePixels(getSample, item);
  const [name, setName] = useToolOpts<{ base: string }>('lab-palette', { base: item.name.replace(/\.[^.]+$/, '') || 'palette' });
  const colors = useMemo(() => (px ? dominantColors(px, 8) : []), [px]);
  const band = `linear-gradient(90deg, ${colors.map((c, i) => `${toHex(c.r, c.g, c.b)} ${Math.round((i / Math.max(1, colors.length)) * 100)}% ${Math.round(((i + 1) / Math.max(1, colors.length)) * 100)}%`).join(', ')})`;
  const stripPng = () => {
    const c = document.createElement('canvas');
    c.width = 80 * Math.max(1, colors.length);
    c.height = 120;
    const x = c.getContext('2d')!;
    colors.forEach((col, i) => {
      x.fillStyle = toHex(col.r, col.g, col.b);
      x.fillRect(i * 80, 0, 80, 120);
    });
    c.toBlob((b) => b && ctx.download(b, `${name.base}-palette.png`), 'image/png');
  };
  return (
    <div className="il-grid">
      <img className="il-grid__img" src={item.url} alt={item.name} decoding="async" />
      <OptionsPanel title={t('img.lab.palette')}>
        {colors.length ? (
          <>
            <div className="il-band" style={{ background: band }} />
            <TextField label={t('img.lab.palette.base')} value={name.base} onChange={(v) => setName({ base: v })} />
            <div className="il-row"><span className="mono">{paletteCss(colors)}</span></div>
            <div className="cl-export__row">
              <CopyChip text={paletteCss(colors)} label={t('img.lab.palette.css')} />
              <CopyChip text={paletteJson(colors)} label={t('img.lab.palette.json')} />
              <Btn small kind="accent" onClick={stripPng}>{t('img.lab.palette.png')}</Btn>
            </div>
          </>
        ) : (
          <div className="il-note">{t('img.preview.busy')}</div>
        )}
      </OptionsPanel>
    </div>
  );
}

function HistogramView({ item, getSample }: Pick<Props, 'item' | 'getSample'>) {
  const t = useT();
  const px = usePixels(getSample, item);
  const [lumaOnly, setLuma] = useState(false);
  const h = useMemo(() => (px ? histogram(px) : null), [px]);
  const W = 256;
  const H = 96;
  const path = (bins: Uint32Array) => {
    let max = 1;
    for (const v of bins) max = Math.max(max, v);
    let d = `M0 ${H}`;
    for (let i = 0; i < W; i++) d += ` L${i} ${H - Math.round((bins[i] / max) * (H - 4))}`;
    return d + ` L${W - 1} ${H} Z`;
  };
  return (
    <div className="il-grid">
      <img className="il-grid__img" src={item.url} alt={item.name} decoding="async" />
      <OptionsPanel title={t('img.lab.histogram')}>
        {!h && <div className="il-note">{t('img.preview.busy')}</div>}
        {h && (
          <svg className="il-hist" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('img.lab.histogram')} preserveAspectRatio="none">
            {!lumaOnly && <path d={path(h.r)} fill="rgba(255,80,80,0.35)" />}
            {!lumaOnly && <path d={path(h.g)} fill="rgba(80,220,110,0.35)" />}
            {!lumaOnly && <path d={path(h.b)} fill="rgba(90,140,255,0.35)" />}
            <path d={path(h.y)} fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth={1} />
          </svg>
        )}
        <Toggle label={t('img.lab.hist.luma')} checked={lumaOnly} onChange={setLuma} />
      </OptionsPanel>
    </div>
  );
}

const CB_KINDS = [
  { value: 'orig', label: 'img.lab.cb.orig' },
  { value: 'protanopia', label: 'img.lab.cb.proto' },
  { value: 'deuteranopia', label: 'img.lab.cb.deutan' },
  { value: 'tritanopia', label: 'img.lab.cb.tritan' },
];

function ColorBlindView({ item, getSample }: Pick<Props, 'item' | 'getSample'>) {
  const t = useT();
  const px = usePixels(getSample, item);
  const [kind, setKind] = useState('deuteranopia');
  const sim = useMemo(() => (px && kind !== 'orig' ? simulateColorBlind(px, kind as 'protanopia' | 'deuteranopia' | 'tritanopia') : null), [px, kind]);
  const url = useUrlFromPixels(sim);
  return (
    <div className="il-grid">
      <div className="il-cmp">
        <img className="il-grid__img" src={kind === 'orig' || !url ? item.url : url} alt={item.name} decoding="async" />
      </div>
      <OptionsPanel title={t('img.lab.cb')}>
        <Seg label={t('img.lab.cb')} options={CB_KINDS.map((k) => ({ value: k.value, label: t(k.label) }))} value={kind} onChange={setKind} />
        <p className="muted text-2xs" style={{ margin: 0 }}>{t('img.lab.cb.note')}</p>
      </OptionsPanel>
    </div>
  );
}

function CompareView({ item, bItem, others, onPickB }: Pick<Props, 'item' | 'bItem' | 'others' | 'onPickB'>) {
  const t = useT();
  const [wipe, setWipe] = useState(50);
  return (
    <div className="il-grid">
      {bItem ? (
        <div className="il-split" style={{ ['--wipe' as string]: `${wipe}%` }}>
          <img className="il-split__a" src={item.url} alt={item.name} decoding="async" />
          <img className="il-split__b" src={bItem.url} alt={bItem.name} decoding="async" />
        </div>
      ) : (
        <div className="il-note">{t('img.lab.needB')}</div>
      )}
      <OptionsPanel title={t('img.lab.split')}>
        {bItem && <NumSlider label={t('img.lab.split')} value={wipe} min={0} max={100} unit="%" onChange={setWipe} />}
        <SecondPicker others={others} bItem={bItem} onPickB={onPickB} />
      </OptionsPanel>
    </div>
  );
}

function DiffView({ item, bItem, others, onPickB, getSample }: Pick<Props, 'item' | 'bItem' | 'others' | 'onPickB' | 'getSample'>) {
  const t = useT();
  const px = usePixels(getSample, item);
  const [both, setBoth] = useState<[Pixels, Pixels] | null>(null);
  useEffect(() => {
    let on = true;
    setBoth(null);
    if (px && bItem) void getSample(bItem).then((q) => on && q && setBoth([px, q]));
    return () => {
      on = false;
    };
  }, [px, bItem, getSample]);
  const [showOverlay, setShowOverlay] = useState(true);
  const stats = useMemo(() => {
    if (!both) return null;
    // compare at A's proxy size: sample is capped, sizes usually equal; if not, skip
    const [a, b] = both;
    if (a.w !== b.w || a.h !== b.h) return { sizesDiffer: true as const, pct: 0, overlay: null as Pixels | null };
    const d = diffStats(a, b);
    return { sizesDiffer: false as const, pct: d.pct, overlay: showOverlay && d.mask ? diffOverlay(a, d.mask) : null };
  }, [both, showOverlay]);
  const overlayUrl = useUrlFromPixels(stats && !stats.sizesDiffer ? stats.overlay : null);
  return (
    <div className="il-grid">
      {bItem ? (
        <img className="il-grid__img" src={stats && !stats.sizesDiffer && showOverlay && overlayUrl ? overlayUrl : item.url} alt={item.name} decoding="async" />
      ) : (
        <img className="il-grid__img" src={item.url} alt={item.name} decoding="async" />
      )}
      <OptionsPanel title={t('img.lab.diff')}>
        {bItem ? (
          stats ? (
            stats.sizesDiffer ? (
              <div className="il-note">{t('img.lab.diff.sizes')}</div>
            ) : (
              <>
                <div className="il-diffpct" aria-live="polite">{stats.pct < 0.05 ? '0 %' : `${stats.pct.toFixed(1)} %`}</div>
                <div className="muted text-2xs">{t('img.lab.diff.pct')}</div>
                <Toggle label={t('img.lab.diff.overlay')} checked={showOverlay} onChange={setShowOverlay} />
              </>
            )
          ) : (
            <div className="il-note">{t('img.preview.busy')}</div>
          )
        ) : (
          <div className="il-note">{t('img.lab.needB')}</div>
        )}
        <SecondPicker others={others} bItem={bItem} onPickB={onPickB} />
      </OptionsPanel>
    </div>
  );
}

export default function LabViews(p: Props) {
  switch (p.view) {
    case 'info':
      return <InfoView {...p} />;
    case 'exif':
      return <ExifView {...p} />;
    case 'average':
      return <AverageView {...p} />;
    case 'dominant':
      return <DominantView {...p} countKey="lab-dominant" />;
    case 'palette':
      return <PaletteView {...p} />;
    case 'histogram':
      return <HistogramView {...p} />;
    case 'cb':
      return <ColorBlindView {...p} />;
    case 'compare':
      return <CompareView {...p} />;
    case 'diff':
      return <DiffView {...p} />;
    default:
      return null;
  }
}
