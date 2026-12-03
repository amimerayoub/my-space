import { useEffect, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { kv } from '@/services/kv';
import { useMachine } from '@/services/machine';
import { normalizeUrl } from '@/lib/favicon';
import { Button, EmptyState, Icon, IconButton, Input } from '@/components/ui';

/* ---------------------------------------------------------------------------
   Browser: a window for other websites. Many sites refuse to be framed, so the
   iframe is treated as optimistic and every tab always offers "open in a real
   tab". Nothing is proxied: the request goes from the visitor's browser to the
   site directly.
   ------------------------------------------------------------------------- */

interface Tab {
  id: string;
  url: string;
  title: string;
  blocked: boolean;
}

interface Bookmark {
  label: string;
  url: string;
}

const BLOCKED_SITES = ['google.com', 'youtube.com', 'github.com', 'x.com', 'twitter.com', 'instagram.com'];

export default function BrowserApp({ props, setTitle }: AppProps) {
  const initial = normalizeUrl(String(props.url ?? 'https://amimer.art')) ?? 'https://amimer.art';
  const notify = useMachine((s) => s.notify);
  const [tabs, setTabs] = useState<Tab[]>([
    { id: 't1', url: initial, title: String(props.title ?? 'Browser'), blocked: false },
  ]);
  const [active, setActive] = useState('t1');
  const [address, setAddress] = useState(initial);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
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

  function go(raw?: string) {
    const url = normalizeUrl(raw ?? address);
    if (!url) {
      notify({ title: 'Blocked address', body: 'Only http(s) addresses open here.', kind: 'error' });
      return;
    }
    setAddress(url);
    setLoading(true);
    setTabs((list) =>
      list.map((t) => (t.id === active ? { ...t, url, blocked: false, title: new URL(url).hostname } : t)),
    );
    // If the frame never reports load, the site almost certainly refused it.
    window.clearTimeout(timers.current[active]);
    timers.current[active] = window.setTimeout(() => {
      setTabs((list) => list.map((t) => (t.id === active ? { ...t, blocked: true } : t)));
      setLoading(false);
    }, 4000);
  }

  function newTab(url = 'about:blank') {
    const id = `t${Date.now().toString(36)}`;
    setTabs((list) => [...list, { id, url, title: 'New tab', blocked: false }]);
    setActive(id);
    setAddress(url === 'about:blank' ? '' : url);
  }

  function closeTab(id: string) {
    setTabs((list) => {
      const next = list.filter((t) => t.id !== id);
      if (!next.length) {
        useMachine.getState().notify({ title: 'Last tab closed', kind: 'info' });
        return [{ id: 't1', url: 'about:blank', title: 'Browser', blocked: false }];
      }
      if (id === active) setActive(next[next.length - 1].id);
      return next;
    });
  }

  const host = (() => {
    try {
      return new URL(tab.url).hostname;
    } catch {
      return '';
    }
  })();

  return (
    <div className="app">
      <div className="app__bar" style={{ gap: 'var(--space-1)' }}>
        <div className="row" role="tablist" aria-label="Tabs" style={{ gap: 2, overflow: 'auto' }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === active}
              className={`chip ${t.id === active ? 'is-active' : ''}`}
              onClick={() => {
                setActive(t.id);
                setAddress(t.url === 'about:blank' ? '' : t.url);
              }}
            >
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

      <div className="row" style={{ padding: 'var(--space-2) var(--space-3)', gap: 'var(--space-2)', borderBottom: '1px solid var(--glass-border)' }}>
        <IconButton icon="refresh" label="Reload" onClick={() => go(tab.url)} />
        <Input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          placeholder="Search or enter address"
          aria-label="Address"
          spellCheck={false}
        />
        <IconButton icon="external" label="Open in a new tab" onClick={() => window.open(tab.url, '_blank', 'noopener,noreferrer')} />
        <IconButton
          icon="star"
          label="Bookmark this page"
          onClick={() => {
            const url = normalizeUrl(tab.url);
            if (!url) return;
            const next = [...bookmarks.filter((b) => b.url !== url), { label: host, url }];
            setBookmarks(next);
            void kv.set('browser.bookmarks', next);
            notify({ title: 'Bookmarked', body: host, kind: 'success' });
          }}
        />
      </div>

      <div className="app__body">
        <div className="app__main" style={{ position: 'relative', background: 'var(--color-bg-primary)' }}>
          {tab.url === 'about:blank' || !tab.url ? (
            <EmptyState
              icon="globe"
              title="New tab"
              body="Type an address above. Sites that refuse embedding get their own tab instead."
            />
          ) : tab.blocked ? (
            <div className="col pad-6" style={{ gap: 'var(--space-3)', maxWidth: 520, margin: '0 auto' }}>
              <h3>This site refused to be embedded</h3>
              <p className="muted text-sm">
                <code>{host}</code> sends <code>X-Frame-Options</code> or a <code>frame-ancestors</code> policy. emu
                cannot and will not work around that — the safe move is a normal browser tab.
              </p>
              <div className="row">
                <Button variant="primary" icon="external" onClick={() => window.open(tab.url, '_blank', 'noopener,noreferrer')}>
                  Open in a new tab
                </Button>
                <Button variant="ghost" icon="refresh" onClick={() => go(tab.url)}>
                  Try again
                </Button>
              </div>
            </div>
          ) : (
            <>
              <iframe
                key={tab.url}
                title={`Web page: ${host}`}
                src={tab.url}
                onLoad={() => {
                  window.clearTimeout(timers.current[active]);
                  setLoading(false);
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
        </div>

        <aside className="app__pane app__scroll" aria-label="Bookmarks" style={{ width: 220 }}>
          <p className="section-label">Bookmarks</p>
          <div className="list">
            {bookmarks.map((b) => (
              <button key={b.url} type="button" className="list-row" onClick={() => go(b.url)}>
                <span className="list-row__icon">
                  <Icon name="star" size={14} />
                </span>
                <span className="list-row__main">
                  <span className="list-row__title truncate">{b.label}</span>
                  <span className="list-row__sub mono truncate">{b.url.replace(/^https?:\/\//, '')}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="hint">
            {BLOCKED_SITES.includes(host) ? `${host} usually blocks embedding — expect the fallback.` : ''}
          </p>
        </aside>
      </div>

      <div className="app__foot row text-xs muted">
        <Icon name="shield" size={12} /> Frames are sandboxed, referrals are stripped, and no request goes through emu.
      </div>
    </div>
  );
}
