import type { AppProps } from '@/types';
import { PdfShell, PlaceholderPanel } from '@/pdf/ui/shell';
import { usePdfTools } from '@/pdf/ui/registry';
import { namedPanels } from '@/pdf/ui/common';

/* PDF Suite: Page Tools. Panels arrive per group chunk (organize, geometry,
   imposition, stamping); unmapped tools keep the honest placeholder. */

const org = () => import('../../pdf/tools/pt-org');
const size = () => import('../../pdf/tools/pt-size');
const imp = () => import('../../pdf/tools/pt-impose');
const stamp = () => import('../../pdf/tools/pt-stamp');

const resolve = namedPanels(
  {
    'merge-pdf': { mod: org, name: 'Merge' },
    'split-pdf': { mod: org, name: 'Split' },
    'extract-pages': { mod: org, name: 'ExtractPages' },
    'delete-pages': { mod: org, name: 'DeletePages' },
    'remove-pages-by-range': { mod: org, name: 'RemoveByRange' },
    'extract-odd-even-pages': { mod: org, name: 'OddEven' },
    'merge-front-back-scans': { mod: org, name: 'FrontBack' },
    'reorder-pages': { mod: org, name: 'Reorder' },
    'reverse-pages': { mod: org, name: 'ReversePages' },
    'duplicate-pages': { mod: org, name: 'DuplicateWithChoice' },
    'rotate-pages': { mod: org, name: 'RotateAll' },
    'page-organizer': { mod: org, name: 'Organizer' },
    'crop-pdf': { mod: size, name: 'Crop' },
    'resize-pdf-pages': { mod: size, name: 'Resize' },
    'add-margins': { mod: size, name: 'Margins' },
    'n-up-pdf': { mod: imp, name: 'NUp' },
    'pdf-booklet': { mod: imp, name: 'Booklet' },
    'add-watermark': { mod: stamp, name: 'Watermark' },
    'add-page-numbers': { mod: stamp, name: 'PageNumbers' },
    'pdf-header-footer': { mod: stamp, name: 'HeaderFooter' },
    'add-date': { mod: stamp, name: 'AddDate' },
    'bates-numbering': { mod: stamp, name: 'Bates' },
  },
  PlaceholderPanel,
);

export default function PageToolsApp({ props }: AppProps) {
  const tools = usePdfTools('page-tools');
  if (!tools.length) return null;
  return <PdfShell appId="page-tools" tools={tools} panel={(meta) => resolve(meta.slug)} external={props} />;
}
