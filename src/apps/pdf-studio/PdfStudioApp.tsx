import type { AppProps } from '@/types';
import { PdfShell, PlaceholderPanel } from '@/pdf/ui/shell';
import { usePdfTools } from '@/pdf/ui/registry';
import { namedPanels } from '@/pdf/ui/common';

/* PDF Suite: PDF Studio. Reading panels (viewer, present, capture, compare)
   load from st-view; ink panels (markup, sign, redact, flatten) from st-ink.
   Both are lazy: opening the collection icon loads neither until a tool picks
   one, and pdf.js itself only arrives with the first rendered page. */

const view = () => import('../../pdf/tools/st-view');
const ink = () => import('../../pdf/tools/st-ink');

const resolve = namedPanels(
  {
    'pdf-viewer': { mod: view, name: 'PdfViewer' },
    'pdf-presentation': { mod: view, name: 'Present' },
    'pdf-screenshot': { mod: view, name: 'Screenshot' },
    'compare-pdfs': { mod: view, name: 'Compare' },
    'pdf-annotator': { mod: ink, name: 'Annotator' },
    'pdf-editor': { mod: ink, name: 'Editor' },
    'pdf-studio': { mod: ink, name: 'Studio' },
    'sign-pdf': { mod: ink, name: 'Sign' },
    'redact-pdf': { mod: ink, name: 'Redact' },
    'flatten-pdf-form': { mod: ink, name: 'FlattenForms' },
  },
  PlaceholderPanel,
);

export default function PdfStudioApp({ props }: AppProps) {
  const tools = usePdfTools('pdf-studio');
  if (!tools.length) return null;
  return <PdfShell appId="pdf-studio" tools={tools} panel={(meta) => resolve(meta.slug)} external={props} />;
}
