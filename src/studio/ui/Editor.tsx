import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Doc, Layer, TextLayer } from '../model/types';
import { pageOf, paintPage, type View, type Hooks } from '../render/renderer';
import { hitTest, handlesFor, pickHandle, resizeBox, rotateAngle, selectionBox, snapBox, toDoc, type Box, type HandleId } from '../edit/geometry';
import { guideAt, removeGuide, setGuide } from '../model/doc';

/* ---------------------------------------------------------------------------
   The editor canvas. React owns state + DOM; the canvas paints imperatively.
   Gestures batch undo steps (begin/commit/end). Rendering is rAF-driven and
   only runs while dirty or pending; a 120 ms idle timer upgrades the last
   frame from 'fast' (no shadows) to 'full'.
 ------------------------------------------------------------------------- */

export interface EditorProps {
  doc: Doc;
  pageId: string;
  hooks: Hooks;
  selection: string[];
  onSelect: (ids: string[]) => void;
  /** live gesture update: patch layers without touching history */
  patchLive: (patch: (doc: Doc) => Doc) => void;
  /** gesture lifecycle for the history batch */
  beginGesture: (label: string) => void;
  endGesture: () => void;
  onTextEdit: (layer: TextLayer) => void;
  view: View;
  setView: (v: View) => void;
  showGuides: boolean;
  snap: boolean;
}

type Mode =
  | { m: 'idle' }
  | { m: 'pan'; sx: number; sy: number; v0: View }
  | { m: 'move'; ids: string[]; start: Map<string, { x: number; y: number }>; px: number; py: number }
  | { m: 'resize'; id: string; handle: HandleId; box0: Box; px: number; py: number }
  | { m: 'rotate'; id: string; cx: number; cy: number }
  | { m: 'gguide'; axis: 'h' | 'v'; idx: number }
  | { m: 'marquee'; px: number; py: number; cur: Box; add: boolean };

