import type { FrameKind } from '../engine/registry';

/* ---------------------------------------------------------------------------
   Frame Studio chrome painters. Pure CanvasRenderingContext2D drawing —
   previewed at proxy size, re-rendered full-size at export. frameLayout() is
   DOM-free and unit-tested; DRAWERS do the compositing.

   Compose flow (Studio): decode source bitmap(s) -> sized canvas per
   frameLayout -> fill bg/chrome -> draw image inside its rect -> encode.
   ------------------------------------------------------------------------- */

export interface FrameTheme {
  bg: string; // outer canvas background ('transparent' keeps alpha)
  chrome: string; // window bar / device body / gradient start
  accent: string; // badge / gradient second color
  title: string; // card headline / window title
  subtitle: string; // card below-line
  badge: string; // chip text (empty hides)
  caption: string; // polaroid handwriting
  url: string; // browser address / footer url
  pad: number; // outer padding px
  radius: number; // image corner radius px
  border: number; // border width px
  shadow: number; // blur px
  offsetY: number; // shadow drop px
  cols: number; // collage columns
  gap: number; // collage gap px
  textPct: number; // social card text zone width share
}

export const DEFAULT_THEME: FrameTheme = {
  bg: '#10141d',
  chrome: '#1d222e',
  accent: '#4f8cff',
  title: '',
  subtitle: '',
  badge: '',
  caption: '',
  url: 'your-site.com/preview',
  pad: 36,
  radius: 12,
  border: 12,
  shadow: 36,
  offsetY: 14,
  cols: 2,
  gap: 8,
  textPct: 46,
};

export interface Layout {
  w: number; // canvas
  h: number; // canvas
  ix: number; // image rect
  iy: number;
  iw: number;
  ih: number;
}

const L = (w: number, h: number, ix: number, iy: number, iw: number, ih: number): Layout => ({ w, h, ix, iy, iw, ih });
const clampi = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** composed canvas size + image rect for a kind, from source dims + theme */
export function frameLayout(kind: FrameKind, sw: number, sh: number, t: FrameTheme): Layout {
  const pad = clampi(t.pad, 0, 400);
  switch (kind) {
    case 'browser': {
      const bar = clampi(Math.max(40, sh * 0.06), 40, 90);
      return L(sw + pad * 2, sh + bar + pad * 2, pad, pad + bar, sw, sh);
    }
    case 'mac': {
      const bar = clampi(Math.max(46, sh * 0.07), 46, 100);
      return L(sw + pad * 2, sh + bar + pad * 2 + 24, pad, pad + bar, sw, sh);
    }
    case 'linux': {
      const bar = clampi(Math.max(38, sh * 0.05), 38, 80);
      return L(sw + pad * 2, sh + bar + pad * 2, pad, pad + bar, sw, sh);
    }
    case 'phone': {
      const bez = pad + 16;
      return L(sw + bez * 2, sh + bez * 2 + 28, bez, bez + 14, sw, sh);
    }
    case 'laptop': {
      const bez = clampi(pad * 0.5 + 12, 10, 60);
      const base = clampi(sw * 0.05 + 16, 18, 90);
      return L(sw + bez * 2, sh + bez * 2 + base, bez, bez, sw, sh);
    }
    case 'screenshot': {
      const foot = clampi(pad * 0.7, 12, 70);
      return L(sw + pad * 2, sh + pad * 2 + foot, pad, pad, sw, sh);
    }
    case 'polaroid': {
      const lip = clampi(pad * 1.6 + 12, 20, 160);
      return L(sw + lip * 2, sh + lip * 2 + lip * 1.1, lip, lip, sw, sh);
    }
    case 'border':
    case 'gradient':
      return L(sw + t.border * 2, sh + t.border * 2, clampi(t.border, 0, 400), clampi(t.border, 0, 400), sw, sh);
    case 'rounded':
      return L(sw, sh, 0, 0, sw, sh);
    case 'shadow': {
      const m = clampi(Math.max(t.shadow, t.border) + Math.abs(t.offsetY) + 8, 16, 400);
      return L(sw + m * 2, sh + m * 2 + Math.abs(t.offsetY), m, m, sw, sh);
    }
    case 'mirror':
      return L(sw, sh + clampi(sh * 0.55, 20, sh), 0, 0, sw, sh);
    case 'og':
      return L(1200, 630, Math.round((1200 * t.textPct) / 100), 44, Math.round(1200 * (1 - t.textPct / 100) - 44), 630 - 88);
    case 'card':
      return L(1600, 900, Math.round((1600 * t.textPct) / 100), 60, Math.round(1600 * (1 - t.textPct / 100) - 60), 900 - 120);
    case 'thumb':
      return L(1280, 720, 0, 0, 1280, 720);
    case 'grid':
      return gridLayout(t.cols, t.gap, sw, sh);
  }
}

