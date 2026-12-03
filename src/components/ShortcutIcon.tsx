import { useEffect, useState } from 'react';
import { faviconUrlFor, letterIcon } from '@/lib/favicon';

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
  const [src, setSrc] = useState(custom ?? '');

  useEffect(() => {
    setSrc(custom ?? '');
  }, [custom, url]);

  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        style={{ borderRadius: size * 0.22, objectFit: 'contain', background: 'var(--color-bg-tertiary)' }}
        onError={() => setSrc(letterIcon(label, size))}
      />
    );
  }

  return (
    <img
      src={probe ?? letterIcon(label, size)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      style={{ borderRadius: size * 0.22, objectFit: 'contain', background: probe ? 'var(--color-bg-tertiary)' : 'transparent' }}
      onError={() => setSrc(letterIcon(label, size))}
    />
  );
}
