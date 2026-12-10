import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from './icons';
import type { BlendMode, Doc, Effect, Fill, ImageLayer, Layer, Page, ShapeLayer, TextLayer, Unit } from '../model/types';
import { fromPx, toPx } from '../model/units';
import { fontStack, listFonts, addFontFile, initFonts } from '@/image/type/fontstore';
import { registerFontFamily } from '../render/textlayout';

/* ---------------------------------------------------------------------------
   The right-hand property panel. Every control speaks the same language as
   the canvas: px internally, unit-aware on the edge. Slider drags stream
   through patchLive (no history) and close the history step on a short
   debounce, so one drag = one undo.
 ------------------------------------------------------------------------- */

export interface PanelProps {
  t: (k: string, vars?: Record<string, string | number>) => string;
  doc: Doc;
  page: Page;
  selected: Layer[];
  unit: Unit;
  setUnit: (u: Unit) => void;
  /** live update, no history */
  patchLive: (id: string, patch: Partial<Layer>) => void;
  /** history lifecycle around live updates */
  begin: (label: string) => void;
  end: () => void;
  /** atomic committed edit (clicks, selects, one-shot values) */
  commitLayer: (id: string, patch: Partial<Layer>, label: string) => void;
  commitFill: (id: string, fill: Fill, label: string) => void;
  commitRun: (id: string, patch: Partial<TextLayer['runs'][number]>, label: string) => void;
  commitFx: (id: string, fx: Effect[], label: string) => void;
  commitPage: (fn: (p: Page) => Page, label: string) => void;
  commitDoc: (fn: (d: Doc) => Doc, label: string) => void;
  zOp: (dir: 'front' | 'back' | 'forward' | 'backward') => void;
  alignOp: (kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') => void;
  cropOn: boolean;
  onCropToggle: (id: string) => void;
  distOp: (axis: 'h' | 'v') => void;
  onRemove: () => void;
}

const hexOk = (v: string) => /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);

function Row({ children }: { children: React.ReactNode }) {
  return <div className="p-row">{children}</div>;
}

function Num({ label, value, onInput, step = 1, min, disabled }: { label: string; value: number; onInput: (v: number) => void; step?: number; min?: number; disabled?: boolean }) {
  const [txt, setTxt] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setTxt(String(value));
  }, [value]);
  const send = (raw: string) => {
    const v = Number(raw);
    if (!Number.isNaN(v)) onInput(min != null ? Math.max(min, v) : v);
  };
  return (
    <label className="p-num">
      <span>{label}</span>
      <input
        type="number"
        value={txt}
        step={step}
        min={min}
        disabled={disabled}
        onFocus={() => (focused.current = true)}
        onChange={(e) => {
          setTxt(e.target.value);
          send(e.target.value);
        }}
        onBlur={() => {
          focused.current = false;
          setTxt(String(value));
        }}
      />
    </label>
  );
}

function Slider({ label, value, min, max, step, onLive, begin, end, fmt }: { label: string; value: number; min: number; max: number; step: number; onLive: (v: number) => void; begin: (l: string) => void; end: () => void; fmt?: (v: number) => string }) {
  const active = useRef(false);
  const timer = useRef(0);
  const start = () => {
    if (!active.current) {
      begin(label);
      active.current = true;
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (active.current) {
        end();
        active.current = false;
      }
    }, 500);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <label className="p-slider">
      <span>{label}{fmt ? ` ${fmt(value)}` : ''}</span>
      <input type="range" min={min} max={max} step={step} value={value} onPointerDown={start} onKeyDown={start} onChange={(e) => { start(); onLive(Number(e.target.value)); }} />
    </label>
  );
}

function ColorInk({ label, value, onPick, brand }: { label: string; value: string; onPick: (c: string) => void; brand: string[] }) {
  return (
    <div className="p-ink">
      <label className="p-color">
        <input type="color" value={hexOk(value) ? value.slice(0, 7) : '#000000'} onChange={(e) => onPick(e.target.value)} aria-label={label} />
        <input className="p-hex" value={value} onChange={(e) => hexOk(e.target.value) && onPick(e.target.value)} spellCheck={false} aria-label={`${label} hex`} />
      </label>
      {brand.length > 0 && (
        <span className="p-swatches">
          {brand.map((c) => (
            <button key={c} type="button" className="p-swatch" style={{ background: c }} onClick={() => onPick(c)} aria-label={c} />
          ))}
        </span>
      )}
    </div>
  );
}

