/* ---------------------------------------------------------------------------
   PDF Suite shared types. Pure data; no DOM, no imports from the libraries,
   so unit tests can use them directly.
   ------------------------------------------------------------------------- */

export type PdfTier = 1 | 2 | 3 | 4;

export interface PdfToolMeta {
  id: string;
  app: string;
  slug: string;
  name: string;
  description: string;
  group: string;
  tier: PdfTier;
  /** engine pack id required ('secure', 'latex'), null when nothing extra is needed */
  pack: string | null;
  batch: boolean;
  /** the other collection that lists this exact tool; search shows it once */
  sharedWith: string | null;
  inputs: string[];
  outputs: string[];
  tags: string[];
}

/** One loaded file on the workspace: bytes stay owned by whoever needs them. */
export interface PdfDoc {
  id: string;
  name: string;
  bytes: Uint8Array;
  /** page count when known without a full parse */
  pages: number | null;
  size: number;
  /** 'other' = accepted because the active tool lists a non-pdf input; bytes load lazily */
  kind: 'pdf' | 'image' | 'text' | 'office';
  file?: File;
}

export type PdfRange = { from: number; to: number };

/** Parsed `2-4, 9, 12-` input: inclusive 1-based ranges, empty = invalid. */
export interface RangeSpec {
  ok: boolean;
  error?: string;
  ranges: PdfRange[];
}
