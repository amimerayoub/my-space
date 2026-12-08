import { useEffect, useState } from 'react';
import { faviconUrlFor, letterIcon } from '@/lib/favicon';

/* Small favicon tile used by window chrome and the alt-tab switcher:
   the site icon in, a generated letter tile out when the icon is unreachable. */
export function SiteFav({
  url,
  label,
  size = 16,
  className = 'site-fav',
}: {
  url?: string;
  label: string;
  size?: number;
  className?: string;
}) {
  const fb = letterIcon(label, 64);
  const [src, setSrc] = useState(url || fb);
  useEffect(() => setSrc(url || fb), [url, fb]);
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      className={className}
      draggable={false}
      loading="lazy"
      onError={() => setSrc(fb)}
    />
  );
}

/* Icon for a website shortcut: the site's own favicon when the browser can
   reach it, otherwise a locally generated letter tile (works offline). */

export function ShortcutIcon({
  label,
  url,
  custom,
  size = 40,
}: {
  label: string;
  url: string;
  /** user uploaded icon (data URL) wins over the favicon */
  custom?: string | null;
  size?: number;
}) {
  const probe = custom ? null : faviconUrlFor(url);
  const [src, setSrc] = useState(custom || probe || '');
  const [framed, setFramed] = useState(Boolean(custom || probe));

  useEffect(() => {
    setSrc(custom || probe || '');
    setFramed(Boolean(custom || probe));
  }, [custom, url, probe]);

  const tile = letterIcon(label, 64);
  const img = (s: string, contain = true) => (
    <img
      src={s}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      draggable={false}
      style={{ borderRadius: size * 0.18, objectFit: contain ? 'contain' : 'cover', display: 'block' }}
      onError={() => {
        setFramed(false);
        setSrc(tile);
      }}
    />
  );

  if (!src) return img(tile, false);
  if (!framed) return img(src, false);
  // the site icon sits inside the same glass tile the app pack uses
  return (
    <span className="shortcut-icon" style={{ width: size, height: size }}>
      {img(src)}
    </span>
  );
}
