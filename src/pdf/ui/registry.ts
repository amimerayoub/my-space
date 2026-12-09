import { useEffect, useState } from 'react';
import type { PdfToolMeta } from '../engine/types';

/* One lazy copy of the 62-entry registry, shared by the four app chunks. */

let cache: PdfToolMeta[] | null = null;
let pending: Promise<PdfToolMeta[]> | null = null;

export function loadPdfToolRegistry(): Promise<PdfToolMeta[]> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = import('@/apps/pdfsuite/tools.json')
      .then((m) => (cache = m.default as PdfToolMeta[]))
      .catch(() => {
        pending = null;
        return [];
      });
  }
  return pending;
}

/** The registry rows for one app; empty until the lazy list lands. */
export function usePdfTools(appId: string): PdfToolMeta[] {
  const [list, setList] = useState<PdfToolMeta[]>(cache?.filter((t) => t.app === appId) ?? []);
  useEffect(() => {
    let on = true;
    void loadPdfToolRegistry().then((all) => on && setList(all.filter((t) => t.app === appId)));
    return () => {
      on = false;
    };
  }, [appId]);
  return list;
}
