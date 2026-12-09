import type { AppProps } from '@/types';
import { PdfShell, PlaceholderPanel } from '@/pdf/ui/shell';
import { usePdfTools } from '@/pdf/ui/registry';
import { namedPanels } from '@/pdf/ui/common';

/* PDF Suite: PDF Convert. To-pdf writers and from-pdf readers are two lazy
   modules; latex-editor stays the honest placeholder (tier 4, pack slot). */

const to = () => import('../../pdf/tools/cv-to');
const from = () => import('../../pdf/tools/cv-from');

const resolve = namedPanels(
  {
    'image-to-pdf': { mod: to, name: 'ImagesToPdf' },
    'text-to-pdf': { mod: to, name: 'DocsToPdf' },
    'markdown-to-pdf': { mod: to, name: 'DocsToPdf' },
    'html-to-pdf': { mod: to, name: 'DocsToPdf' },
    'word-to-pdf': { mod: to, name: 'WordToPdf' },
    'powerpoint-to-pdf': { mod: to, name: 'PowerPointToPdf' },
    'compress-pdf': { mod: to, name: 'Compress' },
    'pdf-to-images': { mod: from, name: 'PdfToImages' },
    'pdf-to-jpg': { mod: from, name: 'PdfToJpg' },
    'pdf-to-png': { mod: from, name: 'PdfToPng' },
    'pdf-to-webp': { mod: from, name: 'PdfToWebp' },
    'pdf-to-text': { mod: from, name: 'PdfToText' },
    'pdf-to-html': { mod: from, name: 'PdfToHtml' },
    'extract-pdf-images': { mod: from, name: 'ExtractImages' },
  },
  PlaceholderPanel,
);

export default function PdfConvertApp({ props }: AppProps) {
  const tools = usePdfTools('pdf-convert');
  if (!tools.length) return null;
  return <PdfShell appId="pdf-convert" tools={tools} panel={(meta) => resolve(meta.slug)} external={props} />;
}
