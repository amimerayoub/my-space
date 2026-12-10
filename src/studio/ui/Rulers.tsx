import { useEffect, useRef } from 'react';
import type { Guide, Layer, Unit } from '../model/types';
import { PX_PER } from '../model/units';
import type { View } from '../render/renderer';
import type { Doc } from '../model/types';

/* ---------------------------------------------------------------------------
   Document-unit rulers floating over the canvas (top + left strips). They
   read the same view matrix the editor paints with, so ticks track pan/zoom
   for free; a red marker shows the current selection's origin.
 ------------------------------------------------------------------------- */

const TH = 18; // strip thickness, screen px

/** major tick every `major` unit-values, ~90 screen px apart */
function niceStep(unit: Unit, scale: number): number {
  const raw = 90 / Math.max(0.01, scale * PX_PER[unit]);
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, raw))));
  for (const m of [1, 2, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

function paint(strip: HTMLCanvasElement, horiz: boolean, view: View, sel: Layer[], unit: Unit, dpr: number, guides: Guide[]): void {
  const len = horiz ? strip.clientWidth : strip.clientHeight;
  strip.width = Math.round((horiz ? len : TH) * dpr);
  strip.height = Math.round((horiz ? TH : len) * dpr);
  const ctx = strip.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--studio-ruler').trim() || '#141419';
  ctx.fillRect(0, 0, horiz ? len : TH, horiz ? TH : len);

  const o = (horiz ? view.tx : view.ty) - TH; // strip origin sits TH px into the body
  const k = view.scale * PX_PER[unit]; // screen px per unit value
  const at = (v: number) => o + v * k;

  const major = niceStep(unit, view.scale);
  const minor = major / (unit === 'px' ? (major >= 10 ? 5 : 2) : 5);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = `9px ${getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'monospace'}`;
  for (let v = Math.floor(-o / k / minor) * minor; at(v) <= len; v += minor) {
    const p = at(v);
    if (p < -2) continue;
    const isMajor = Math.abs(v / major - Math.round(v / major)) < 0.0001;
    ctx.beginPath();
    if (horiz) {
      ctx.moveTo(p, isMajor ? 6 : 12);
      ctx.lineTo(p, TH);
    } else {
      ctx.moveTo(isMajor ? 6 : 12, p);
      ctx.lineTo(TH, p);
    }
    ctx.stroke();
    if (isMajor && p > 3) {
      const lbl = String(Math.round(v));
      if (horiz) ctx.fillText(lbl, p + 2, 10);
      else {
        ctx.save();
        ctx.translate(11, p + 3);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(lbl, -ctx.measureText(lbl).width - 2, 0);
        ctx.restore();
      }
    }
  }
  // page origin
  ctx.strokeStyle = 'rgba(0,229,255,0.55)';
  ctx.beginPath();
  if (horiz) {
    ctx.moveTo(o, 0);
    ctx.lineTo(o, TH);
  } else {
    ctx.moveTo(0, o);
    ctx.lineTo(TH, o);
  }
  ctx.stroke();
  // selection origin marker
  if (sel.length) {
    const x0 = Math.min(...sel.map((l) => l.x));
    const y0 = Math.min(...sel.map((l) => l.y));
    ctx.fillStyle = '#ff5c5c';
    if (horiz) ctx.fillRect(at(x0 / PX_PER[unit]) - 1.5, 0, 3, 6);
    else ctx.fillRect(0, at(y0 / PX_PER[unit]) - 1.5, 6, 3);
  }
  // guide ticks
  ctx.fillStyle = 'rgba(0,229,255,0.9)';
  for (const g of guides) {
    const v = (g.axis === 'h' ? g.pos : g.pos) / PX_PER[unit];
    if (g.axis === 'h' && !horiz) ctx.fillRect(at(v) - 1, TH - 5, 2, 5);
    if (g.axis === 'v' && horiz) ctx.fillRect(TH - 5, at(v) - 1, 5, 2);
  }
}

export function Rulers({ view, doc, selection, unit, guides, onAddGuide }: { view: View; doc: Doc; selection: Layer[]; unit: Unit; guides: Guide[]; onAddGuide: (axis: 'h' | 'v', docPx: number) => void }) {
  void doc;
  const topRef = useRef<HTMLCanvasElement>(null);
  const leftRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (topRef.current) paint(topRef.current, true, view, selection, unit, dpr, guides);
    if (leftRef.current) paint(leftRef.current, false, view, selection, unit, dpr, guides);
  }, [view, selection, unit, guides]);

  const drop = (horiz: boolean) => (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const screen = (horiz ? e.clientX - r.left : e.clientY - r.top) + TH; // strips start TH px into the body
    const o = horiz ? view.tx : view.ty;
    onAddGuide(horiz ? 'v' : 'h', (screen - o) / view.scale);
  };

  return (
    <div className="studio__rulers" data-testid="studio-rulers">
      <span className="studio__ruler-corner" />
      <canvas ref={topRef} className="studio__ruler studio__ruler--h" onPointerDown={drop(true)} title="" />
      <canvas ref={leftRef} className="studio__ruler studio__ruler--v" onPointerDown={drop(false)} />
    </div>
  );
}
