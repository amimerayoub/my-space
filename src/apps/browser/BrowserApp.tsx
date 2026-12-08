import { useEffect, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { kv } from '@/services/kv';
import { useMachine } from '@/services/machine';
import { faviconUrlFor, letterIcon, normalizeUrl } from '@/lib/favicon';
import { FRAMED_LINKS, framedUrl, searchUrl, type Framed } from '@/lib/embed';
import { Button, Icon, IconButton, Input } from '@/components/ui';

/* ---------------------------------------------------------------------------
   Browser: a window for other websites. Many sites refuse to be framed, so the
   iframe is treated as optimistic and every tab always offers "open in a real
   tab". Nothing is proxied: the request goes from the visitor's browser to the
   site directly. The page owns the full width — bookmarks live in a flyout and
   on the start page, never in a permanent sidebar.
   ------------------------------------------------------------------------- */

interface Nav {
  url: string;
  requested: string;
  title: string;
  note?: string;
}

interface Tab {
  id: string;
  /** what the iframe loads: the frameable form of the address */
  url: string;
  /** what the user typed, for the address bar and the real-tab button */
  requested: string;
  title: string;
  blocked: boolean;
  /** why url differs from requested */
  note?: string;
  /** per-tab history and the cursor into it */
  hist: Nav[];
  pos: number;
  /** bump to force the iframe to remount (reload) */
  nonce: number;
}

interface Bookmark {
  label: string;
  url: string;
}

/** Hosts that send X-Frame-Options / frame-ancestors: none of these will ever
 * render in a frame, so show the fallback card instead of loading the iframe
 * and leaking the browser's own error page. */
const BLOCKED_SITES = [
  'amimer.art',
  'google.com',
  'youtube.com',
  'github.com',
  'x.com',
  'twitter.com',
  'instagram.com',
  'facebook.com',
  'amazon.com',
  'netflix.com',
  'linkedin.com',
  'reddit.com',
];

function isKnownBlocked(host: string) {
  return BLOCKED_SITES.some((d) => host === d || host.endsWith(`.${d}`));
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** Site's own /favicon.ico with a generated letter tile as fallback — the
 * <img> loads it directly, so there is no CORS dance and no third party. */
function Fav({ url, label, size = 16 }: { url: string; label: string; size?: number }) {
  const fallback = letterIcon(label || hostOf(url), 64);
  const [src, setSrc] = useState(() => faviconUrlFor(url) ?? fallback);
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      className="browser-fav"
      onError={() => setSrc(fallback)}
      draggable={false}
    />
  );
}

export default function BrowserApp({ props, setTitle }: AppProps) {
  const appMode = props.appMode === true;
  const initial = normalizeUrl(String(props.url ?? 'https://amimer.art')) ?? 'https://amimer.art';
  const first = framedUrl(initial);
  const notify = useMachine((s) => s.notify);
  const [tabs, setTabs] = useState<Tab[]>([
    {
      id: 't1',
      ...first,
      title: String(props.title ?? 'Browser'),
      blocked: isKnownBlocked(hostOf(first.url)),
      hist: [{ ...first, title: String(props.title ?? 'Browser') }],
      pos: 0,
      nonce: 0,
    },
  ]);
  const [active, setActive] = useState('t1');
  const [address, setAddress] = useState(initial);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [marksOpen, setMarksOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const timers = useRef<Record<string, number>>({});

  useEffect(() => {
    void kv.get<Bookmark[]>('browser.bookmarks', [
      { label: 'amimer.art', url: 'https://amimer.art' },
      { label: 'MDN', url: 'https://developer.mozilla.org' },
    ]).then(setBookmarks);
  }, []);

  useEffect(() => {
    const tab = tabs.find((t) => t.id === active);
    if (tab) setTitle(tab.title || 'Browser');
  }, [tabs, active, setTitle]);

  useEffect(() => {
    if (typeof props.url === 'string') go(props.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.url]);

  const tab = tabs.find((t) => t.id === active) ?? tabs[0];
  const host = hostOf(tab.url);
  const tabUrl = normalizeUrl(tab.requested) ?? '';
  const booked = !!tabUrl && bookmarks.some((b) => b.url === tabUrl);

  function saveMarks(next: Bookmark[]) {
    setBookmarks(next);
    void kv.set('browser.bookmarks', next);
  }

  /** Load a resolved target into the active tab. push appends to history;
   * a number moves the cursor to that slot instead (back/forward). */
  function load(target: Nav, push: boolean | number) {
    setLoading(true);
    setAddress(target.requested === 'about:blank' ? '' : target.requested);
    const blocked = target.url !== 'about:blank' && isKnownBlocked(hostOf(target.url));
    setTabs((list) =>
      list.map((t) => {
        if (t.id !== active) return t;
        if (typeof push === 'number') {
          return { ...t, ...target, title: target.title || t.title, blocked, hist: t.hist, pos: push, nonce: t.nonce + 1 };
        }
        const hist = push ? [...t.hist.slice(0, t.pos + 1), target] : t.hist;
        const pos = push ? hist.length - 1 : t.pos;
        return { ...t, ...target, title: target.title || t.title, blocked, hist, pos, nonce: t.nonce + 1 };
      }),
    );
    window.clearTimeout(timers.current[active]);
    if (!blocked && target.url !== 'about:blank') {
      // If the frame never reports load, the site almost certainly refused it.
      timers.current[active] = window.setTimeout(() => {
        setTabs((list) => list.map((t) => (t.id === active ? { ...t, blocked: true } : t)));
        setLoading(false);
      }, 3000);
    }
  }

  function go(raw?: string) {
    const text = (raw ?? address).trim();
    if (!text) return;
    setMarksOpen(false);
    // Anything that is not an address is a search, and the search runs in the
    // frame too: typing "cats" used to be rejected as a bad host.
    const target: Framed = normalizeUrl(text) ? framedUrl(normalizeUrl(text)!) : searchUrl(text);
    const h = hostOf(target.url);
    load({ ...target, title: h === 'www.google.com' ? 'Google search' : h }, true);
  }

  function step(delta: number) {
    const next = tab.pos + delta;
    if (next < 0 || next >= tab.hist.length) return;
    load(tab.hist[next], next);
  }

  function home() {
    load({ url: 'about:blank', requested: 'about:blank', title: 'New tab' }, true);
  }

  function reload() {
    load({ url: tab.url, requested: tab.requested, title: tab.title, note: tab.note }, false);
  }

  function newTab(url = 'about:blank') {
    const id = `t${Date.now().toString(36)}`;
    const target: Nav =
      url === 'about:blank'
        ? { url, requested: url, title: 'New tab' }
        : (() => {
            const f = framedUrl(url);
            return { ...f, title: hostOf(f.url) };
          })();
    setTabs((list) => [
      ...list,
      { id, ...target, blocked: target.url !== 'about:blank' && isKnownBlocked(hostOf(target.url)), hist: [target], pos: 0, nonce: 0 },
    ]);
    setActive(id);
    setAddress(target.requested === 'about:blank' ? '' : target.requested);
  }

  function closeTab(id: string) {
    setTabs((list) => {
      const next = list.filter((t) => t.id !== id);
      if (!next.length) {
        useMachine.getState().notify({ title: 'Last tab closed', kind: 'info' });
        return [{ id: 't1', url: 'about:blank', requested: 'about:blank', title: 'New tab', blocked: false, hist: [{ url: 'about:blank', requested: 'about:blank', title: 'New tab' }], pos: 0, nonce: 0 }];
      }
      if (id === active) setActive(next[next.length - 1].id);
      return next;
    });
  }

  const markGrid = (
    <div className="browser-start__grid">
      {bookmarks.map((b) => (
        <button key={b.url} type="button" className="browser-start__cell" onClick={() => go(b.url)}>
          <Fav url={b.url} label={b.label} />
          <span className="list-row__main" style={{ minWidth: 0 }}>
            <span className="truncate" style={{ display: 'block' }}>{b.label}</span>
            <span className="browser-start__sub mono truncate">{hostOf(b.url)}</span>
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className={`app ${appMode ? 'app--kiosk' : ''}`}>
      {!appMode && (
      <>
      <div className="app__bar" style={{ gap: 'var(--space-1)' }}>
        <div className="row" role="tablist" aria-label="Tabs" style={{ gap: 2, overflow: 'auto' }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === active}
              className={`chip browser-tab ${t.id === active ? 'is-active' : ''}`}
              onClick={() => {
                setActive(t.id);
                setAddress(t.requested === 'about:blank' ? '' : t.requested);
              }}
            >
              {t.url !== 'about:blank' ? <Fav url={t.requested || t.url} label={t.title} size={14} /> : null}
              <span className="truncate" style={{ maxWidth: 120 }}>
                {t.title}
              </span>
              {tabs.length > 1 ? (
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={`Close ${t.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(t.id);
                  }}
                >
                  <Icon name="close" size={11} />
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <IconButton icon="plus" label="New tab" onClick={() => newTab()} />
      </div>

      <div className="browser-navrow">
        <div className="browser-navrow__group" role="group" aria-label="Navigation">
          <IconButton icon="arrow-left" label="Back" onClick={() => step(-1)} disabled={tab.pos <= 0} />
          <IconButton icon="arrow-right" label="Forward" onClick={() => step(1)} disabled={tab.pos >= tab.hist.length - 1} />
          <IconButton icon="refresh" label="Reload" onClick={reload} />
          <IconButton icon="globe" label="Start page" onClick={home} />
        </div>
        <div className="browser-addr">
          {tab.url !== 'about:blank' ? <Fav url={tab.requested || tab.url} label={tab.title} size={14} /> : null}
          <Input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && go()}
            placeholder="Search or enter address"
            aria-label="Address"
            spellCheck={false}
          />
        </div>
        <IconButton
          icon="external"
          label="Open in a new tab"
          onClick={() => window.open(tab.requested || tab.url, '_blank', 'noopener,noreferrer')}
        />
        <IconButton
          icon="star"
          label={booked ? 'Remove bookmark' : 'Bookmark this page'}
          active={booked}
          onClick={() => {
            if (!tabUrl) return;
            if (booked) {
              saveMarks(bookmarks.filter((b) => b.url !== tabUrl));
              notify({ title: 'Bookmark removed', body: host, kind: 'info' });
            } else {
              saveMarks([...bookmarks, { label: tab.title === host ? host : tab.title, url: tabUrl }]);
              notify({ title: 'Bookmarked', body: host, kind: 'success' });
            }
          }}
        />
        <IconButton icon="panel" label="Bookmarks" active={marksOpen} onClick={() => setMarksOpen((v) => !v)} />
      </div>
      </>
      )}

      <div className="app__body">
        <div className="app__main" style={{ position: 'relative', background: 'var(--color-bg-primary)' }}>
          {tab.url === 'about:blank' || !tab.url ? (
            <div className="browser-start app__scroll">
              {bookmarks.length ? (
                <>
                  <p className="section-label">Bookmarks</p>
                  {markGrid}
                </>
              ) : null}
              <p className="section-label">Opens inside emu</p>
              <div className="browser-start__grid">
                {FRAMED_LINKS.map((l) => (
                  <button key={l.url} type="button" className="browser-start__cell" onClick={() => go(l.url)}>
                    <Fav url={l.url} label={l.label} />
                    <span className="truncate">{l.label}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs muted">
                Type anything in the bar above: a host goes to that site, a word becomes a Google search, and both
                open here. Known frameable endpoints are rewritten automatically — <code>google.com</code> becomes{' '}
                <code>google.com/webhp?igu=1</code>, a YouTube watch page becomes <code>youtube.com/embed/…</code>.
                Sites that refuse embedding anyway get a card with a real-tab button.
              </p>
            </div>
          ) : tab.blocked ? (
            <div className="col pad-6" style={{ gap: 'var(--space-3)', maxWidth: 520, margin: '0 auto' }}>
              <h3>This site refuses to be embedded</h3>
              <p className="muted text-sm">
                <code>{host}</code> sends <code>X-Frame-Options</code> or a <code>frame-ancestors</code> policy. emu
                cannot and will not work around that — the safe move is a normal browser tab.
              </p>
              <div className="row">
                <Button
                  variant="primary"
                  icon="external"
                  onClick={() => window.open(tab.requested || tab.url, '_blank', 'noopener,noreferrer')}
                >
                  Open in a new tab
                </Button>
                <Button variant="ghost" icon="refresh" onClick={() => go(tab.requested)}>
                  Try again
                </Button>
              </div>
            </div>
          ) : (
            <>
              <iframe
                key={`${tab.url}#${tab.nonce}`}
                title={`Web page: ${host}`}
                src={tab.url}
                onLoad={() => {
                  window.clearTimeout(timers.current[active]);
                  setLoading(false);
                  // A slow site is not a refusing site: if the frame reports a
                  // load, whatever the timeout guessed was wrong.
                  setTabs((list) => list.map((t) => (t.id === active ? { ...t, blocked: false } : t)));
                }}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                style={{ width: '100%', height: '100%', border: 0, background: 'var(--color-bg-primary)' }}
              />
              {loading ? (
                <div className="row" style={{ position: 'absolute', top: 'var(--space-3)', right: 'var(--space-3)' }}>
                  <span className="spinner" />
                  <span className="text-xs muted">loading</span>
                </div>
              ) : null}
            </>
          )}

          {marksOpen ? (
            <>
              <div className="browser-marks__scrim" onClick={() => setMarksOpen(false)} aria-hidden="true" />
              <div className="browser-marks" role="dialog" aria-label="Bookmarks">
                <p className="section-label">Bookmarks</p>
                <div className="list">
                  {bookmarks.length ? (
                    bookmarks.map((b) => (
                      <div key={b.url} className="list-row browser-marks__row">
                        <button type="button" className="browser-marks__open" onClick={() => go(b.url)}>
                          <Fav url={b.url} label={b.label} />
                          <span className="list-row__main">
                            <span className="list-row__title truncate">{b.label}</span>
                            <span className="list-row__sub mono truncate">{b.url.replace(/^https?:\/\//, '')}</span>
                          </span>
                        </button>
                        <IconButton
                          icon="close"
                          size={12}
                          label={`Remove ${b.label}`}
                          onClick={() => saveMarks(bookmarks.filter((x) => x.url !== b.url))}
                        />
                      </div>
                    ))
                  ) : (
                    <p className="text-xs muted" style={{ padding: 'var(--space-2) var(--space-3)' }}>
                      No bookmarks yet — star a page to keep it here.
                    </p>
                  )}
                </div>
                {isKnownBlocked(host) ? (
                  <p className="hint">{host} blocks embedding — use the real-tab button.</p>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="app__foot row text-xs muted">
        <Icon name="shield" size={12} /> Frames are sandboxed, referrals are stripped, and no request goes through emu.
      </div>
    </div>
  );
}
