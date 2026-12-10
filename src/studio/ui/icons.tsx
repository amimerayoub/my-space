import type { ReactElement } from 'react';

/* ---------------------------------------------------------------------------
   Studio toolbar/panel icons: inline 16px SVG strokes on currentColor.
   No emoji, no exotic Unicode glyphs (many render as tofu boxes depending on
   the OS font set). Letters (T, PNG, PDF) stay as text.
 ------------------------------------------------------------------------- */

export type IconName =
  | 'rect' | 'circle' | 'image' | 'template' | 'magnet' | 'ruler' | 'panel'
  | 'undo' | 'redo' | 'fit' | 'save' | 'collab' | 'chevL' | 'chevR'
  | 'lock' | 'eye' | 'eyeOff'
  | 'alignL' | 'alignC' | 'alignR' | 'alignT' | 'alignM' | 'alignB'
  | 'distH' | 'distV'
  | 'textL' | 'textC' | 'textR' | 'textJ'
  | 'vTop' | 'vMid' | 'vBot'
  | 'flipX' | 'flipY' | 'grad';

const P: Record<IconName, ReactElement> = {
  rect: <rect x="2.5" y="3.5" width="11" height="9" rx="1.5" />,
  circle: <circle cx="8" cy="8" r="5.5" />,
  image: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <circle cx="5.8" cy="6.4" r="1.1" />
      <path d="M3.5 11.5l3.3-3.1 2.6 2.4 2-1.8 1.1 1.2" />
    </>
  ),
  template: (
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="1" />
      <path d="M2 6.5h12M5 10.5h6" />
    </>
  ),
  magnet: (
    <>
      <path d="M4 3v5a4 4 0 0 0 8 0V3" />
      <path d="M4 6.5h3M9 6.5h3" />
    </>
  ),
  ruler: (
    <>
      <rect x="1.5" y="5.5" width="13" height="5" rx="1" />
      <path d="M4 5.5v2M7 5.5v3M10 5.5v2M13 5.5v3" />
    </>
  ),
  panel: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1" />
      <path d="M9.5 3v10" />
    </>
  ),
  undo: (
    <>
      <path d="M6 4.5 3 7.5l3 3" />
      <path d="M3 7.5h7a3.5 3.5 0 0 1 0 7H6.5" />
    </>
  ),
  redo: (
    <>
      <path d="M10 4.5l3 3-3 3" />
      <path d="M13 7.5H6a3.5 3.5 0 0 0 0 7h3.5" />
    </>
  ),
  fit: <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />,
  save: (
    <>
      <path d="M3 3h8l2 2v8H3z" />
      <path d="M5.5 3v3.5h5V3M5 9.5h6v4H5z" />
    </>
  ),
  collab: (
    <>
      <path d="M2.5 5.5h9M9.5 3l2.5 2.5-2.5 2.5" />
      <path d="M13.5 10.5h-9M6.5 8 4 10.5 6.5 13" />
    </>
  ),
  chevL: <path d="M10 3.5 5.5 8l4.5 4.5" />,
  chevR: <path d="M6 3.5 10.5 8 6 12.5" />,
  lock: (
    <>
      <rect x="3.5" y="7" width="9" height="6" rx="1" />
      <path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7" />
    </>
  ),
  eye: (
    <>
      <path d="M1.8 8S4 4.2 8 4.2 14.2 8 14.2 8 12 11.8 8 11.8 1.8 8 1.8 8Z" />
      <circle cx="8" cy="8" r="1.8" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M1.8 8S4 4.2 8 4.2 14.2 8 14.2 8 12 11.8 8 11.8 1.8 8 1.8 8Z" />
      <path d="M3 13.5 13 2.5" />
    </>
  ),
  alignL: (
    <>
      <path d="M2.5 3v10" />
      <rect x="5" y="4.5" width="8" height="3" />
      <rect x="5" y="8.5" width="5" height="3" />
    </>
  ),
  alignC: (
    <>
      <path d="M8 2v12" />
      <rect x="4" y="4.5" width="8" height="3" />
      <rect x="5.5" y="8.5" width="5" height="3" />
    </>
  ),
  alignR: (
    <>
      <path d="M13.5 3v10" />
      <rect x="3" y="4.5" width="8" height="3" />
      <rect x="6" y="8.5" width="5" height="3" />
    </>
  ),
  alignT: (
    <>
      <path d="M3 2.5h10" />
      <rect x="4.5" y="5" width="3" height="8" />
      <rect x="8.5" y="5" width="3" height="5" />
    </>
  ),
  alignM: (
    <>
      <path d="M2 8h12" />
      <rect x="4.5" y="4" width="3" height="8" />
      <rect x="8.5" y="5.5" width="3" height="5" />
    </>
  ),
  alignB: (
    <>
      <path d="M3 13.5h10" />
      <rect x="4.5" y="3" width="3" height="8" />
      <rect x="8.5" y="6" width="3" height="5" />
    </>
  ),
  distH: (
    <>
      <path d="M2.5 3v10M13.5 3v10" />
      <rect x="5.5" y="5" width="2.2" height="6" />
      <rect x="9.2" y="5" width="2.2" height="6" />
    </>
  ),
  distV: (
    <>
      <path d="M3 2.5h10M3 13.5h10" />
      <rect x="5" y="5.5" width="6" height="2.2" />
      <rect x="5" y="9.2" width="6" height="2.2" />
    </>
  ),
  textL: <path d="M2.5 4h11M2.5 8h7M2.5 12h9" />,
  textC: <path d="M2.5 4h11M4.5 8h7M3.5 12h9" />,
  textR: <path d="M2.5 4h11M6.5 8h7M4.5 12h9" />,
  textJ: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />,
  vTop: (
    <>
      <path d="M2.5 2.5h11" />
      <path d="M5 5v7M8 5v4.5M11 5v6" />
    </>
  ),
  vMid: (
    <>
      <path d="M2.5 8h11" />
      <path d="M5 4.5v7M8 6v4M11 3.5v9" />
    </>
  ),
  vBot: (
    <>
      <path d="M2.5 13.5h11" />
      <path d="M5 6v5M8 8.5v5M11 3.5v10" />
    </>
  ),
  flipX: (
    <>
      <path d="M8 2.5v11" />
      <path d="M6.2 5 3 8l3.2 3zM9.8 5 13 8l-3.2 3z" />
    </>
  ),
  flipY: (
    <>
      <path d="M2.5 8h11" />
      <path d="M5 6.2 8 3l3 3.2zM5 9.8 8 13l3-3.2z" />
    </>
  ),
  grad: (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
      <path d="M8 13.5v-11" />
      <path d="M8 2.5H3.5v11H8z" fill="currentColor" stroke="none" opacity="0.55" />
    </>
  ),
};

export function Icon({ n, s = 14 }: { n: IconName; s?: number }): ReactElement {
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className="studio-i"
    >
      {P[n]}
    </svg>
  );
}
