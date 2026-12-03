import { useEffect, useState } from 'react';
import type { AppProps } from '@/types';
import { vfs } from '@/services/vfs';
import { Button, EmptyState, Icon } from '@/components/ui';

/* ---------------------------------------------------------------------------
   Viewers for files inside the machine: images, PDF and audio/video. Content
   is read from IndexedDB as a Blob — the object URL never leaves this tab.
   ------------------------------------------------------------------------- */

type Kind = 'image' | 'pdf' | 'audio' | 'video' | 'unknown';

function kindOf(mime: string, name: string): Kind {
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'unknown';
}

export default function ViewerApp({ props, appId, setTitle }: AppProps) {
  const nodeId = typeof props.nodeId === 'string' ? props.nodeId : null;
  const name = String(props.title ?? 'file');
  const [url, setUrl] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('unknown');
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => setTitle(name), [name, setTitle]);

  useEffect(() => {
    let objectUrl: string | null = null;
    let alive = true;
    if (!nodeId) {
      setUrl(null);
      return;
    }
    const node = vfs.get(nodeId);
    setKind(kindOf(node?.mime ?? '', name));
    void (async () => {
      const blob = await vfs.readBlob(nodeId);
      if (!alive) return;
      if (!blob) {
        setError('This file has no stored content.');
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    })();
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [nodeId, name, appId]);

  if (!nodeId) {
    return (
      <div className="app">
        <div className="app__main">
          <EmptyState icon="image" title="Nothing selected" body="Open a file from Files, or drop one into a window." />
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title truncate">{name}</span>
        <span className="spacer" />
        <Button
          size="sm"
          variant="ghost"
          icon="download"
          onClick={async () => {
            const blob = await vfs.readBlob(nodeId);
            if (!blob) return;
            const link = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = link;
            a.download = name;
            a.click();
            URL.revokeObjectURL(link);
          }}
        />
        {kind === 'image' ? (
          <span className="row">
            <Button size="sm" variant="ghost" icon="plus" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} />
            <Button size="sm" variant="ghost" icon="minus" onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))} />
            <span className="mono text-xs muted">{Math.round(zoom * 100)}%</span>
          </span>
        ) : null}
      </div>
      <div
        className="app__main"
        style={{
          display: 'grid',
          placeItems: 'center',
          background: 'var(--color-bg-primary)',
          padding: 'var(--space-3)',
          overflow: 'auto',
        }}
      >
        {error ? <p style={{ color: 'var(--color-error)' }}>{error}</p> : null}
        {!url && !error ? <span className="spinner" style={{ width: 22, height: 22 }} /> : null}
        {url && kind === 'image' ? (
          <img
            src={url}
            alt={name}
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              transform: `scale(${zoom})`,
              objectFit: 'contain',
              transition: 'transform var(--duration-fast) var(--ease-out)',
            }}
          />
        ) : null}
        {url && kind === 'pdf' ? (
          <iframe title={`PDF: ${name}`} src={url} style={{ width: '100%', height: '100%', border: 0 }} />
        ) : null}
        {url && kind === 'audio' ? <audio src={url} controls style={{ width: '100%' }} /> : null}
        {url && kind === 'video' ? (
          <video src={url} controls style={{ maxWidth: '100%', maxHeight: '100%' }} />
        ) : null}
        {url && kind === 'unknown' ? (
          <div className="col" style={{ gap: 'var(--space-3)', alignItems: 'center' }}>
            <Icon name="file" size={32} />
            <p className="muted text-sm">No viewer for this type. Export it and open it outside the machine.</p>
            <Button
              icon="download"
              onClick={async () => {
                const blob = await vfs.readBlob(nodeId);
                if (!blob) return;
                const link = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = link;
                a.download = name;
                a.click();
                URL.revokeObjectURL(link);
              }}
            >
              Export file
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
