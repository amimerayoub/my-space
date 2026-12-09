import { PdfShell, PlaceholderPanel } from '@/pdf/ui/shell';
import { usePdfTools } from '@/pdf/ui/registry';

/* PDF Suite shell entry. The shared PdfShell carries the sidebar, drop zone
   and status bar; this file only names the app and maps tools to panels.
   Panels land with their phase; until then every tool shows the honest
   placeholder from the registry. */

export default function PdfConvertApp() {
  const tools = usePdfTools('pdf-convert');
  if (!tools.length) return null;
  return <PdfShell appId='pdf-convert' tools={tools} panel={() => PlaceholderPanel} />;
}