/** square-cell collage of n images (equal cover cells, uniform gap, outer margin) */
export function gridLayout(n: number, gap: number, cellW?: number, cellH?: number): Layout {
  const count = clampi(n, 2, 9);
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const cell = Math.round(Math.max(90, Math.min(cellW ?? 520, cellH ?? 520)));
  const g = clampi(gap, 0, 80);
  return L(cols * cell + g * (cols + 1), rows * cell + g * (rows + 1), g, g, cell, cell);
}

/** cell rects for every image of a grid */
export function gridCells(l: Layout, n: number, gap: number): { x: number; y: number; w: number; h: number }[] {
  const count = clampi(n, 1, 9);
  const cols = Math.ceil(Math.sqrt(count));
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < count; i++) {
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    out.push({ x: l.ix + cx * (l.iw + gap), y: l.iy + cy * (l.ih + gap), w: l.iw, h: l.ih });
  }
  return out;
}

export interface DrawArgs {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  canvas: { width: number; height: number };
  layout: Layout;
  theme: FrameTheme;
  img: CanvasImageSource;
  /** source pixel size, for cover-crop math */
  sw: number;
  sh: number;
}

/* ------------------------------------------------------------- primitives */

function rr(c: DrawArgs['ctx'], x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + k, y);
  c.arcTo(x + w, y, x + w, y + h, k);
  c.arcTo(x + w, y + h, x, y + h, k);
  c.arcTo(x, y + h, x, y, k);
  c.arcTo(x, y, x + w, y, k);
  c.closePath();
}

function bg(a: DrawArgs) {
  if (a.theme.bg !== 'transparent') {
    a.ctx.fillStyle = a.theme.bg;
    a.ctx.fillRect(0, 0, a.canvas.width, a.canvas.height);
  }
}

function shadowCard(a: DrawArgs, w: number, h: number, ox = 0, oy = 0) {
  const { ctx, layout: l, theme: t } = a;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = t.shadow;
  ctx.shadowOffsetY = t.offsetY;
  rr(ctx, l.ix + ox, l.iy + oy, w, h, t.radius + 6);
  ctx.fillStyle = 'rgba(0,0,0,0.9)';
  ctx.fill();
  ctx.restore();
}

/** image drawn cover-cropped into the image rect, rounded corners */
function imageInto(a: DrawArgs) {
  const { ctx, layout: l, theme: t, sw, sh } = a;
  ctx.save();
  rr(ctx, l.ix, l.iy, l.iw, l.ih, t.radius);
  ctx.clip();
  // cover-fit: center-crop source into rect
  const s = Math.max(l.iw / sw, l.ih / sh);
  const cw = l.iw / s;
  const chh = l.ih / s;
  ctx.drawImage(a.img, (sw - cw) / 2, (sh - chh) / 2, cw, chh, l.ix, l.iy, l.iw, l.ih);
  ctx.restore();
}

function barRect(a: DrawArgs, variant: 'mac' | 'linux' | 'generic') {
  const barH = variant === 'linux' ? 34 : 42;
  return { barH, barTop: a.layout.iy - barH - 12 };
}