const FILL_KINDS: Fill['k'][] = ['solid', 'linear', 'radial', 'none'];

function DocName({ doc, onRename, t }: { doc: Doc; onRename: (name: string) => void; t: PanelProps['t'] }) {
  const [v, setV] = useState(doc.name);
  useEffect(() => setV(doc.name), [doc.name]);
  return (
    <input
      className="p-name"
      value={v}
      aria-label={t('studio.p.name')}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() && v !== doc.name && onRename(v.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

export function Panel(q: PanelProps) {
  const { t, doc, page, selected, unit } = q;
  const single = selected.length === 1 ? selected[0]! : null;
  const [fontList, setFontList] = useState(() => listFonts());
  const fontFileRef = useRef<HTMLInputElement>(null);

  /* the studio keeps its own font registry state in sync with type-studio's */
  useEffect(() => {
    void initFonts().then(() => {
      for (const f of listFonts()) registerFontFamily(f.name, fontStack(f.name));
      setFontList(listFonts());
    });
  }, []);

  const brand = useMemo(() => [...(doc.brand?.colors ?? [])], [doc.brand]);
  const live = (patch: Partial<Layer>) => {
    for (const l of selected) q.patchLive(l.id, patch);
  };
  const begin = q.begin;
  const end = q.end;

  /* ------------------------------- helpers -------------------------------- */

  const editFill = (l: ShapeLayer, f: Fill) => q.commitFill(l.id, f, 'fill');
  const run = (l: TextLayer) => l.runs[0] ?? { text: '', font: 'inter', size: 16, weight: 400, italic: false, underline: false, strike: false, color: '#111111' };
  const editRun = (l: TextLayer, patch: Partial<TextLayer['runs'][number]>, label: string) => {
    q.commitRun(l.id, patch, label);
    registerFontFamily(patch.font ?? run(l).font, fontStack(patch.font ?? run(l).font));
  };
  const setFx = (l: Layer, fx: Effect[], label: string) => q.commitFx(l.id, fx, label);

  const addFx = (l: Layer, kind: Effect['k']) => {
    const def: Effect =
      kind === 'shadow' ? { k: 'shadow', x: 4, y: 6, b: 14, c: 'rgba(0,0,0,0.45)' } :
      kind === 'outline' ? { k: 'outline', w: 3, c: '#00e5ff' } :
      kind === 'glow' ? { k: 'glow', b: 18, c: '#00e5ff' } :
      { k: 'highlight', c: '#ffe66d', pad: 6 };
    setFx(l, [...l.fx.filter((f) => f.k !== kind), def], 'add effect');
  };

  /* ------------------------------ geometry -------------------------------- */

  const geo = (
    <fieldset className="p-sec">
      <legend>{t('studio.p.geometry')}</legend>
      <Row>
        <Num label={t('studio.p.x')} value={fromPx(Math.round(single?.x ?? 0), unit)} onInput={(v) => live({ x: toPx(v, unit) })} disabled={!single} />
        <Num label={t('studio.p.y')} value={fromPx(Math.round(single?.y ?? 0), unit)} onInput={(v) => live({ y: toPx(v, unit) })} disabled={!single} />
        <Num label={t('studio.p.w')} value={fromPx(Math.round(single?.w ?? 0), unit)} onInput={(v) => live({ w: Math.max(1, toPx(v, unit)) })} min={1} disabled={!single} />
        <Num label={t('studio.p.h')} value={fromPx(Math.round(single?.h ?? 0), unit)} onInput={(v) => live({ h: Math.max(1, toPx(v, unit)) })} min={1} disabled={!single} />
      </Row>
      <Row>
        <Num label={t('studio.p.rot')} value={Math.round(single?.rotation ?? 0)} onInput={(v) => live({ rotation: v })} disabled={!single} />
        <select value={unit} onChange={(e) => q.setUnit(e.target.value as Unit)} aria-label={t('studio.p.unit')}>
          <option value="px">px</option>
          <option value="mm">mm</option>
          <option value="cm">cm</option>
          <option value="in">in</option>
        </select>
      </Row>
      <Row>
        <button type="button" className="p-btn" onClick={() => q.zOp('front')}>{t('studio.p.front')}</button>
        <button type="button" className="p-btn" onClick={() => q.zOp('backward')}>{t('studio.p.back1')}</button>
        <button type="button" className="p-btn" onClick={() => q.zOp('forward')}>{t('studio.p.fwd1')}</button>
        <button type="button" className="p-btn" onClick={() => q.zOp('back')}>{t('studio.p.back')}</button>
        {single && (
          <>
            <button type="button" className={`p-btn ${single.locked ? 'is-on' : ''}`} onClick={() => q.commitLayer(single.id, { locked: !single.locked }, 'lock')} title={t('studio.p.lock')}><Icon n="lock" /></button>
            <button type="button" className={`p-btn ${single.hidden ? 'is-on' : ''}`} onClick={() => q.commitLayer(single.id, { hidden: !single.hidden }, 'hide')} title={t('studio.p.hide')}>{single.hidden ? <Icon n="eyeOff" /> : <Icon n="eye" />}</button>
          </>
        )}
        {selected.length > 0 && <button type="button" className="p-btn p-btn--danger" onClick={q.onRemove}>{t('studio.p.del')}</button>}
      </Row>
      <Slider label={t('studio.p.opacity')} value={Math.round((single?.opacity ?? 1) * 100)} min={0} max={100} step={1} onLive={(v) => live({ opacity: v / 100 })} begin={begin} end={end} fmt={(v) => `${v}%`} />
      {selected.length > 0 && (
        <Row>
          {([['left', 'alignL'], ['hcenter', 'alignC'], ['right', 'alignR'], ['top', 'alignT'], ['vcenter', 'alignM'], ['bottom', 'alignB']] as const satisfies readonly (readonly [string, IconName])[]).map(([k, gl]) => (
            <button key={k} type="button" className="p-btn" onClick={() => q.alignOp(k)} title={t(`studio.p.al.${k}`)} aria-label={t(`studio.p.al.${k}`)}><Icon n={gl} /></button>
          ))}
          {selected.length >= 3 && (
            <>
              <button type="button" className="p-btn" onClick={() => q.distOp('h')} title={t('studio.p.dist.h')}><Icon n="distH" /></button>
              <button type="button" className="p-btn" onClick={() => q.distOp('v')} title={t('studio.p.dist.v')}><Icon n="distV" /></button>
            </>
          )}
        </Row>
      )}
      <Row>
        <span className="p-lbl">{t('studio.p.blend')}</span>
        <select value={single?.blend ?? 'normal'} disabled={!single} onChange={(e) => single && q.commitLayer(single.id, { blend: e.target.value as BlendMode }, 'blend')} aria-label={t('studio.p.blend')}>
          {(['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten'] as const).map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </Row>
    </fieldset>
  );

  /* --------------------------------- text --------------------------------- */

  let textSec: React.ReactNode = null;
  if (single?.type === 'text') {
    const l = single;
    const r = run(l);
    textSec = (
      <fieldset className="p-sec">
        <legend>{t('studio.p.type')}</legend>
        <Row>
          <select value={r.font} onChange={(e) => editRun(l, { font: e.target.value }, 'font')} aria-label={t('studio.p.font')}>
            <option value="inter">Inter</option>
            {fontList.map((f) => <option key={f.name} value={f.name}>{f.name}{f.custom ? ' +' : ''}</option>)}
          </select>
          <button type="button" className="p-btn" onClick={() => fontFileRef.current?.click()} title={t('studio.p.fontadd')}>+Aa</button>
          <input ref={fontFileRef} type="file" accept=".ttf,.otf,.woff,.woff2" hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              void addFontFile(f, f.name).then((name) => {
                registerFontFamily(name, fontStack(name));
                setFontList(listFonts());
                editRun(l, { font: name }, 'font');
              }).catch(() => {});
              e.target.value = '';
            }} />
        </Row>
        <Row>
          <Num label={t('studio.p.size')} value={r.size} min={1} onInput={(v) => editRun(l, { size: v }, 'size')} />
          <select value={String(r.weight)} onChange={(e) => editRun(l, { weight: Number(e.target.value) }, 'weight')} aria-label={t('studio.p.weight')}>
            {[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </Row>
        <Row>
          {([['H1', 56, 800], ['H2', 40, 800], ['H3', 30, 700], ['H4', 22, 700], ['H5', 17, 600], ['P', 15, 400]] as const).map(([gl, size, weight]) => (
            <button key={gl} type="button" className={`p-btn ${r.size === size ? 'is-on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => editRun(l, { size, weight }, 'heading')} title={gl === 'P' ? t('studio.p.para') : gl} data-testid={`studio-h${gl}`}>
              {gl === 'P' ? <span style={{ fontFamily: 'serif', fontStyle: 'italic' }}>P</span> : gl}
            </button>
          ))}
        </Row>
        <Row>
          <button type="button" className={`p-btn ${(r.weight ?? 400) >= 600 ? 'is-on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => editRun(l, { weight: (r.weight ?? 400) >= 600 ? 400 : 700 }, 'bold')}><b>B</b></button>
          <button type="button" className={`p-btn ${r.italic ? 'is-on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => editRun(l, { italic: !r.italic }, 'italic')}><i>I</i></button>
          <button type="button" className={`p-btn ${r.underline ? 'is-on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => editRun(l, { underline: !!r.underline }, 'underline')}><u>U</u></button>
          <button type="button" className={`p-btn ${r.strike ? 'is-on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => editRun(l, { strike: !!r.strike }, 'strike')}><s>S</s></button>
          {([['left', 'textL'], ['center', 'textC'], ['right', 'textR'], ['justify', 'textJ']] as const satisfies readonly (readonly [string, IconName])[]).map(([a, gl]) => (
            <button key={a} type="button" className={`p-btn ${l.align === a ? 'is-on' : ''}`} onClick={() => q.commitLayer(l.id, { align: a }, 'align')} aria-label={a}><Icon n={gl} /></button>
          ))}
        </Row>
        <Row>
          <ColorInk label={t('studio.p.color')} value={r.color} brand={brand} onPick={(c) => editRun(l, { color: c }, 'color')} />
        </Row>
        <Row>
          <label className="p-check"><input type="checkbox" checked={!!r.grad} onChange={(e) => editRun(l, { grad: e.target.checked ? { a: 90, s: [r.color, '#00e5ff'] } : undefined }, 'gradient')} /> {t('studio.p.grad')}</label>
          {r.grad && <ColorInk label="2" value={r.grad.s[1] ?? '#00e5ff'} brand={[]} onPick={(c) => editRun(l, { grad: { a: r.grad!.a, s: [r.grad!.s[0] ?? r.color, c] } }, 'gradient')} />}
        </Row>
        <Slider label={t('studio.p.lh')} value={l.lh} min={0.8} max={2.4} step={0.05} onLive={(v) => { q.patchLive(l.id, { lh: v } as Partial<Layer>); }} begin={begin} end={end} fmt={(v) => v.toFixed(2)} />
        <Slider label={t('studio.p.ls')} value={l.ls} min={-3} max={14} step={0.5} onLive={(v) => { q.patchLive(l.id, { ls: v } as Partial<Layer>); }} begin={begin} end={end} fmt={(v) => `${v}px`} />
        <Row>
          {([['top', 'vTop'], ['middle', 'vMid'], ['bottom', 'vBot']] as const satisfies readonly (readonly [string, IconName])[]).map(([v, gl]) => (
            <button key={v} type="button" className={`p-btn ${l.vAlign === v ? 'is-on' : ''}`} onClick={() => q.commitLayer(l.id, { vAlign: v }, 'valign')} aria-label={v}><Icon n={gl} /></button>
          ))}
          <select value={l.dir} onChange={(e) => q.commitLayer(l.id, { dir: e.target.value as TextLayer['dir'] }, 'dir')} aria-label={t('studio.p.dir')}>
            <option value="auto">{t('studio.p.dirauto')}</option>
            <option value="ltr">LTR</option>
            <option value="rtl">RTL</option>
          </select>
          <label className="p-check"><input type="checkbox" checked={l.autoFit} onChange={(e) => q.commitLayer(l.id, { autoFit: e.target.checked }, 'autofit')} /> {t('studio.p.fit')}</label>
        </Row>
      </fieldset>
    );
  }

  /* --------------------------------- shape -------------------------------- */

  let shapeSec: React.ReactNode = null;
  if (single?.type === 'shape') {
    const l = single;
    const f = l.fill;
    shapeSec = (
      <fieldset className="p-sec">
        <legend>{t('studio.p.fill')}</legend>
        <Row>
          {FILL_KINDS.map((k) => (
            <button key={k} type="button" className={`p-btn ${f.k === k ? 'is-on' : ''}`} onClick={() => {
              const next: Fill = k === 'solid' ? { k: 'solid', c: f.k === 'solid' ? f.c : '#00e5ff' } : k === 'linear' ? { k: 'linear', a: 90, s: ['#0ea5e9', '#111111'] } : k === 'radial' ? { k: 'radial', s: ['#00e5ff', 'transparent'] } : { k: 'none' };
              editFill(l, next);
            }}>{t(`studio.p.f.${k}`)}</button>
          ))}
        </Row>
        {f.k === 'solid' && <ColorInk label={t('studio.p.color')} value={f.c} brand={brand} onPick={(c) => editFill(l, { k: 'solid', c })} />}
        {(f.k === 'linear' || f.k === 'radial') && (
          <>
            <Row>
              {f.s.map((c, i) => (
                <input key={i} type="color" className="p-colorbig" value={c === 'transparent' ? '#00000000' : c} onChange={(e) => { const s = [...f.s]; s[i] = e.target.value; editFill(l, { ...f, s } as Fill); }} aria-label={`${t('studio.p.stop')} ${i + 1}`} />
              ))}
              <button type="button" className="p-btn" onClick={() => { const s: string[] = f.s.length < 3 ? [...f.s, '#ffffff'] : f.s.slice(0, 2); editFill(l, { ...(f as Fill & { a?: number }), s } as Fill); }}>±</button>
            </Row>
            {f.k === 'linear' && (
              <Slider label={t('studio.p.angle')} value={f.a} min={0} max={360} step={5} onLive={(a) => { q.patchLive(l.id, { fill: { ...f, a } } as unknown as Partial<Layer>); }} begin={begin} end={end} fmt={(v) => `${v}°`} />
            )}
          </>
        )}
      </fieldset>
    );
    shapeSec = (
      <>
        {shapeSec}
        <fieldset className="p-sec">
          <legend>{t('studio.p.stroke')}</legend>
          <Row>
            <button type="button" className={`p-btn ${l.stroke ? 'is-on' : ''}`} onClick={() => editFillStroke(l, l.stroke ? null : { c: brand[0] ?? '#111111', w: 3 })}>{l.stroke ? t('studio.p.on') : t('studio.p.off')}</button>
            {l.stroke && <ColorInk label={t('studio.p.color')} value={l.stroke.c} brand={brand} onPick={(c) => q.commitLayer(l.id, { stroke: { c, w: l.stroke!.w } } as Partial<Layer>, 'stroke')} />}
          </Row>
          {l.stroke && <Slider label={t('studio.p.width')} value={l.stroke.w} min={1} max={40} step={1} onLive={(w) => q.patchLive(l.id, { stroke: { c: l.stroke!.c, w } } as unknown as Partial<Layer>)} begin={begin} end={end} fmt={(v) => `${v}px`} />}
          {(l.path === 'rect') && <Num label={t('studio.p.radius')} value={l.radius} min={0} onInput={(v) => q.commitLayer(l.id, { radius: v } as Partial<Layer>, 'radius')} />}
          {(l.path === 'star' || l.path === 'polygon') && <Num label={l.path === 'star' ? t('studio.p.points') : t('studio.p.sides')} value={l.sides} min={3} onInput={(v) => q.commitLayer(l.id, { sides: v } as Partial<Layer>, 'sides')} />}
        </fieldset>
      </>
    );
  }

  function editFillStroke(l: ShapeLayer, stroke: ShapeLayer['stroke']): void {
    q.commitLayer(l.id, { stroke } as unknown as Partial<Layer>, 'stroke');
  }

  /* --------------------------------- image -------------------------------- */

  let imgSec: React.ReactNode = null;
  if (single?.type === 'image') {
    const l: ImageLayer = single;
    const adj = l.adj ?? {};
    const liveAdj = (patch: Partial<NonNullable<ImageLayer['adj']>>) => q.patchLive(l.id, { adj: { ...adj, ...patch } } as Partial<Layer>);
    imgSec = (
      <fieldset className="p-sec">
        <legend>{t('studio.p.image')}</legend>
        <Row>
          {(['fill', 'fit', 'stretch'] as const).map((fk) => (
            <button key={fk} type="button" className={`p-btn ${l.fit === fk ? 'is-on' : ''}`} onClick={() => q.commitLayer(l.id, { fit: fk } as Partial<Layer>, 'fit')}>{t(`studio.p.imgfit.${fk}`)}</button>
          ))}
          <button type="button" className="p-btn" onClick={() => q.commitLayer(l.id, { flipX: !l.flipX } as Partial<Layer>, 'flip')} title={t('studio.p.flipx')}><Icon n="flipX" /></button>
          <button type="button" className="p-btn" onClick={() => q.commitLayer(l.id, { flipY: !l.flipY } as Partial<Layer>, 'flip')} title={t('studio.p.flipy')}><Icon n="flipY" /></button>
        </Row>
        <Num label={t('studio.p.radius')} value={l.radius} min={0} onInput={(v) => q.commitLayer(l.id, { radius: v } as Partial<Layer>, 'radius')} />
        <Row>
          <button type="button" className={`p-btn ${q.cropOn ? 'is-on' : ''}`} onClick={() => q.onCropToggle(l.id)} aria-pressed={q.cropOn}>{t('studio.p.cropmode')}</button>
        </Row>
        <Row>
          <span className="p-hint">{t('studio.p.crop')}</span>
          {(['l', 't', 'r', 'b'] as const).map((k) => (
            <Num key={k} label={k.toUpperCase()} value={Math.round((l.crop?.[k] ?? 0) * 100)} min={0} onInput={(v) => q.commitLayer(l.id, { crop: { l: 0, t: 0, r: 0, b: 0, ...l.crop, [k]: Math.min(0.9, Math.max(0, v / 100)) } } as Partial<Layer>, 'crop')} />
          ))}
          {l.crop && (
            <button type="button" className="p-btn" onClick={() => q.commitLayer(l.id, { crop: undefined } as Partial<Layer>, 'uncrop')}>×</button>
          )}
        </Row>
        <Slider label={t('studio.p.br')} value={adj.br ?? 1} min={0.2} max={2} step={0.02} onLive={(v) => liveAdj({ br: v })} begin={begin} end={end} fmt={(v) => v.toFixed(2)} />
        <Slider label={t('studio.p.co')} value={adj.co ?? 1} min={0.2} max={2} step={0.02} onLive={(v) => liveAdj({ co: v })} begin={begin} end={end} fmt={(v) => v.toFixed(2)} />
        <Slider label={t('studio.p.sa')} value={adj.sa ?? 1} min={0} max={1.8} step={0.02} onLive={(v) => liveAdj({ sa: v })} begin={begin} end={end} fmt={(v) => v.toFixed(2)} />
        <Slider label={t('studio.p.ga')} value={adj.ga ?? 0} min={0} max={1} step={0.05} onLive={(v) => liveAdj({ ga: v })} begin={begin} end={end} fmt={(v) => `${Math.round(v * 100)}%`} />
        <Slider label={t('studio.p.bl')} value={adj.bl ?? 0} min={0} max={24} step={0.5} onLive={(v) => liveAdj({ bl: v })} begin={begin} end={end} fmt={(v) => `${v}px`} />
        {(adj.br || adj.co || adj.sa || adj.ga || adj.bl) && (
          <Row><button type="button" className="p-btn" onClick={() => q.commitLayer(l.id, { adj: undefined } as Partial<Layer>, 'reset adj')}>{t('studio.p.reset')}</button></Row>
        )}
      </fieldset>
    );
  }

  /* -------------------------------- effects -------------------------------- */

  let fxSec: React.ReactNode = null;
  if (single) {
    const l = single;
    fxSec = (
      <fieldset className="p-sec">
        <legend>{t('studio.p.fx')}</legend>
        <Row>
          {(['shadow', 'outline', 'glow', 'highlight'] as const).map((k) => (
            <button key={k} type="button" className={`p-btn ${l.fx.some((f) => f.k === k) ? 'is-on' : ''}`} onClick={() => addFx(l, k)}>{t(`studio.p.fx.${k}`)}</button>
          ))}
        </Row>
        {l.fx.map((f, i) => (
          <div key={`${f.k}${i}`} className="p-fxrow">
            <span>{t(`studio.p.fx.${f.k}`)}</span>
            {'c' in f && f.c && !f.c.startsWith('rgba') && <input type="color" className="p-colorbig" value={f.c.slice(0, 7)} onChange={(e) => { const fx = [...l.fx]; fx[i] = { ...f, c: e.target.value } as Effect; setFx(l, fx, 'fx'); }} aria-label={t('studio.p.color')} />}
            {'b' in f && <input type="range" min={0} max={40} value={f.b} onChange={(e) => { const fx = [...l.fx]; fx[i] = { ...f, b: Number(e.target.value) } as Effect; setFx(l, fx, 'fx'); }} aria-label={t('studio.p.blur')} />}
            {f.k === 'outline' && <input type="range" min={1} max={20} value={f.w} onChange={(e) => { const fx = [...l.fx]; fx[i] = { ...f, w: Number(e.target.value) } as Effect; setFx(l, fx, 'fx'); }} aria-label={t('studio.p.width')} />}
            <button type="button" className="p-btn" onClick={() => setFx(l, l.fx.filter((_, j) => j !== i), 'del fx')}>×</button>
          </div>
        ))}
      </fieldset>
    );
  }

  /* --------------------------- nothing selected ---------------------------- */

  const pageSec = !single && (
    <fieldset className="p-sec">
      <legend>{t('studio.p.page')}</legend>
      <Row>
        <ColorInk label={t('studio.p.bg')} value={page.bg.k === 'solid' ? page.bg.c : '#ffffff'} brand={brand} onPick={(c) => q.commitPage((p) => ({ ...p, bg: { k: 'solid', c } }), 'page bg')} />
      </Row>
      <Row>
        <button type="button" className={`p-btn ${page.bg.k === 'linear' ? 'is-on' : ''}`} onClick={() => q.commitPage((p) => ({ ...p, bg: { k: 'linear', a: 135, s: ['#0b0b10', '#123a5e'] } }), 'page bg')}>{t('studio.p.grad')}</button>
      </Row>
      <p className="p-hint">{t('studio.p.pick')}</p>
    </fieldset>
  );

  /* ------------------------------- brand kit ------------------------------ */

  const colors: string[] = doc.brand?.colors ?? [];
  const setColors = (next: string[]) => q.commitDoc((d) => ({ ...d, brand: { colors: next, fonts: d.brand?.fonts ?? [], logos: d.brand?.logos ?? [] } }), 'brand');
  const currentColor = single?.type === 'text' ? run(single).color : single?.type === 'shape' && single.fill.k === 'solid' ? single.fill.c : null;
  const brandSec = (
    <fieldset className="p-sec">
      <legend>{t('studio.p.brand')}</legend>
      <div className="p-swatches p-swatches--kit">
        {colors.map((c) => (
          <span key={c} className="p-swatchwrap">
            <button type="button" className="p-swatch p-swatch--big" style={{ background: c }} onClick={() => { if (single?.type === 'text') editRun(single, { color: c }, 'brand'); else if (single?.type === 'shape') editFill(single, { k: 'solid', c }); }} aria-label={c} />
            <button type="button" className="p-kill" onClick={() => setColors(colors.filter((x) => x !== c))}>×</button>
          </span>
        ))}
        <button type="button" className="p-swatch p-swatch--add" onClick={() => currentColor && !colors.includes(currentColor) && setColors([...colors, currentColor])} title={t('studio.p.brandadd')}>+</button>
      </div>
    </fieldset>
  );

  /* --------------------------------- shell --------------------------------- */

  return (
    <aside className="studio__panel" data-testid="studio-panel">
      <DocName doc={doc} t={t} onRename={(name) => q.commitDoc((d) => ({ ...d, name }), 'rename')} />
      {selected.length > 1 && <p className="p-hint">{t('studio.p.multi')}</p>}
      {geo}
      {textSec}
      {shapeSec}
      {imgSec}
      {fxSec}
      {pageSec}
      {brandSec}
    </aside>
  );
}
