/* ---------------------------------------------------------------------------
   Website icons. No third-party favicon service: we try the site's own
   /favicon.ico (rendered by an <img>, never fetched, so no CORS dance) and
   fall back to a locally generated letter tile, which also works offline.
   ------------------------------------------------------------------------- */

const PALETTE = ['#00E5FF', '#4D8DFF', '#22C55E', '#F59E0B', '#FF5C5C', '#A78BFA'];

export function faviconUrlFor(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.origin}/favicon.ico`;
  } catch {
    return null;
  }
}

/** Deterministic gradient tile with the first letter of the label. */
export function letterIcon(label: string, size = 64): string {
  const ch = (label.trim()[0] ?? '?').toUpperCase();
  let h = 0;
  for (const c of label) h = (h * 31 + c.charCodeAt(0)) % 997;
  const c1 = PALETTE[h % PALETTE.length];
  const c2 = PALETTE[(h + 3) % PALETTE.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
<rect width="${size}" height="${size}" rx="${size * 0.22}" fill="${c1}" fill-opacity="0.16"/>
<rect x="0.75" y="0.75" width="${size - 1.5}" height="${size - 1.5}" rx="${size * 0.22}" fill="none" stroke="url(#g)" stroke-opacity="0.5"/>
<text x="50%" y="50%" dy="0.36em" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${size * 0.46}" font-weight="600" fill="url(#g)">${ch}</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Normalize + validate a user-entered URL. Returns null for dangerous input. */

export function normalizeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || /^(javascript|data|vbscript|file):/i.test(value)) return null;
  const withScheme = /^https?:\/\//i.test(value)
    ? value
    : `http://${value}`.replace(/^http:\/\/(?!localhost)/, 'https://');
  try {
    const u = new URL(withScheme);
    if (!/^https?:$/.test(u.protocol)) return null;
    // A dot is required so "foo" is not treated as a host; localhost is the
    // one exception, for pointing a desktop shortcut at a dev server.
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    return u.toString();
  } catch {
    return null;
  }
}