function windowCard(a: DrawArgs, variant: 'mac' | 'linux' | 'generic') {
  const { ctx, layout: l, theme: t } = a;
  const { barH, barTop } = barRect(a, variant);
  // card body + shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = t.shadow;
  ctx.shadowOffsetY = t.offsetY;
  rr(ctx, l.ix - 10, barTop, l.iw + 20, l.ih + barH + 22, t.radius + 8);
  ctx.fillStyle = t.chrome;
  ctx.fill();
  ctx.restore();
  // traffic dots
  const cols = variant === 'mac' ? ['#ff5f57', '#febc2e', '#28c840'] : variant === 'linux' ? ['#5a5f6b', '#5a5f6b', '#5a5f6b'] : ['#79808f', '#79808f', '#79808f'];
  cols.forEach((col, i) => {
    ctx.beginPath();
    ctx.arc(l.ix + 26 + i * (variant === 'mac' ? 23 : 20), barTop + barH / 2, variant === 'mac' ? 7 : 6, 0, 7);
    ctx.fillStyle = col;
    ctx.fill();
  });
  if (variant === 'linux') {
    ctx.fillStyle = 'rgba(235,238,245,0.75)';
    ctx.font = '600 15px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(a.theme.title || 'Files', l.ix + l.iw / 2, barTop + barH / 2, l.iw * 0.5);
    ctx.textAlign = 'left';
  } else {
    const px = l.ix + (variant === 'mac' ? 90 : 80);
    const pw = Math.max(110, l.iw * 0.5);
    rr(ctx, px, barTop + 6, pw, barH - 12, (barH - 12) / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.fillStyle = 'rgba(235,238,245,0.6)';
    ctx.font = `${Math.round((barH - 12) * 0.62)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(a.theme.title || a.theme.url, px + 14, barTop + barH / 2, pw - 28);
  }
}

/* --------------------------------------------------------------- painters */

export const DRAWERS: Record<FrameKind, (a: DrawArgs) => void> = {
  browser: (a) => {
    bg(a);
    windowCard(a, 'generic');
    imageInto(a);
  },
  mac: (a) => {
    bg(a);
    windowCard(a, 'mac');
    imageInto(a);
  },
  linux: (a) => {
    bg(a);
    windowCard(a, 'linux');
    imageInto(a);
  },
  phone: (a) => {
    bg(a);
    const { ctx, layout: l, theme: t } = a;
    shadowCard(a, l.iw + 40, l.ih + 56, -20, -20);
    rr(ctx, l.ix - 20, l.iy - 20, l.iw + 40, l.ih + 56, t.radius + 22);
    const g = ctx.createLinearGradient(l.ix - 20, l.iy, l.ix + l.iw + 20, l.iy + l.ih);
    g.addColorStop(0, '#3a4150');
    g.addColorStop(0.5, '#171b23');
    g.addColorStop(1, '#262c38');
    ctx.fillStyle = g;
    ctx.fill();
    imageInto(a);
    ctx.fillStyle = '#0d0f13';
    rr(ctx, l.ix + l.iw / 2 - l.iw * 0.13, l.iy - 12, l.iw * 0.26, 24, 12);
    ctx.fill();
  },
  laptop: (a) => {
    bg(a);
    const { ctx, layout: l, theme: t } = a;
    shadowCard(a, l.iw + 20, l.ih + 20, -10, -10);
    rr(ctx, l.ix - 10, l.iy - 10, l.iw + 20, l.ih + 20, t.radius + 4);
    ctx.fillStyle = '#0b0d11';
    ctx.fill();
    imageInto(a);
    ctx.fillStyle = '#2c313c';
    ctx.beginPath();
    ctx.arc(l.ix + l.iw / 2, l.iy - 5, 2.5, 0, 7);
    ctx.fill();
    const baseY = l.iy + l.ih + 12;
    const baseH = a.canvas.height - baseY;
    rr(ctx, l.ix - l.iw * 0.06, baseY, l.iw * 1.12, baseH - Math.max(4, baseH * 0.18), 12);
    const g = ctx.createLinearGradient(0, baseY, 0, a.canvas.height);
    g.addColorStop(0, '#4a515e');
    g.addColorStop(1, '#232833');
    ctx.fillStyle = g;
    ctx.fill();
  },
  screenshot: (a) => {
    bg(a);
    const { ctx, layout: l, theme: t } = a;
    shadowCard(a, l.iw, l.ih);
    imageInto(a);
    if (t.url) {
      ctx.fillStyle = 'rgba(230,234,244,0.55)';
      ctx.font = '22px ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.url, l.ix, l.iy + l.ih + (a.canvas.height - l.iy - l.ih) / 2, l.iw);
      ctx.beginPath();
      ctx.arc(l.ix - 16, l.iy + l.ih + (a.canvas.height - l.iy - l.ih) / 2, 6, 0, 7);
      ctx.fillStyle = t.accent;
      ctx.fill();
    }
  },
  polaroid: (a) => {
    const { ctx, layout: l, theme: t } = a;
    if (t.bg !== 'transparent') {
      // keep an outer margin of the chosen bg, then the white body
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, a.canvas.width, a.canvas.height);
      const inset = Math.min(28, l.ix * 0.35);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = t.shadow;
      ctx.shadowOffsetY = t.offsetY;
      ctx.fillStyle = '#f7f4ec';
      ctx.fillRect(inset, inset, a.canvas.width - inset * 2, a.canvas.height - inset * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = '#f7f4ec';
      ctx.fillRect(0, 0, a.canvas.width, a.canvas.height);
    }
    ctx.drawImage(a.img, 0, 0, a.sw, a.sh, l.ix, l.iy, l.iw, l.ih); // polaroid never crops
    if (t.caption) {
      ctx.save();
      ctx.translate(l.ix + l.iw / 2, (l.iy + l.ih + a.canvas.height) / 2);
      ctx.rotate(-0.02);
      ctx.fillStyle = '#37352f';
      ctx.font = `${Math.round(Math.max(18, l.ih * 0.11))}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.caption, 0, 0, l.iw * 1.1);
      ctx.restore();
      ctx.textAlign = 'left';
    }
  },
  border: (a) => {
    const { ctx, layout: l, theme: t } = a;
    if (t.bg !== 'transparent') {
      rr(ctx, 0, 0, a.canvas.width, a.canvas.height, t.radius);
      ctx.fillStyle = t.bg;
      ctx.fill();
    }
    ctx.drawImage(a.img, 0, 0, a.sw, a.sh, l.ix, l.iy, l.iw, l.ih);
  },
  gradient: (a) => {
    const { ctx, layout: l, theme: t, canvas } = a;
    const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    g.addColorStop(0, t.chrome);
    g.addColorStop(1, t.accent);
    ctx.fillStyle = g;
    rr(ctx, 0, 0, canvas.width, canvas.height, t.radius);
    ctx.fill();
    ctx.drawImage(a.img, 0, 0, a.sw, a.sh, l.ix, l.iy, l.iw, l.ih);
  },
  rounded: (a) => {
    bg(a);
    imageInto(a);
  },
  shadow: (a) => {
    bg(a);
    const { ctx, layout: l, theme: t } = a;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = t.shadow;
    ctx.shadowOffsetY = t.offsetY;
    rr(ctx, l.ix, l.iy, l.iw, l.ih, t.radius);
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fill();
    ctx.restore();
    imageInto(a);
  },
  mirror: (a) => {
    bg(a);
    const { ctx, layout: l, theme: t } = a;
    ctx.drawImage(a.img, 0, 0, a.sw, a.sh, 0, 0, l.iw, l.ih);
    const rh = a.canvas.height - l.ih;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.translate(0, l.ih * 2);
    ctx.scale(1, -1);
    ctx.drawImage(a.img, 0, 0, a.sw, a.sh, 0, 0, l.iw, l.ih);
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const fade = ctx.createLinearGradient(0, l.ih, 0, l.ih + rh);
    fade.addColorStop(0, 'rgba(0,0,0,0.25)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, l.ih, a.canvas.width, rh);
    ctx.restore();
    void t;
  },
  og: (a) => socialCard(a),
  card: (a) => socialCard(a),
  thumb: (a) => {
    const { ctx, theme: t, canvas } = a;
    ctx.drawImage(a.img, 0, 0, a.sw, a.sh, 0, 0, canvas.width, canvas.height);
    if (t.title) {
      const g = ctx.createLinearGradient(0, canvas.height * 0.5, 0, canvas.height);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.75)');
      ctx.fillStyle = g;
      ctx.fillRect(0, canvas.height * 0.5, canvas.width, canvas.height * 0.5);
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `700 ${Math.round(canvas.height * 0.085)}px ui-sans-serif, system-ui, sans-serif`;
      wrapText(ctx, t.title, 44, canvas.height - 64, canvas.width - 88, Math.round(canvas.height * 0.115), 2);
    }
  },
  grid: (a) => {
    bg(a);
    void a;
  }, // handled by Studio with per-cell drawImage (multi-image)
};

