import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/* One-off generator: dedicated artwork for the four games, in the pack's glass
   language (rounded smoked/white tile, one electric accent). Writes
   public/icons/{dark,light}/<id>-<size>.png. */

const SIZES = [16, 32, 64, 128, 256];

const T = {
  dark: {
    tileA: '#3a3c40', tileB: '#1b1c1f', stroke: 'rgba(255,255,255,0.16)',
    shine: 'rgba(255,255,255,0.10)', ink: '#dde5ee', inkSoft: 'rgba(221,229,238,0.38)',
    accent: '#2ebcf8', glow: true,
  },
  light: {
    tileA: '#ffffff', tileB: '#e7eaef', stroke: 'rgba(15,25,50,0.14)',
    shine: 'rgba(255,255,255,0.65)', ink: '#2a3140', inkSoft: 'rgba(42,49,64,0.30)',
    accent: '#1f7ae5', glow: false,
  },
};

function tile(t) {
  return `
  <defs>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${t.tileA}"/><stop offset="1" stop-color="${t.tileB}"/>
    </linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${'white'}" stop-opacity="${t === T.dark ? 0.10 : 0.6}"/>
      <stop offset="0.5" stop-color="white" stop-opacity="0"/>
    </linearGradient>
    ${t.glow ? `<filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="7" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>` : ''}
  </defs>
  <rect x="14" y="14" width="229" height="229" rx="52" fill="url(#body)" stroke="${t.stroke}" stroke-width="2"/>
  <rect x="15" y="15" width="227" height="150" rx="51" fill="url(#shine)"/>`;
}

const G = {
  'game-2048': (t) => {
    const cell = (x, y, fill, op = 1) =>
      `<rect x="${x}" y="${y}" width="52" height="52" rx="12" fill="${fill}" opacity="${op}"/>`;
    return `
    ${cell(72, 72, t.ink)}${cell(132, 72, t.inkSoft)}${cell(72, 132, t.inkSoft)}
    <g${t.glow ? ' filter="url(#glow)"' : ''}>${cell(132, 132, t.accent)}</g>
    <text x="158" y="168" font-family="Inter,system-ui,sans-serif" font-size="26" font-weight="700"
      fill="${t === T.dark ? '#06131c' : '#ffffff'}" text-anchor="middle">2</text>`;
  },
  'game-minesweeper': (t) => {
    const spikes = [...Array(8)].map((_, i) => {
      const a = (i * Math.PI) / 4;
      const x1 = 122 + Math.cos(a) * 40, y1 = 132 + Math.sin(a) * 40;
      const x2 = 122 + Math.cos(a) * 58, y2 = 132 + Math.sin(a) * 58;
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    }).join('');
    return `
    <g stroke="${t.ink}" stroke-width="11" stroke-linecap="round">${spikes}</g>
    <circle cx="122" cy="132" r="36" fill="${t.ink}"/>
    <circle cx="110" cy="120" r="10" fill="${t === T.dark ? '#f4f8fc' : '#ffffff'}" opacity="0.9"/>
    <g${t.glow ? ' filter="url(#glow)"' : ''}><circle cx="176" cy="80" r="12" fill="${t.accent}"/></g>`;
  },
  'game-snake': (t) => `
    <path d="M74 170 H118 V122 H160 V78" fill="none" stroke="${t.ink}" stroke-width="24"
      stroke-linecap="round" stroke-linejoin="round"/>
    <g${t.glow ? ' filter="url(#glow)"' : ''}><rect x="146" y="60" width="30" height="30" rx="9" fill="${t.accent}"/></g>
    <g${t.glow ? ' filter="url(#glow)"' : ''}><circle cx="86" cy="96" r="11" fill="${t.accent}"/></g>`,
  'game-tictactoe': (t) => {
    const line = (x1, y1, x2, y2, o) =>
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${t.ink}" stroke-opacity="${o}" stroke-width="9" stroke-linecap="round"/>`;
    return `
    ${line(108, 76, 108, 180, 0.4)}${line(148, 76, 148, 180, 0.4)}
    ${line(76, 108, 180, 108, 0.4)}${line(76, 148, 180, 148, 0.4)}
    <g${t.glow ? ' filter="url(#glow)"' : ''} stroke="${t.accent}" stroke-width="13" stroke-linecap="round">
      <line x1="82" y1="82" x2="102" y2="102"/><line x1="102" y1="82" x2="82" y2="102"/></g>
    <circle cx="164" cy="164" r="15" fill="none" stroke="${t.ink}" stroke-width="12"/>`;
  },
};

const svg = (id, theme) => {
  const t = T[theme];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">${tile(t)}${G[id](t)}</svg>`;
};

const b = await chromium.launch();
for (const theme of ['dark', 'light']) {
  mkdirSync(`public/icons/${theme}`, { recursive: true });
  for (const id of Object.keys(G)) {
    for (const size of SIZES) {
      const p = await b.newPage({ viewport: { width: size, height: size } });
      await p.setContent(`<body style="margin:0">${svg(id, theme).replace('width="256" height="256"', `width="${size}" height="${size}"`)}</body>`);
      writeFileSync(`public/icons/${theme}/${id}-${size}.png`, await p.screenshot({ omitBackground: true }));
      await p.close();
    }
    console.log(`${theme}/${id} done`);
  }
}
await b.close();
