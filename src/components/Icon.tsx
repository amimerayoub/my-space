import type { ReactNode, SVGProps } from 'react';

/* Line icon set: 24px grid, 1.75 stroke, round caps and joins, currentColor. */

const paths: Record<string, ReactNode> = {
  folder: <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2c.6 0 1.2.2 1.7.7l1.1 1.1c.4.4 1 .7 1.7.7h5.3A2.5 2.5 0 0 1 21 10v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17z" />,
  'folder-open': (
    <>
      <path d="M3 8V6.5A2.5 2.5 0 0 1 5.5 4h3.2c.6 0 1.2.3 1.7.7l1.1 1.1c.4.4 1 .7 1.7.7h5.3A2.5 2.5 0 0 1 21 9v1" />
      <path d="M3.6 19.4 5 11.9A2 2 0 0 1 7 10.3h13.2a1.4 1.4 0 0 1 1.4 1.7l-1 6a2 2 0 0 1-2 1.7H5a1.5 1.5 0 0 1-1.4-1.7z" />
    </>
  ),
  file: <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />,
  'file-text': (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />
      <path d="M9 13h6M9 16.5h4" />
    </>
  ),
  note: (
    <>
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3h9A2.5 2.5 0 0 1 19 5.5v8.7c0 .7-.3 1.3-.7 1.8l-3.8 3.8c-.5.5-1.1.7-1.8.7H7.5A2.5 2.5 0 0 1 5 18z" />
      <path d="M14 21v-4.5a1.5 1.5 0 0 1 1.5-1.5H19M9 8h6M9 11.5h4" />
    </>
  ),
  terminal: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M7 9.5 9.8 12 7 14.5M12.5 15h4" />
    </>
  ),
  calculator: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2.5" />
      <path d="M8.5 7h7M8.5 11h1M12 11h1M15.5 11h1M8.5 14.5h1M12 14.5h1M15.5 14.5h1M8.5 18h1M12 18h1M15.5 18h1" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  browser: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 9h18M6.5 6.5h.01M9 6.5h.01" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.4 3.8 5.5 3.8 9S14.5 18.6 12 21c-2.5-2.4-3.8-5.5-3.8-9S9.5 5.4 12 3z" />
    </>
  ),
  briefcase: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2.5" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l.8 12.2A2 2 0 0 0 8.8 21h6.4a2 2 0 0 0 2-1.8L18 7M10 11v6M14 11v6" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 4.5 4.5" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8.5a6 6 0 1 0-12 0c0 4.5-1.8 5.5-1.8 5.5h15.6S18 13 18 8.5z" />
      <path d="M10.3 18a2 2 0 0 0 3.4 0" />
    </>
  ),
  wifi: <path d="M2.5 8.8a15 15 0 0 1 19 0M5.5 12.4a10.5 10.5 0 0 1 13 0M8.5 16a6 6 0 0 1 7 0M12 19.5h.01" />,
  battery: (
    <>
      <rect x="2.5" y="8" width="17" height="9" rx="2.5" />
      <path d="M22 11.5v2.5M5.5 11v3M8.5 11v3M11.5 11v3" />
    </>
  ),
  volume: <path d="M4 10v4h3.5l4.5 4V6L7.5 10zM16.5 9.5a4 4 0 0 1 0 5M19 7a7.5 7.5 0 0 1 0 10" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />,
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18 2 2 0 0 0 1.6-3.2 2 2 0 0 1 1.5-3.3H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z" />
      <path d="M7.5 10h.01M10 6.8h.01M14 6.8h.01M16.5 10h.01" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="10.5" rx="2.5" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10M12 14v2.5" />
    </>
  ),
  power: <path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0" />,
  restart: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4.5V10h-5.5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  minimize: <path d="M6 12h12" />,
  maximize: <rect x="5.5" y="5.5" width="13" height="13" rx="2" />,
  restore: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2" />
      <path d="M5 15V6a1 1 0 0 1 1-1h9" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  'chevron-left': <path d="m14.5 6-6 6 6 6" />,
  'chevron-right': <path d="m9.5 6 6 6-6 6" />,
  'chevron-down': <path d="m6 9.5 6 6 6-6" />,
  'chevron-up': <path d="m6 14.5 6-6 6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.2 2.7 2.8L16 9.5" />
    </>
  ),
  play: <path d="M8 5.5v13l11-6.5z" />,
  pause: <path d="M9 5v14M15 5v14" />,
  image: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="m4 17 5-5 4.5 4.5L16 14l4 4" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V6l10-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="12" height="12" rx="2.5" />
      <path d="m15 10.5 5.5-3v9L15 13.5z" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  brush: (
    <>
      <path d="M14.5 4.5 19 9 9.5 18.5a3 3 0 0 1-2 .8l-3.2.2.2-3.2a3 3 0 0 1 .8-2z" />
      <path d="m12.5 6.5 4.5 4.5" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8.5h2.8L8.5 6h7L17.2 8.5H20a1.5 1.5 0 0 1 1.5 1.5v7A2 2 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-7A1.5 1.5 0 0 1 4 8.5z" />
      <circle cx="12" cy="13.5" r="3.2" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4" width="18" height="4.5" rx="1.5" />
      <path d="M4.5 8.5V19a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V8.5M10 12h4" />
    </>
  ),
  game: (
    <>
      <path d="M7.5 8h9a4.5 4.5 0 0 1 4.4 5.4l-.6 3.2A2.4 2.4 0 0 1 18 18.4l-1.7-2H7.7L6 18.4a2.4 2.4 0 0 1-2.3-1.8l-.6-3.2A4.5 4.5 0 0 1 7.5 8z" />
      <path d="M7 12v2M6 13h2M15.5 12.5h.01M17.5 14.5h.01" />
    </>
  ),
  code: <path d="m8.5 8-4.5 4 4.5 4M15.5 8l4.5 4-4.5 4M13.5 5l-3 14" />,
  key: (
    <>
      <circle cx="8" cy="8" r="4" />
      <path d="m10.8 10.8 8.2 8.2M16 16l2.5-2.5M19 19l2-2" />
    </>
  ),
  qr: (
    <>
      <rect x="3.5" y="3.5" width="6" height="6" rx="1" />
      <rect x="14.5" y="3.5" width="6" height="6" rx="1" />
      <rect x="3.5" y="14.5" width="6" height="6" rx="1" />
      <path d="M14.5 14.5h3v3h-3zM20.5 14.5v3M14.5 20.5h6" />
    </>
  ),
  hash: <path d="M9 4 7.5 20M16.5 4 15 20M4 9h16M3 15h16" />,
  dice: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 10v3.5h2.5M9.5 2.5h5" />
    </>
  ),
  snake: <path d="M4 8h10a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h12M4 8v2M18 20h2" />,
  mine: (
    <>
      <circle cx="12" cy="13" r="6" />
      <path d="M12 4v3M12 19v2M5 13H3M21 13h-2M7 7 5.5 5.5M17 7l1.5-1.5M9 10h.01M14 15h.01" />
    </>
  ),
  cards: (
    <>
      <rect x="7" y="4" width="12" height="16" rx="2" transform="rotate(8 13 12)" />
      <path d="M5 6.5v13a1.5 1.5 0 0 0 1.5 1.5H16" />
    </>
  ),
  memory: (
    <>
      <rect x="7" y="7" width="10" height="10" rx="1.5" />
      <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" />
    </>
  ),
  diff: <path d="M6 4v16M18 4v16M6 9h4M6 15h4M14 12h4" />,
  text: <path d="M5 6h14M5 12h14M5 18h9" />,
  tool: <path d="M14.5 6.5a4.5 4.5 0 0 0 5.7 5.7L21 21l-2 2-9-9a4.5 4.5 0 0 1-5.6-5.7l3 3 2.8-2.8-3-3a4.5 4.5 0 0 1 5.3 1z" />,
  star: <path d="m12 3.8 2.6 5.3 5.9.9-4.3 4.2 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 10l5.9-.9z" />,
  pin: <path d="M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7" />,
  download: <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M4 20h16" />,
  upload: <path d="M12 16V4M7.5 8.5 12 4l4.5 4.5M4 20h16" />,
  refresh: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4.5V10h-5.5" />,
  external: <path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  edit: <path d="M4 20h4L20 8l-4-4L4 16zM14.5 5.5l4 4" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a1 1 0 0 1 1-1h9" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6" cy="6.5" r="2.5" />
      <circle cx="6" cy="17.5" r="2.5" />
      <path d="M8.5 8 20 19M20 5 8.5 16" />
    </>
  ),
  save: (
    <>
      <path d="M5 4h11l4 4v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
      <path d="M8 4v6h7V4M8 16h8" />
    </>
  ),
  print: (
    <>
      <path d="M7 8V4h10v4M7 18H5a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2" />
      <rect x="7" y="14" width="10" height="6" rx="1" />
    </>
  ),
  more: <path d="M6 12h.01M12 12h.01M18 12h.01" />,
  monitor: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M9 20h6M12 16v4" />
    </>
  ),
  shield: <path d="M12 3 20 6v6c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V6zM9 12l2 2 4-4" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  warning: <path d="M12 4 21 19.5H3zM12 9.5v4M12 16.5h.01" />,
  error: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5M12 16h.01" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  layers: <path d="m12 3 9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5" />,
  zap: <path d="M13 2 4.5 13.5H11l-1 8.5 9-12H12.5z" />,
  sliders: <path d="M4 8h9M17 8h3M4 16h3M11 16h9M15 5v6M7 13v6" />,
  smartphone: <path d="M7 2.5h10a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 20V4A1.5 1.5 0 0 1 7 2.5Zm3 17h4" />,
  feather: <path d="M20.5 3.5c-6 0-11 2-14 7-1.7 2.8-2.2 5.8-2.5 9.5l2-2c3.5.4 6.5-.4 9-2.5 3.5-3 5.5-7.5 5.5-12ZM4 20 14 10" />,
  sparkles: <path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18 15.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" />,
  panel: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M15 4v16" />
    </>
  ),
  book: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5V5.5" />,
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  bug: (
    <>
      <rect x="7" y="8" width="10" height="12" rx="5" />
      <path d="M9 5.5 7.5 3M15 5.5 16.5 3M7 12H4M20 12h-3M7 16H4.5M19.5 16H17M12 8v12" />
    </>
  ),
  'arrow-left': <path d="M20 12H4M10 6l-6 6 6 6" />,
  'arrow-up': <path d="M12 20V4M6 10l6-6 6 6" />,
  'arrow-down': <path d="M12 4v16M6 14l6 6 6-6" />,
  'arrow-right': <path d="M4 12h16M14 6l6 6-6 6" />,
  eraser: (
    <>
      <path d="M8.5 20.5h11M4.2 16.3 12 8.5a2 2 0 0 1 2.8 0l3.9 3.9a2 2 0 0 1 0 2.8l-4.6 4.6H7.9a2 2 0 0 1-1.4-.6l-2.3-2.3a2 2 0 0 1 0-2.6z" />
      <path d="M9 11.5 15.5 18" />
    </>
  ),
  square: <rect x="4" y="4" width="16" height="16" rx="2" />,
  circle: <circle cx="12" cy="12" r="8" />,
  'eye-off': (
    <>
      <path d="M3 3l18 18" />
      <path d="M10.5 5.3A9.6 9.6 0 0 1 12 5.2c4.4 0 8 3.4 9.3 6.1a1 1 0 0 1 0 .8A12.6 12.6 0 0 1 16.5 16.8M7.8 7.9A9.9 9.9 0 0 0 2.7 12a1 1 0 0 0 0 .8C4 15.6 7.6 19 12 19a9.7 9.7 0 0 0 3.5-.6" />
      <path d="M9.9 10.2a3 3 0 0 0 4.1 4.2" />
    </>
  ),
  unlock: (
    <>
      <rect x="5.2" y="11" width="13.6" height="9" rx="2" />
      <path d="M8.5 11V7.8a3.5 3.5 0 0 1 6.8-1.2" />
    </>
  ),
  'align-left': <path d="M4 6h16M4 12h10M4 18h13" />,
  'align-center': <path d="M4 6h16M7 12h10M5.5 18h13" />,
  'align-right': <path d="M4 6h16M10 12h10M7 18h13" />,
  'rotate-cw': (
    <>
      <path d="M20 12a8 8 0 1 1-3.1-6.3" />
      <path d="M20 4v5h-5" />
    </>
  ),
  'rotate-ccw': (
    <>
      <path d="M4 12a8 8 0 1 0 3.1-6.3" />
      <path d="M4 4v5h5" />
    </>
  ),
  'flip-h': (
    <>
      <path d="M12 3v18" />
      <path d="M8.5 7 4 12l4.5 5zM15.5 7 20 12l-4.5 5z" />
    </>
  ),
  'flip-v': (
    <>
      <path d="M3 12h18" />
      <path d="M7 8.5 12 4l5 4.5zM7 15.5 12 20l5-4.5z" />
    </>
  ),
  undo: (
    <>
      <path d="M4 9h11a4.5 4.5 0 0 1 0 9H9" />
      <path d="M8 5 4 9l4 4" />
    </>
  ),
  redo: (
    <>
      <path d="M20 9H9a4.5 4.5 0 0 0 0 9h6" />
      <path d="M16 5l4 4-4 4" />
    </>
  ),
  merge: (
    <>
      <path d="M7 3v6a6 6 0 0 0 6 6h4" />
      <path d="M14 12.5 17.5 15 14 17.5" />
      <path d="M7 21v-6" />
    </>
  ),

};

export type IconName = keyof typeof paths;

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: string;
  size?: number;
  strokeWidth?: number;
  /** solid-fill variant (stars, selected markers) */
  filled?: boolean;
}

export function Icon({ name, size = 18, strokeWidth = 1.75, filled, className, ...rest }: IconProps) {
  const d = paths[name] ?? paths.file;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {d}
    </svg>
  );
}

/** App tile icon: gradient chip with the line glyph on top. */
export function AppTile({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span className="app-tile" style={{ width: size, height: size, borderRadius: size * 0.28 }}>
      <Icon name={name} size={size * 0.56} strokeWidth={1.6} />
    </span>
  );
}