function socialCard(a: DrawArgs) {
  const { ctx, layout: l, theme: t, canvas } = a;
  const W = canvas.width;
  const H = canvas.height;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, t.chrome);
  g.addColorStop(1, t.bg === 'transparent' ? '#10141d' : t.bg);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // image right zone (cover, rounded)
  rr(ctx, l.ix, l.iy, l.iw, l.ih, Math.round(H * 0.025));
  ctx.save();
  ctx.clip();
  const s = Math.max(l.iw / a.sw, l.ih / a.sh);
  ctx.drawImage(a.img, ((a.sw - l.iw / s) / 2) | 0, ((a.sh - l.ih / s) / 2) | 0, l.iw / s, l.ih / s, l.ix, l.iy, l.iw, l.ih);
  ctx.restore();
  // text zone
  const tx = Math.round(W * 0.05);
  const maxTw = Math.round((W * t.textPct) / 100 - W * 0.1);
  let ty = Math.round(H * (t.badge ? 0.3 : 0.4));
  if (t.badge) {
    const fs = Math.round(H * 0.038);
    ctx.font = `700 ${fs}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = t.accent;
    const bw = ctx.measureText(t.badge).width + fs * 1.6;
    rr(ctx, tx, ty - fs * 1.2, bw, fs * 2.2, fs * 1.1);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.badge, tx + fs * 0.8, ty - fs * 0.05, bw - fs);
    ty += Math.round(H * 0.1);
  }
  ctx.fillStyle = '#f2f5fb';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${Math.round(H * 0.085)}px ui-sans-serif, system-ui, sans-serif`;
  wrapText(ctx, t.title || 'Make it look shipped.', tx, ty, maxTw, Math.round(H * 0.105), 3);
  if (t.subtitle) {
    ctx.fillStyle = 'rgba(242,245,251,0.65)';
    ctx.font = `400 ${Math.round(H * 0.048)}px ui-sans-serif, system-ui, sans-serif`;
    wrapText(ctx, t.subtitle, tx, H - Math.round(H * 0.16), maxTw, Math.round(H * 0.062), 2);
  }
}

function wrapText(c: DrawArgs['ctx'], text: string, x: number, y: number, maxW: number, lineH: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean);
  let line = '';
  let n = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (c.measureText(test).width > maxW && line) {
      c.fillText(line + (n + 1 >= maxLines ? '…' : ''), x, y + n * lineH, maxW);
      n++;
      line = word;
      if (n >= maxLines) return;
    } else line = test;
  }
  if (line && n < maxLines) c.fillText(line, x, y + n * lineH, maxW);
}
