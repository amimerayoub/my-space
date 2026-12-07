import { useEffect, useState } from 'react';
import type { AppProps } from '@/types';
import { getApp } from '@/services/appRegistry';
import { suiteToolsForApp, useSuiteTools } from '@/services/suiteTools';
import { AppIcon } from '@/components/AppIcon';
import { Badge, Card, EmptyState } from '@/components/ui';

/* ---------------------------------------------------------------------------
   Lazy placeholder for the four Image Suite apps. The real implementations
   are specified in emu-image-suite-prompt.md; this shell exists so the
   collection, search, shortcuts and hub work before they ship. It stays tiny:
   one shared chunk for all four apps, no dependencies beyond the ui kit.
   ------------------------------------------------------------------------- */

export default function ImageSuitePlaceholder({ appId, props, setTitle }: AppProps) {
  const app = getApp(appId);
  useSuiteTools(); // fires the lazy tools.json load once, cached shell-wide
  const [tool, setTool] = useState<string>((props.tool as string) ?? toolFromHash());

  useEffect(() => {
    if (app && setTitle) setTitle(app.title);
    const onHash = () => setTool(toolFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [app, setTitle]);

  if (!app) return null;
  const tools = suiteToolsForApp(appId);
  const active = tools.find((t) => t.slug === tool);

  return (
    <div className="app__main app__scroll">
      <div className="col pad-4" style={{ gap: 'var(--space-4)', maxWidth: 620, margin: '0 auto' }}>
        <div className="row" style={{ gap: 'var(--space-3)' }}>
          <AppIcon id={app.iconId ?? app.id} size={56} label={app.title} />
          <div className="col" style={{ gap: 2 }}>
            <h2 style={{ margin: 0 }}>{app.title}</h2>
            <p className="text-sm muted" style={{ margin: 0 }}>
              {app.description}
            </p>
          </div>
          <Badge kind="accent">{tools.length} tools</Badge>
        </div>

        {active ? (
          <Card className="col" style={{ gap: 4, borderColor: 'var(--color-accent-line)' }}>
            <strong className="text-sm">{active.name}</strong>
            <span className="text-xs muted">
              Selected from search — <code>#tool={active.slug}</code>
            </span>
          </Card>
        ) : (
          <EmptyState title="Ships with the Image Suite build" body="Drop an image on the suite hub or search Ctrl/Cmd+K for any of its tools — they already route here." />
        )}

        <p className="text-xs muted">
          This window is registered, singleton and lazy: it only loads when you open {app.title}. The other{' '}
          {tools.length - (active ? 1 : 0)} tools of this app are searchable right now.
        </p>
      </div>
    </div>
  );
}

export function toolFromHash(): string {
  const m = /^#tool=([\w-]+)$/.exec(window.location.hash ?? '');
  return m ? m[1] : '';
}
