import type { ToolEntry } from '@/types';

/* ---------------------------------------------------------------------------
   Connected tools. Every entry is data only: id, name, icon, how to open it
   (embedded iframe, external tab, or a native app), and its permissions.
   ------------------------------------------------------------------------- */

export const tools: ToolEntry[] = [
  {
    id: 'cyberchef',
    name: 'CyberChef',
    description: 'Encode, decode, hash, compress — the cyber swiss army knife.',
    icon: 'tool',
    iconId: 'cyberchef',
    category: 'security',
    mode: 'external',
    url: 'https://gchq.github.io/CyberChef/',
    note: 'Opens the public CyberChef build in a new tab. It runs entirely in your browser; do not paste secrets you would not put into any website.',
  },
  {
    id: 'pdf-tools',
    name: 'PDF Tools',
    description: 'Merge, split, rotate and sign PDFs without uploading them.',
    icon: 'book',
    iconId: 'pdf-editor',
    category: 'pdf',
    mode: 'native',
    appId: 'pdftools',
    note: 'Files are processed on this device with pdf-lib. Nothing leaves the browser.',
  },
  {
    id: 'image-editor',
    name: 'Image Editor',
    description: 'Draw, adjust, transform and export images on a canvas.',
    icon: 'brush',
    iconId: 'image-editor',
    category: 'image',
    mode: 'native',
    appId: 'paint',
    note: 'Brush work, filters and rotation run on a local canvas. Export writes a file to this device only.',
  },
  {
    id: 'codec',
    name: 'JSON / Base64',
    description: 'Format JSON, convert encodings, hash text.',
    icon: 'code',
    iconId: 'cyberchef',
    category: 'dev',
    mode: 'native',
    appId: 'codec',
    note: 'Base64, hex, URL, JWT and JSON transforms run in this tab. Nothing is sent anywhere.',
  },
  {
    id: 'hash',
    name: 'Hashes',
    description: 'SHA-1, SHA-256 and SHA-512 with a diff-friendly output.',
    icon: 'key',
    iconId: 'cyberchef',
    category: 'dev',
    mode: 'native',
    appId: 'codec',
    note: 'Digests are computed with SubtleCrypto on this device; the text never leaves the window.',
  },
  {
    id: 'colour',
    name: 'Colour Tools',
    description: 'Convert, sample and check contrast for any colour.',
    icon: 'palette',
    iconId: 'paint',
    category: 'text',
    mode: 'native',
    appId: 'color',
    note: 'Contrast is measured against the token sheet, so a colour you approve here is AA-safe in the shell.',
  },
  {
    id: 'markdown',
    name: 'Markdown Preview',
    description: 'Write Markdown and see it rendered live.',
    icon: 'text',
    iconId: 'text-editor',
    category: 'text',
    mode: 'native',
    appId: 'markdown',
    note: 'Rendering is local and escapes HTML before applying markup; saving writes into /Home/Documents.',
  },
  {
    id: 'diff',
    name: 'Diff Checker',
    description: 'Compare two blocks of text side by side.',
    icon: 'diff',
    iconId: 'text-editor',
    category: 'text',
    mode: 'external',
    url: 'https://www.diffchecker.com/',
    thirdParty: true,
    note: 'Third-party site. Anything you paste is sent to that site — use the local editor for private text.',
  },
  {
    id: 'regex',
    name: 'Regex Tester',
    description: 'Test regular expressions against sample text.',
    icon: 'search',
    iconId: 'text-editor',
    category: 'dev',
    mode: 'external',
    url: 'https://regex101.com/',
    thirdParty: true,
    note: 'Third-party site; your pattern and sample text are sent to it.',
  },
];

export function toolsByCategory() {
  const groups: Record<string, ToolEntry[]> = {};
  for (const t of tools) {
    (groups[t.category] ??= []).push(t);
  }
  return groups;
}