export function Editor(p: EditorProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<Mode>({ m: 'idle' });
  const dirtyRef = useRef(true);
  const pendingRef = useRef(false);
  const rafRef = useRef(0);
  const [fast, setFast] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{ axis: 'h' | 'v'; pos: number }[]>([]);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const idleTimer = useRef(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; s0: number; c0: { x: number; y: number } } | null>(null);

  const page = useMemo(() => pageOf(p.doc, p.pageId), [p.doc, p.pageId]);
  const selLayers = useMemo(() => page.layers.filter((l) => p.selection.includes(l.id)), [page, p.selection]);
  const selBox = useMemo(() => (p.selection.length ? selectionBox(selLayers) : null), [selLayers, p.selection.length]);

  /* ------------------------------ render loop ----------------------------- */

  const draw = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, p.hooks.lowResource ? 1 : 2);
    const W = Math.round(size.w * dpr);
    const H = Math.round(size.h * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    // workspace backdrop
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-bg-secondary').trim() || '#101014';
    ctx.fillRect(0, 0, size.w, size.h);
    const view = p.view;
    pendingRef.current = paintPage(ctx, p.doc, page, view, p.hooks, !fast, size);
    // selection chrome on top (same transform)
    ctx.setTransform(view.scale * dpr, 0, 0, view.scale * dpr, view.tx * dpr, view.ty * dpr);
    if (p.showGuides) {
      ctx.strokeStyle = 'rgba(0,180,255,0.35)';
      ctx.lineWidth = 1 / view.scale;
      for (const g of page.guides ?? []) {
        ctx.beginPath();
        if (g.axis === 'h') {
          ctx.moveTo(0, g.pos);
          ctx.lineTo(p.doc.size.w, g.pos);
        } else {
          ctx.moveTo(g.pos, 0);
          ctx.lineTo(g.pos, p.doc.size.h);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(0,229,255,0.9)';
      for (const g of snapGuides) {
        ctx.beginPath();
        if (g.axis === 'h') {
          ctx.moveTo(-2000, g.pos);
          ctx.lineTo(p.doc.size.w + 2000, g.pos);
        } else {
          ctx.moveTo(g.pos, -2000);
          ctx.lineTo(g.pos, p.doc.size.h + 2000);
        }
        ctx.stroke();
      }
    }
    const marquee = modeRef.current;
    if (marquee.m === 'marquee') {
      ctx.strokeStyle = 'rgba(0,229,255,0.8)';
      ctx.fillStyle = 'rgba(0,229,255,0.08)';
      ctx.lineWidth = 1 / view.scale;
      ctx.fillRect(marquee.cur.x, marquee.cur.y, marquee.cur.w, marquee.cur.h);
      ctx.strokeRect(marquee.cur.x, marquee.cur.y, marquee.cur.w, marquee.cur.h);
    }
    if (selBox) {
      ctx.strokeStyle = 'rgba(0,229,255,0.95)';
      ctx.lineWidth = 1.5 / view.scale;
      ctx.strokeRect(selBox.x, selBox.y, selBox.w, selBox.h);
      if (p.selection.length === 1) {
        const s = 8 / view.scale;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(0,229,255,1)';
        ctx.lineWidth = 1.2 / view.scale;
        for (const hd of handlesFor(selBox, view.scale)) {
          if (hd.id === 'rot') {
            ctx.beginPath();
            ctx.arc(hd.x, hd.y, s * 0.7, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillRect(hd.x - s / 2, hd.y - s / 2, s, s);
            ctx.strokeRect(hd.x - s / 2, hd.y - s / 2, s, s);
          }
        }
      }
    }
  }, [p.doc, page, p.view, p.hooks, p.showGuides, p.selection.length, selBox, size, fast, snapGuides]);

  const step = useCallback(() => {
    rafRef.current = 0;
    if (dirtyRef.current || pendingRef.current) {
      dirtyRef.current = false;
      draw();
      window.clearTimeout(idleTimer.current);
      if (fast) idleTimer.current = window.setTimeout(() => setFast(false), 120);
      if (pendingRef.current) {
        // an image proxy is decoding: re-dirty shortly until it lands
        idleTimer.current = window.setTimeout(() => {
          dirtyRef.current = true;
          if (!rafRef.current) rafRef.current = requestAnimationFrame(step);
        }, 90);
      }
    }
  }, [draw, fast]);

  const invalidate = useCallback(() => {
    dirtyRef.current = true;
    if (!rafRef.current) rafRef.current = requestAnimationFrame(step);
  }, [step]);

  useEffect(() => {
    dirtyRef.current = true;
    if (!rafRef.current) rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, [step]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: Math.max(80, r.width), h: Math.max(80, r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ------------------------------- gestures ------------------------------- */

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const setLayer = useCallback(
    (id: string, patch: Partial<Layer>) => {
      const pageId = p.pageId;
      p.patchLive((doc) => ({
        ...doc,
        pages: doc.pages.map((pg) => (pg.id === pageId ? { ...pg, layers: pg.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) } : pg)),
      }));
    },
    [p],
  );

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    const pt = local(e);
    pointers.current.set(e.pointerId, pt);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d0: Math.hypot(a!.x - b!.x, a!.y - b!.y), s0: p.view.scale, c0: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } };
      modeRef.current = { m: 'idle' };
      return;
    }
    const d = toDoc(p.view, pt.x, pt.y);
    if (e.button === 1) {
      modeRef.current = { m: 'pan', sx: pt.x, sy: pt.y, v0: p.view };
      return;
    }
    if (selBox && p.selection.length === 1) {
      const h = pickHandle(selBox, p.view.scale, d.x, d.y);
      if (h === 'rot') {
        const l = selLayers[0]!;
        p.beginGesture('rotate');
        modeRef.current = { m: 'rotate', id: l.id, cx: l.x + l.w / 2, cy: l.y + l.h / 2 };
        return;
      }
      if (h) {
        const l = selLayers[0]!;
        p.beginGesture('resize');
        modeRef.current = { m: 'resize', id: l.id, handle: h, box0: { x: l.x, y: l.y, w: l.w, h: l.h }, px: d.x, py: d.y };
        return;
      }
    }
    const g = guideAt(page, d.x, d.y, 6 / p.view.scale);
    if (g && p.showGuides) {
      p.beginGesture('guide');
      modeRef.current = { m: 'gguide', axis: g.axis, idx: g.idx };
      return;
    }
    const hit = hitTest(page, d.x, d.y);
    if (hit) {
      let ids = p.selection;
      if (!p.selection.includes(hit.l.id)) ids = e.ctrlKey || e.metaKey ? [...p.selection, hit.l.id] : [hit.l.id];
      p.onSelect(ids);
      p.beginGesture('move');
      const start = new Map<string, { x: number; y: number }>();
      for (const l of page.layers) if (ids.includes(l.id)) start.set(l.id, { x: l.x, y: l.y });
      modeRef.current = { m: 'move', ids, start, px: d.x, py: d.y };
      invalidate();
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    p.onSelect([]);
    modeRef.current = { m: 'marquee', px: d.x, py: d.y, cur: { x: d.x, y: d.y, w: 0, h: 0 }, add: false };
    invalidate();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pt = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, pt);
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const k = d / pinch.current.d0;
      const s = Math.max(0.05, Math.min(8, pinch.current.s0 * k));
      const c = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
      const d0 = toDoc(p.view, pinch.current.c0.x, pinch.current.c0.y);
      p.setView({ scale: s, tx: c.x - d0.x * s, ty: c.y - d0.y * s });
      return;
    }
    const mode = modeRef.current;
    if (mode.m === 'idle') return;
    const d = toDoc(p.view, pt.x, pt.y);
    if (mode.m === 'pan') {
      p.setView({ ...mode.v0, tx: mode.v0.tx + (pt.x - mode.sx), ty: mode.v0.ty + (pt.y - mode.sy) });
      return;
    }
    setFast(true);
    if (mode.m === 'move') {
      const dx = d.x - mode.px;
      const dy = d.y - mode.py;
      const primary = mode.ids[0]!;
      const l0 = page.layers.find((l) => l.id === primary);
      const s0 = mode.start.get(primary);
      if (l0 && s0) {
        let nb = { x: s0.x + dx, y: s0.y + dy, w: l0.w, h: l0.h };
        if (p.snap) {
          const others = page.layers.filter((l) => !mode.ids.includes(l.id) && !l.hidden).map((l) => ({ x: l.x, y: l.y, w: l.w, h: l.h }));
          const guides: number[][] = [(page.guides ?? []).filter((g) => g.axis === 'v').map((g) => g.pos), (page.guides ?? []).filter((g) => g.axis === 'h').map((g) => g.pos)];
          const r = snapBox(nb, { page: { w: p.doc.size.w, h: p.doc.size.h }, others, guides, tol: 6 / p.view.scale, disabled: e.ctrlKey });
          nb = { ...nb, x: r.x, y: r.y };
          setSnapGuides(r.guides);
        }
        const ox = nb.x - s0.x;
        const oy = nb.y - s0.y;
        for (const id of mode.ids) {
          const st = mode.start.get(id);
          if (st) setLayer(id, { x: st.x + ox, y: st.y + oy });
        }
      }
      return;
    }
    if (mode.m === 'resize') {
      const box = resizeBox(mode.box0, mode.handle, d.x - mode.px, d.y - mode.py, e.shiftKey);
      setLayer(mode.id, { x: box.x, y: box.y, w: box.w, h: box.h });
      return;
    }
    if (mode.m === 'rotate') {
      const dd = toDoc(p.view, pt.x, pt.y);
      setLayer(mode.id, { rotation: rotateAngle(mode.cx, mode.cy, dd.x, dd.y, e.shiftKey) });
      return;
    }
    if (mode.m === 'gguide') {
      // a guide snaps to the page frame, its center and every layer edge
      const raw = mode.axis === 'h' ? d.y : d.x;
      const targets =
        mode.axis === 'h'
          ? [0, p.doc.size.h / 2, p.doc.size.h, ...page.layers.filter((l) => !l.hidden).flatMap((l) => [l.y, l.y + l.h / 2, l.y + l.h])]
          : [0, p.doc.size.w / 2, p.doc.size.w, ...page.layers.filter((l) => !l.hidden).flatMap((l) => [l.x, l.x + l.w / 2, l.x + l.w])];
      let best = raw;
      let bd = 5 / p.view.scale;
      for (const tg of targets) {
        const dd = Math.abs(raw - tg);
        if (dd < bd) {
          bd = dd;
          best = tg;
        }
      }
      p.patchLive((doc) => setGuide(doc, p.pageId, mode.idx, best));
      return;
    }
    if (mode.m === 'marquee') {
      mode.cur = { x: Math.min(mode.px, d.x), y: Math.min(mode.py, d.y), w: Math.abs(d.x - mode.px), h: Math.abs(d.y - mode.py) };
      const inside = page.layers.filter((l) => !l.locked && !l.hidden && l.x < mode.cur.x + mode.cur.w && l.x + l.w > mode.cur.x && l.y < mode.cur.y + mode.cur.h && l.y + l.h > mode.cur.y).map((l) => l.id);
      p.onSelect(inside);
      invalidate();
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const mode = modeRef.current;
    if (mode.m !== 'idle' && mode.m !== 'pan' && mode.m !== 'marquee') p.endGesture();
    if (mode.m === 'marquee') invalidate();
    modeRef.current = { m: 'idle' };
    setSnapGuides([]);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const pt = local(e);
    const d = toDoc(p.view, pt.x, pt.y);
    const g = guideAt(page, d.x, d.y, 8 / p.view.scale);
    if (g && p.showGuides) {
      // one history step: begin -> patch -> end
      p.beginGesture('del guide');
      p.patchLive((doc) => removeGuide(doc, p.pageId, g.idx));
      p.endGesture();
      return;
    }
    const hit = hitTest(page, d.x, d.y);
    if (hit && hit.l.type === 'text') p.onTextEdit(hit.l as TextLayer);
  };

  const onWheel = (e: React.WheelEvent) => {
    const pt = local(e);
    if (e.ctrlKey || e.metaKey) {
      // pinch-zoom on trackpads, explicit zoom with the key held
      const s = Math.max(0.05, Math.min(8, p.view.scale * Math.exp(-e.deltaY * 0.01)));
      const d = toDoc(p.view, pt.x, pt.y);
      p.setView({ scale: s, tx: pt.x - d.x * s, ty: pt.y - d.y * s });
    } else {
      p.setView({ ...p.view, tx: p.view.tx - e.deltaX, ty: p.view.ty - e.deltaY });
    }
  };

  /* keyboard: nudge/delete handled by the app (window scope) so they work
     while the canvas is not focused. */

  return (
    <div ref={wrapRef} className="studio-canvas" style={{ touchAction: 'none' }} data-testid="studio-canvas">
      <canvas
        ref={canvasRef}
        style={{ width: size.w, height: size.h, display: 'block' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
      />
    </div>
  );
}

/** Fit a doc into a viewport with margin. */
export function fitView(doc: Doc, vp: { w: number; h: number }): View {
  const s = Math.min((vp.w - 48) / doc.size.w, (vp.h - 48) / doc.size.h);
  const scale = Math.max(0.05, Math.min(4, s));
  return { scale, tx: (vp.w - doc.size.w * scale) / 2, ty: (vp.h - doc.size.h * scale) / 2 };
}
