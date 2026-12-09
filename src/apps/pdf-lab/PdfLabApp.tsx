import type { AppProps } from '@/types';
import { PdfShell, PlaceholderPanel } from '@/pdf/ui/shell';
import { usePdfTools } from '@/pdf/ui/registry';
import { namedPanels } from '@/pdf/ui/common';

/* PDF Suite: PDF Lab. Quick readers in lb-read, deep walkers + unlock +
   the engine-pack gate in lb-deep. */

const read = () => import('../../pdf/tools/lb-read');
const deep = () => import('../../pdf/tools/lb-deep');

const resolve = namedPanels(
  {
    'pdf-metadata': { mod: read, name: 'Metadata' },
    'remove-pdf-metadata': { mod: read, name: 'RemoveMetadata' },
    'pdf-page-counter': { mod: read, name: 'PageCounter' },
    'pdf-version-checker': { mod: read, name: 'VersionChecker' },
    'pdf-page-size-orientation': { mod: read, name: 'SizesOrientation' },
    'pdf-size-analyzer': { mod: deep, name: 'SizeAnalyzer' },
    'pdf-structure-inspector': { mod: deep, name: 'StructureInspector' },
    'pdf-font-inspector': { mod: deep, name: 'FontInspector' },
    'pdf-color-space-inspector': { mod: deep, name: 'ColorInspector' },
    'pdf-attachment-extractor': { mod: deep, name: 'Attachments' },
    'pdf-word-counter': { mod: deep, name: 'WordCounter' },
    'unlock-pdf': { mod: deep, name: 'UnlockPdf' },
    'protect-pdf': { mod: deep, name: 'ProtectPdf' },
    'change-pdf-password': { mod: deep, name: 'ChangePassword' },
    'restrict-pdf-permissions': { mod: deep, name: 'RestrictPermissions' },
  },
  PlaceholderPanel,
);

export default function PdfLabApp({ props }: AppProps) {
  const tools = usePdfTools('pdf-lab');
  if (!tools.length) return null;
  return <PdfShell appId="pdf-lab" tools={tools} panel={(meta) => resolve(meta.slug)} external={props} />;
}
