/* ---------------------------------------------------------------------------
   Framed URLs.

   Most of the web sends X-Frame-Options or CSP frame-ancestors and refuses to
   be embedded, so a browser window inside a browser is mostly a wall of
   "refused" cards. The services that *do* offer a frameable endpoint have a
   different URL for it, and a few change shape per path. This table maps what
   the user typed onto the version that actually renders, and nothing else.

   It is deliberately a list of known-good endpoints, not a heuristic: a wrong
   guess here costs a blank frame. Order matters — first match wins, so the
   narrow rules (maps.google.*) come before the broad one (google.*).
   ------------------------------------------------------------------------- */

export interface Framed {
  /** what to put in the iframe */
  url: string;
  /** what the user asked for, for the address bar and the real-tab button */
  requested: string;
  /** why the URL changed, surfaced in the UI so the swap is never silent */
  note?: string;
}

type Rule = { match: (u: URL) => boolean; to: (u: URL) => string; note?: string };

const q = (u: URL, name: string) => u.searchParams.get(name) ?? '';
const parts = (u: URL) => u.pathname.split('/').filter(Boolean);
const same = (u: URL) => u.toString();

const RULES: Rule[] = [
  {
    // Maps first: it is a google host, and its embed view is not a search page.
    match: (u) => u.hostname.startsWith('maps.') || u.pathname.startsWith('/maps'),
    to: (u) => {
      const where = q(u, 'q') || q(u, 'destination') || parts(u).find((p) => p.startsWith('geo:')) || '';
      const params = new URLSearchParams({ output: 'embed', z: '12' });
      if (where) params.set('q', where);
      return `https://www.google.com/maps?${params.toString()}`;
    },
    note: 'maps embed view',
  },
  {
    // Google's embeddible front page. Plain google.com refuses frames; this
    // variant serves the same search and keeps it inside the frame. The
    // hostname test is exact so accounts.google.com is not turned into search.
    match: (u) => /^(www\.)?google(\.[a-z]{2,3}){1,2}$/.test(u.hostname),
    to: (u) => {
      const params = new URLSearchParams({ igu: '1' });
      if (q(u, 'q')) params.set('q', q(u, 'q'));
      if (q(u, 'hl')) params.set('hl', q(u, 'hl'));
      return `https://www.google.com/webhp?${params.toString()}`;
    },
    note: 'google.com/webhp?igu=1',
  },
  {
    match: (u) => /(^|\.)youtube\.com$/.test(u.hostname) || u.hostname === 'youtu.be',
    to: (u) => {
      if (u.hostname === 'youtu.be') return `https://www.youtube.com/embed/${parts(u)[0]}`;
      if (q(u, 'v')) {
        const list = q(u, 'list');
        return `https://www.youtube.com/embed/${q(u, 'v')}${list ? `?list=${list}` : ''}`;
      }
      if (u.pathname.startsWith('/shorts/')) return `https://www.youtube.com/embed/${parts(u)[1]}`;
      if (u.pathname.startsWith('/playlist')) return `https://www.youtube.com/embed/videoseries?list=${q(u, 'list')}`;
      // Channel pages and search results have no embeddable form. Leave them
      // alone so the app can offer a real tab instead of a blank frame.
      return same(u);
    },
    note: 'youtube.com/embed — videos and playlists only',
  },
  {
    match: (u) => u.hostname === 'vimeo.com',
    to: (u) => `https://player.vimeo.com/video${u.pathname.replace(/\/$/, '')}`,
    note: 'player.vimeo.com',
  },
  {
    match: (u) => /(^|\.)dailymotion\.com$/.test(u.hostname),
    to: (u) => {
      const id = parts(u)[1];
      return id ? `https://www.dailymotion.com/embed/video/${id}` : same(u);
    },
    note: 'dailymotion embed',
  },
  {
    match: (u) => /(^|\.)spotify\.com$/.test(u.hostname),
    to: (u) => {
      const [kind, id] = parts(u);
      return kind && id ? `https://open.spotify.com/embed/${kind}/${id}` : same(u);
    },
    note: 'open.spotify.com/embed',
  },
  {
    match: (u) => /(^|\.)soundcloud\.com$/.test(u.hostname),
    to: (u) => `https://w.soundcloud.com/player/?url=${encodeURIComponent(u.toString())}`,
    note: 'w.soundcloud.com player',
  },
  {
    match: (u) => u.hostname === 'codepen.io',
    to: (u) => {
      const id = parts(u)[2];
      return id ? `https://codepen.io/embed/${id}` : same(u);
    },
    note: 'codepen.io/embed',
  },
  {
    match: (u) => u.hostname === 'openstreetmap.org',
    to: () => 'https://www.openstreetmap.org/export/embed.html?bbox=&layer=mapnik',
    note: 'openstreetmap embed',
  },
  {
    match: (u) => u.hostname === 'calendar.google.com',
    to: (u) => (u.pathname.includes('/r/') ? u.toString().replace('/calendar/r/', '/calendar/embed?mode=WEEK') : same(u)),
    note: 'calendar embed view',
  },
];

/** The frameable form of a URL, or the URL itself when no rule applies. */
export function framedUrl(raw: string): Framed {
  try {
    const u = new URL(raw);
    for (const rule of RULES) {
      if (!rule.match(u)) continue;
      const url = rule.to(u);
      if (url === u.toString()) break; // matched, but nothing to rewrite
      return { url, requested: raw, note: rule.note };
    }
  } catch {
    /* not a URL: the caller decides what to do with it */
  }
  return { url: raw, requested: raw };
}

/**
 * A search box that is not an address. Google's framed front page takes the
 * term in `q`, so a search runs inside the window instead of bouncing out.
 */
export function searchUrl(query: string): Framed {
  const term = query.trim();
  const url = `https://www.google.com/webhp?igu=1&q=${encodeURIComponent(term)}`;
  return { url, requested: url, note: `search: ${term}` };
}

/** Links worth opening inside emu: each one is known to render in a frame. */
export const FRAMED_LINKS: { label: string; url: string }[] = [
  { label: 'Google', url: 'https://www.google.com/webhp?igu=1' },
  { label: 'Google Maps', url: 'https://maps.google.com/?q=Paris&output=embed' },
  { label: 'YouTube', url: 'https://www.youtube.com/embed/aqz-KE-bpKQ' },
  { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Operating_system' },
  { label: 'OpenStreetMap', url: 'https://www.openstreetmap.org/export/embed.html?bbox=2.2,48.8,2.4,48.9' },
  { label: 'Vimeo', url: 'https://player.vimeo.com/video/76979871' },
];
