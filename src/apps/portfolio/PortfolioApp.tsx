import { useEffect, useState } from 'react';
import type { AppProps } from '@/types';
import { Button, Icon } from '@/components/ui';

/* ---------------------------------------------------------------------------
   Portfolio: amimer.art inside the machine. If the site refuses embedding,
   the same window shows a card with a real link — never a blank frame.
   ------------------------------------------------------------------------- */

const SITE = 'https://amimer.art';

export default function PortfolioApp({ setTitle }: AppProps) {
  const [state, setState] = useState<'loading' | 'ok' | 'blocked'>('loading');
  useEffect(() => setTitle('Portfolio'), [setTitle]);
  useEffect(() => {
    const timer = window.setTimeout(() => setState((s) => (s === 'loading' ? 'blocked' : s)), 4500);
    return () => window.clearTimeout(timer);
  }, []);

  if (state === 'blocked') {
    return (
      <div className="app">
        <div className="app__bar">
          <span className="app__bar-title">amimer.art</span>
        </div>
        <div className="app__main app__scroll">
          <div className="col pad-6" style={{ gap: 'var(--space-4)', maxWidth: 640, margin: '0 auto' }}>
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--text-3xl)' }}>Amr — designer & builder</h2>
            <p className="muted">
              The portfolio refuses to be embedded in another page, so here is the short version: interface work,
              browser-native tools, and this machine you are sitting in.
            </p>
            <div className="row wrap">
              <Button variant="primary" icon="external" onClick={() => window.open(SITE, '_blank', 'noopener,noreferrer')}>
                Open amimer.art
              </Button>
              <Button variant="ghost" icon="refresh" onClick={() => setState('loading')}>
                Try embedding again
              </Button>
            </div>
            <p className="text-xs muted">
              <Icon name="info" size={12} /> This fallback exists on purpose: <code>emu.amimer.art</code> and{' '}
              <code>amimer.art</code> share a domain, but the parent site may still send a frame policy.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title mono">{SITE.replace('https://', '')}</span>
        <span className="spacer" />
        <Button size="sm" variant="ghost" icon="external" onClick={() => window.open(SITE, '_blank', 'noopener,noreferrer')}>
          New tab
        </Button>
      </div>
      <div className="app__main" style={{ position: 'relative', background: 'var(--color-bg-primary)' }}>
        <iframe
          title="amimer.art portfolio"
          src={SITE}
          onLoad={() => setState('ok')}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          referrerPolicy="no-referrer"
          style={{ width: '100%', height: '100%', border: 0 }}
        />
        {state === 'loading' ? (
          <div className="col" style={{ position: 'absolute', inset: 0, placeItems: 'center', gap: 'var(--space-2)' }}>
            <span className="spinner" style={{ width: 22, height: 22 }} />
            <span className="text-xs muted">if the page stays blank, the site blocks embedding</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
