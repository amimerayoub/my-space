import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/services/i18n';
import { Icon } from '@/components/Icon';
import { vfs } from '@/services/vfs';
import { formatBytes } from '../engine/limits';
import './image-ui.css';

/* ---------------------------------------------------------------------------
   Image Suite UI kit. Glass-on-night components built from the existing
   design tokens (no hard-coded colors). Blur is only applied to large
   containers (drop zone, export bar) — never to small rows. Keyboard
   operable, RTL-safe (logical properties), reduced-motion safe.
   ------------------------------------------------------------------------- */

export interface DropItem {
  id: string;
  name: string;
  blob: Blob;
  bytes: number;
  url: string; // object URL, owned by the caller lifecycle
}

let dropSeq = 0;
export function makeDropItem(blob: Blob, name?: string): DropItem {
  return { id: `d${++dropSeq}`, name: name ?? (blob as File).name ?? `image-${dropSeq}`, bytes: blob.size, blob, url: URL.createObjectURL(blob) };
}
export function releaseDropItem(item: DropItem) {
  URL.revokeObjectURL(item.url);
}

/* ---------------------------------------------------------------- DropZone */

export function DropZone({
  onFiles,
  onFromFiles,
  compact = false,
  accept: acceptOverride,
  fileFilter,
  title: titleOverride,
  hint: hintOverride,
}: {
  onFiles: (files: File[]) => void;
  onFromFiles?: () => void;
  compact?: boolean;
  /** override the default image accept/filter (e.g. font files) */
  accept?: string;
  fileFilter?: (f: File) => boolean;
  /** override the headline + subline (e.g. the PDF suite reuses this zone) */
  title?: string;
  hint?: string;
}) {
  const t = useT();
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const accept = acceptOverride ?? 'image/*,.avif,.bmp,.ico,.svg,.webp,.heic,.heif,.tiff';

  const take = useCallback(
    (list: FileList | null) => {
      if (!list?.length) return;
      const files = Array.from(list).filter((f) => (fileFilter ? fileFilter(f) : f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico|heic|heif|tiff?)$/i.test(f.name)));
      if (files.length) onFiles(files);
    },
    [onFiles, fileFilter],
  );

  // Paste support while mounted.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.files;
      if (items?.length) {
        take(items);
        e.preventDefault();
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [take]);

  return (
    <div
      className={`img-drop ${compact ? 'img-drop--compact' : ''} ${over ? 'img-drop--over' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={t('img.drop.aria')}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          input.current?.click();
        }
      }}
    >
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
        <path d="M12 16V4m0 0-4 4m4-4 4 4M4 20h16" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="img-drop__title">{titleOverride ?? t('img.drop.title')}</div>
      <div className="img-drop__hint">{hintOverride ?? t('img.drop.hint')}</div>
      <div className="img-drop__actions" onClick={(e) => e.stopPropagation()}>
        <button className="img-btn" onClick={() => input.current?.click()}>
          {t('img.drop.pick')}
        </button>
        <button className="img-btn" onClick={() => dirInput.current?.click()}>
          {t('img.drop.folder')}
        </button>
        {onFromFiles && (
          <button className="img-btn" onClick={onFromFiles}>
            {t('img.drop.fromFiles')}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept={accept} multiple hidden onChange={(e) => e.target.files && (take(e.target.files), (e.target.value = ''))} />
      <input
        ref={dirInput}
        type="file"
        accept={accept}
        multiple
        hidden
        {...{ webkitdirectory: '' }}
        onChange={(e) => e.target.files && (take(e.target.files), (e.target.value = ''))}
      />
    </div>
  );
}

/* --------------------------------------------------------------- Filmstrip */

export interface FilmItem {
  id: string;
  name: string;
  url: string;
  bytes?: number;
  state?: 'idle' | 'busy' | 'error';
}

export function Filmstrip({ items, selected, onSelect, onClose }: { items: FilmItem[]; selected: string | null; onSelect: (id: string) => void; onClose?: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="img-strip" role="listbox" aria-label="Loaded images">
      {items.map((it) => (
        <div key={it.id} className={`img-strip__cell ${selected === it.id ? 'is-sel' : ''} ${it.state === 'busy' ? 'is-busy' : ''}`} role="option" aria-selected={selected === it.id} tabIndex={0} onClick={() => onSelect(it.id)} onKeyDown={(e) => e.key === 'Enter' && onSelect(it.id)}>
          <img src={it.url} alt={it.name} width={160} height={160} decoding="async" loading="lazy" />
          <span className="img-strip__name">{it.name}</span>
          {onClose && (
            <button
              className="img-strip__x"
              aria-label={`Remove ${it.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onClose(it.id);
              }}
            >
              <Icon name="close" size={11} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ OptionsPanel */

export function OptionsPanel({ title, children, advanced }: { title: string; children: ReactNode; advanced?: ReactNode }) {
  return (
    <div className="img-opts" aria-label={title}>
      <h3 className="img-opts__title">{title}</h3>
      <div className="img-opts__body">{children}</div>
      {advanced ? (
        <details className="img-opts__adv">
          <summary>{'Advanced'}</summary>
          <div>{advanced}</div>
        </details>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Slider */

export function NumSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="img-field">
      <span className="img-field__label">
        {label}
        <input
          className="img-num"
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isNaN(v)) onChange(Math.min(max, Math.max(min, v)));
          }}
          aria-label={`${label} value`}
        />
        {unit && <span className="muted">{unit}</span>}
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </label>
  );
}

