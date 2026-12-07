import { useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { getCollection } from '@/apps/collections';
import { collectionApps } from '@/services/suiteTools';
import { collectionDescription, collectionName } from '@/apps/collections';
import { useI18n } from '@/services/i18n';
import { useMachine } from '@/services/machine';
import { launchApp } from '@/services/launch';
import { AppIcon } from '@/components/AppIcon';
import { Button } from '@/components/ui';
import { Icon } from '@/components/Icon';

/* ---------------------------------------------------------------------------
   Image Suite hub: 4 big cards + a drop zone that routes a dropped file to
   the most likely app. Deliberately dumb (no deps): it only reads File.type,
   name and, for single images, their natural size when they look like a
   screenshot. Cards open the apps lazily like everything else.
   ------------------------------------------------------------------------- */

const IMAGE_MIME = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i;

/** Decide which app should take a dropped selection. Pure, unit-tested. */
export function routeDropped(files: { name: string; type: string; w?: number; h?: number }[]): string | null {
  if (!files.length) return null;
  if (files.length > 1) return files.every((f) => IMAGE_MIME.test(f.type) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name)) ? 'convert-lab' : 'image-lab';
  const f = files[0];
  const isImage = IMAGE_MIME.test(f.type) || /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(f.name);
  // PDFs belong to Convert Lab (PDF to Images / Images to PDF); Image Lab is inspection-only.
  if (/^application\/pdf$|\.pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) return 'convert-lab';
  if (!isImage) return 'image-lab';
  const shotLike = /screen[\s-_]?shot|screen[\s-_]?capture|\bscreenshot\b/i.test(f.name);
  const big = f.w && f.h && f.w >= 1200 && f.h >= 600;
  return shotLike || big ? 'frame-studio' : 'photo-studio';
}

export default function HubApp(_props: AppProps) {
  const col = getCollection('image-suite');
  const locale = useI18n((s) => s.locale);
  const notify = useMachine((s) => s.notify);
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [lastRoute, setLastRoute] = useState('');
  if (!col) return null;
  const apps = collectionApps(col.id);
  const name = collectionName(col, locale);

  const routeFiles = async (list: FileList) => {
    const files = Array.from(list).slice(0, 40);
    let dims: { name: string; type: string; w?: number; h?: number }[] = files.map((f) => ({ name: f.name, type: f.type }));
    if (files.length === 1 && IMAGE_MIME.test(files[0].type)) {
      dims = await Promise.all(
        files.map(
          (f) =>
            new Promise<{ name: string; type: string; w?: number; h?: number }>((resolve) => {
              const url = URL.createObjectURL(f);
              const img = new Image();
              img.onload = () => {
                URL.revokeObjectURL(url);
                resolve({ name: f.name, type: f.type, w: img.naturalWidth, h: img.naturalHeight });
              };
              img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve({ name: f.name, type: f.type });
              };
              img.src = url;
            }),
        ),
      );
    }
    const target = routeDropped(dims);
    const app = target ? apps.find((a) => a.id === target) : undefined;
    if (!app) return;
    const detail = `${files.length} file${files.length > 1 ? 's' : ''} → ${app.title}`;
    setLastRoute(detail);
    launchApp(app.id, { files: files.map((f) => ({ name: f.name, type: f.type, size: f.size })) });
    notify({ title: `Routed to ${app.title}`, body: detail, kind: 'info' });
  };

  return (
    <div className="app__main app__scroll">
      <div className="hub">
        <header className="hub__head">
          <h2>{name}</h2>
          <p className="text-sm muted">{collectionDescription(col, locale)}</p>
        </header>
        <div className="hub__cards">
          {apps.map((app) => (
            <div key={app.id} className="hub__card card">
              <AppIcon id={app.iconId ?? app.id} size={72} label={app.title} />
              <div className="col" style={{ gap: 4, flex: 1 }}>
                <strong>{app.title}</strong>
                <p className="text-xs muted">{app.description}</p>
              </div>
              <Button variant="primary" icon="arrow-right" onClick={() => launchApp(app.id)}>
                Open
              </Button>
            </div>
          ))}
        </div>
        <div
          className={`hub__drop ${over ? 'is-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (e.dataTransfer.files.length) void routeFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
          aria-label="Drop images here"
        >
          <Icon name="image" size={18} />
          <span>{lastRoute || 'Drop images here — Photo Studio edits, Convert Lab batches, Frame Studio mocks up, Image Lab inspects.'}</span>
          <input ref={inputRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => e.target.files && void routeFiles(e.target.files)} />
        </div>
      </div>
    </div>
  );
}
