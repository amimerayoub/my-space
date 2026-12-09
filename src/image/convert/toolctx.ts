import { useEffect, useState } from 'react';
import { kv } from '@/services/kv';
import { useMachine } from '@/services/machine';
import { computeLite } from '@/services/device';
import { launchApp } from '@/services/launch';
import { pipeline, type Pipeline } from '../engine/pipeline';
import { decodeFile } from '../engine/decode';
import type { DropItem } from '../ui/kit';
import { canShare, copyBlob, downloadBlob, saveToFiles, shareBlob } from './export';

/* ---------------------------------------------------------------------------
   The context every Convert Lab tool receives: the shared worker pipeline,
   the Low-resource flag, notifications, export actions and "Send to…".
   Tool options persist per tool in IndexedDB (kv) — no two tools share state.
   ------------------------------------------------------------------------- */

export interface ToolCtx {
  pipeline: Pipeline;
  lowResource: boolean;
  notify: (n: { title: string; body?: string; kind: 'info' | 'success' | 'warning' | 'error' }) => void;
  copy: (blob: Blob, name: string) => Promise<void>;
  save: (blob: Blob, name: string) => Promise<void>;
  download: (blob: Blob, name: string) => void;
  share: (blob: Blob, name: string) => Promise<void>;
  canShare: boolean;
  sendTo: (appId: string, blob: Blob, name: string) => void;
}

export function useToolCtx(source = 'convert-lab'): ToolCtx {
  const notify = useMachine((s) => s.notify);
  const lowResource = useMachine((s) => s.settings.reducedMotion || computeLite(s.settings, s.phone));
  const pipe = pipeline(lowResource);
  useEffect(() => {
    pipe.setLowResource(lowResource);
  }, [pipe, lowResource]);
  return {
    pipeline: pipe,
    lowResource,
    notify,
    copy: async (blob, name) => {
      const ok = await copyBlob(blob);
      notify({ title: ok ? 'Copied to clipboard' : 'Clipboard blocked', body: ok ? name : 'This browser refuses image clipboard writes. Download instead.', kind: ok ? 'success' : 'error' });
    },
    save: async (blob, name) => {
      const saved = await saveToFiles(blob, name);
      notify({ title: 'Saved to Files', body: `Pictures/${saved}`, kind: 'success' });
    },
    download: (blob, name) => downloadBlob(blob, name),
    share: async (blob, name) => {
      const ok = await shareBlob(blob, name);
      if (!ok) notify({ title: 'Sharing unavailable', body: 'This browser has no Web Share for files.', kind: 'info' });
    },
    canShare: canShare(),
    sendTo: (appId, blob, name) => {
      launchApp(appId, { received: blob, title: name, source });
    },
  };
}

/* ---------------------------------------------------------------------------
   SVG pre-rasterization: the pipeline worker has no DOM, so SVG sources are
   sanitized + rasterized once on the main thread (cached per drop item) and
   handed to the worker as PNG. Other formats pass through untouched.
   ------------------------------------------------------------------------- */

const svgPrepped = new Map<string, Blob>();

export async function prepBlob(item: DropItem): Promise<Blob> {
  const isSvg = /\.svg$/i.test(item.name) || item.blob.type === 'image/svg+xml';
  if (!isSvg) return item.blob;
  const hit = svgPrepped.get(item.id);
  if (hit) return hit;
  const d = await decodeFile(Object.assign(item.blob, { name: item.name }), { maxSide: 8192 });
  const c = new OffscreenCanvas(d.bitmap.width, d.bitmap.height);
  c.getContext('2d')!.drawImage(d.bitmap, 0, 0);
  d.bitmap.close();
  const png = await c.convertToBlob({ type: 'image/png' });
  svgPrepped.set(item.id, png);
  return png;
}

/** Options persisted per tool in IndexedDB. */
export function useToolOpts<T extends object>(slug: string, def: T): [T, (patch: Partial<T>) => void] {  const [v, setV] = useState<T>(def);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let on = true;
    void kv.get<Partial<T> | null>(`img.opt.${slug}`, null).then((saved) => {
      if (on && saved) setV({ ...def, ...saved });
      if (on) setLoaded(true);
    });
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  const patch = (p: Partial<T>) =>
    setV((cur) => {
      const next = { ...cur, ...p };
      if (loaded) void kv.set(`img.opt.${slug}`, next);
      return next;
    });
  return [v, patch];
}