export function ColorField({ label, value, onChange, title }: { label: string; value: string; onChange: (v: string) => void; title: string }) {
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

/* --------------------------------------------------------------- Segmented */

export function Seg<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="img-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={`img-seg__b ${value === o.value ? 'is-on' : ''}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="img-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function TextField({ label, value, onChange, mono = false }: { label: string; value: string; onChange: (v: string) => void; mono?: boolean }) {
  return (
    <label className="img-field">
      <span className="img-field__label">{label}</span>
      <input className={`img-text ${mono ? 'mono' : ''}`} type="text" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
    </label>
  );
}

/* ------------------------------------------------------------ SizeEstimate */

export function SizeEstimate({ before, after }: { before: number; after: number | null }) {
  const t = useT();
  const pct = after != null && before > 0 ? Math.round((1 - after / before) * 100) : null;
  return (
    <div className="img-size" aria-live="polite">
      <span className="mono">{formatBytes(before)}</span>
      <span aria-hidden> → </span>
      <span className="mono">{after == null ? '…' : formatBytes(after)}</span>
      {pct != null && <span className={`img-size__pct ${pct >= 0 ? 'good' : 'bad'}`}>{pct >= 0 ? t('img.size.saved', { pct }) : t('img.size.grew', { pct: -pct })}</span>}
    </div>
  );
}

/* -------------------------------------------------------------- BeforeAfter */

export function BeforeAfter({ beforeUrl, afterUrl, alt = '' }: { beforeUrl: string; afterUrl: string | null; alt?: string }) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const move = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };
  useEffect(() => {
    const up = () => (dragging.current = false);
    const mv = (e: PointerEvent) => dragging.current && move(e.clientX);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointermove', mv);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointermove', mv);
    };
  }, []);
  return (
    <div
      ref={box}
      className="img-ba"
      onPointerDown={(e) => {
        dragging.current = true;
        move(e.clientX);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 5));
        if (e.key === 'ArrowRight') setPos((p) => Math.min(100, p + 5));
      }}
      tabIndex={0}
      role="slider"
      aria-label={alt || 'Before / after comparison'}
      aria-valuenow={Math.round(pos)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {afterUrl ? <img className="img-ba__after" src={afterUrl} alt="" decoding="async" /> : null}
      <img className="img-ba__before" src={beforeUrl} alt={alt} decoding="async" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
      <div className="img-ba__handle" style={{ left: `${pos}%` }} aria-hidden>
        ⇄
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Buttons */

export function Btn({ children, onClick, kind = 'ghost', disabled, title, small, ariaLabel }: { children: ReactNode; onClick?: () => void; kind?: 'accent' | 'ghost' | 'danger'; disabled?: boolean; title?: string; small?: boolean; ariaLabel?: string }) {
  return (
    <button type="button" className={`img-btn img-btn--${kind} ${small ? 'img-btn--sm' : ''}`} onClick={onClick} disabled={disabled} title={title} aria-label={ariaLabel}>
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- StatusBar */

export function StatusBar({ memory, jobs, extra }: { memory?: { used: number; total: number }; jobs?: number; extra?: ReactNode }) {
  const t = useT();
  const pct = memory ? Math.min(100, Math.round((memory.used / memory.total) * 100)) : null;
  return (
    <div className="img-status" role="status">
      <span className="img-status__local">
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        {t('img.status.local')}
      </span>
      {extra}
      <span className="img-status__spacer" />
      {jobs != null && jobs > 0 && <span className="muted mono">{t('img.status.jobs', { n: jobs })}</span>}
      {pct != null && (
        <span className="img-mem" title={t('img.status.memory', { used: formatBytes(memory!.used), total: formatBytes(memory!.total) })}>
          <span className="img-mem__bar" aria-hidden>
            <i style={{ width: `${pct}%` }} className={pct > 80 ? 'hot' : ''} />
          </span>
          <span className="mono text-2xs muted">{pct}%</span>
        </span>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- FilePicker (VFS) */

export function VfsImagePicker({ onPick, onClose }: { onPick: (blob: Blob, name: string) => void; onClose: () => void }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const nodes = useMemo(() => {
    const all = vfs.all().filter((n) => !n.trashedAt && n.kind === 'file' && /^image\//.test(n.mime ?? '') && /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i.test(n.name));
    const needle = q.trim().toLowerCase();
    return (needle ? all.filter((n) => n.name.toLowerCase().includes(needle)) : all).slice(0, 200);
  }, [q]);
  return (
    <div className="img-vfs" role="dialog" aria-label={t('img.vfs.title')} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <input autoFocus className="img-text" placeholder={t('img.vfs.search')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="img-vfs__list">
        {nodes.map((n) => (
          <button key={n.id} className={`img-vfs__row ${sel === n.id ? 'is-on' : ''}`} onClick={() => setSel(n.id)} onDoubleClick={() => void vfs.readBlob(n.id).then((b) => b && onPick(b, n.name))}>
            <span>{n.name}</span>
            <span className="muted mono text-2xs">{formatBytes(n.size ?? 0)}</span>
          </button>
        ))}
        {!nodes.length && <div className="muted img-vfs__empty">{t('img.vfs.empty')}</div>}
      </div>
      <div className="img-vfs__foot">
        <Btn onClick={onClose}>{t('img.cancel')}</Btn>
        <Btn
          kind="accent"
          disabled={!sel}
          onClick={() => {
            const n = nodes.find((x) => x.id === sel);
            if (n) void vfs.readBlob(n.id).then((b) => b && onPick(b, n.name));
          }}
        >
          {t('img.vfs.open')}
        </Btn>
      </div>
    </div>
  );
}
