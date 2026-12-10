import type { DocSize, Unit } from './types';

/* Unit conversion. Internally everything is document px at 96 dpi
   (1 in = 96 px, 1 mm = 96/25.4 px). Print export multiplies by dpi/96. */

export const PX_PER: Record<Unit, number> = { px: 1, mm: 96 / 25.4, cm: (96 / 25.4) * 10, in: 96 };

export function toPx(v: number, unit: Unit): number {
  return Math.round(v * PX_PER[unit]);
}

export function fromPx(px: number, unit: Unit): number {
  const v = px / PX_PER[unit];
  return unit === 'px' ? Math.round(v) : Math.round(v * 100) / 100;
}

/** Physical size of the page in millimetres (96 doc px = 1 in, always).
    dpi only scales the RASTER export, not the physical page. */
export function printMm(size: DocSize): { w: number; h: number } {
  return { w: Math.round((size.w / PX_PER.mm) * 100) / 100, h: Math.round((size.h / PX_PER.mm) * 100) / 100 };
}

/** Raster pixel count when printing/rasterizing at the given dpi. */
export function rasterPx(px: number, dpi: number): number {
  return Math.round((px * dpi) / 96);
}

export function convertSize(size: DocSize, unit: Unit): DocSize {
  return { ...size, unit, w: fromPx(size.w, unit), h: fromPx(size.h, unit) };
}

export function fmtSize(size: DocSize): string {
  if (size.unit === 'px') return `${size.w} × ${size.h} px`;
  return `${size.w} × ${size.h} ${size.unit}`;
}

/** Landscape/portrait swap, expressed in the same unit. */
export function flipped(size: DocSize): DocSize {
  return { ...size, w: fromPx(size.h, size.unit), h: fromPx(size.w, size.unit) };
}
