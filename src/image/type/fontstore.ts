import { kv } from '@/services/kv';

/* Font registry for Type Studio: curated system stack + user-added font
   files loaded through the FontFace API and persisted as raw bytes in
   IndexedDB (kv), re-registered on next launch. 100% local. */

export interface FontEntry {
  name: string;
  custom: boolean;
}

/** label -> css family stack used on canvas */
export const SYSTEM_FONTS: { name: string; stack: string }[] = [
  { name: 'Segoe UI', stack: '"Segoe UI", system-ui, sans-serif' },
  { name: 'Segoe UI Black', stack: '"Segoe UI Black", "Arial Black", sans-serif' },
  { name: 'Arial Black', stack: '"Arial Black", Impact, sans-serif' },
  { name: 'Impact', stack: 'Impact, "Arial Black", sans-serif' },
  { name: 'Georgia', stack: 'Georgia, "Times New Roman", serif' },
  { name: 'Times New Roman', stack: '"Times New Roman", serif' },
  { name: 'Trebuchet MS', stack: '"Trebuchet MS", "Segoe UI", sans-serif' },
  { name: 'Verdana', stack: 'Verdana, "DejaVu Sans", sans-serif' },
  { name: 'Comic Sans MS', stack: '"Comic Sans MS", "Segoe Print", cursive' },
  { name: 'Courier New', stack: '"Courier New", monospace' },
  { name: 'Consolas', stack: 'Consolas, "Cascadia Mono", monospace' },
  { name: 'Palatino', stack: '"Palatino Linotype", Palatino, Georgia, serif' },
  { name: 'Garamond', stack: 'Garamond, "EB Garamond", Georgia, serif' },
  { name: 'Sakkal Majalla / Arabic', stack: '"Sakkal Majalla", "Traditional Arabic", "Segoe UI", serif' },
  { name: 'Tahoma', stack: 'Tahoma, Verdana, sans-serif' },
];

let customNames: string[] = [];

const EXT_FMT: Record<string, string> = { ttf: 'truetype', otf: 'opentype', woff: 'woff', wffm: '', woff2: 'woff2' };

async function bytesOf(buf: ArrayBuffer): Promise<{ raw: Uint8Array; ext: string }> {
  return { raw: new Uint8Array(buf), ext: '' };
}

export async function initFonts(): Promise<void> {
  const saved = (await kv.get<{ name: string; format: string; data: number[] }[]>('img.type.fonts', [])).slice(0, 40);
  for (const f of saved) {
    try {
      const face = new FontFace(f.name, new Uint8Array(f.data).buffer);
      await face.load();
      document.fonts.add(face);
      if (!customNames.includes(f.name)) customNames.push(f.name);
    } catch {
      /* bad font file — skip */
    }
  }
}

export function listFonts(): FontEntry[] {
  return [...SYSTEM_FONTS.map((f) => ({ name: f.name, custom: false })), ...customNames.map((n) => ({ name: n, custom: true }))];
}

/** CSS family stack for a chosen name: quote customs, map known labels. */
export function fontStack(name: string): string {
  const sys = SYSTEM_FONTS.find((f) => f.name === name);
  if (sys) return sys.stack;
  return `"${name.replace(/"/g, '')}", system-ui, sans-serif`;
}

/** Register + persist a dropped/selected font file. Returns the family name. */
export async function addFontFile(file: Blob, suggestedName?: string): Promise<string> {
  const buf = await file.arrayBuffer();
  const ext = suggestedName?.split('.').pop()?.toLowerCase() ?? 'ttf';
  const format = EXT_FMT[ext] ?? 'truetype';
  const name = (suggestedName ?? 'Custom font').replace(/\.(ttf|otf|woff2?|ttc)$/i, '').trim() || 'Custom font';
  const face = new FontFace(name, buf);
  await face.load();
  document.fonts.add(face);
  if (!customNames.includes(name)) customNames.push(name);
  const saved = await kv.get<{ name: string; format: string; data: number[] }[]>('img.type.fonts', []);
  const { raw } = await bytesOf(buf);
  await kv.set('img.type.fonts', [...saved.filter((f) => f.name !== name).slice(-39), { name, format, data: Array.from(raw) }]);
  return name;
}

export async function removeFont(name: string): Promise<void> {
  customNames = customNames.filter((n) => n !== name);
  for (const f of document.fonts) {
    if ((f as FontFace).family === name) document.fonts.delete(f as FontFace);
  }
  const saved = await kv.get<{ name: string }[]>('img.type.fonts', []);
  await kv.set('img.type.fonts', saved.filter((f) => f.name !== name));
}
