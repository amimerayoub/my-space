import { vfs, VFS_ROOT } from '@/services/vfs';
import type { DropItem } from '../ui/kit';

/* ---------------------------------------------------------------------------
   Export paths shared by every Convert Lab tool: download, clipboard,
   emu Files (VFS Pictures folder), Web Share, and the filename template.
   All local: no fetch, no uploads.
   ------------------------------------------------------------------------- */

export function applyTemplate(template: string, item: DropItem, w: number, h: number, ext: string): string {
  const base = item.name.replace(/\.[^.]+$/, '') || 'image';
  const t = template
    .replace(/\{name\}/g, base)
    .replace(/\{width\}/g, String(w))
    .replace(/\{height\}/g, String(h))
    .replace(/\{ext\}/g, ext)
    .trim();
  const name = t || base;
  return name.toLowerCase().endsWith('.' + ext) ? name : `${name}.${ext}`;
}

export function extForMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    case 'image/bmp':
      return 'bmp';
    case 'image/vnd.microsoft.icon':
      return 'ico';
    case 'application/zip':
      return 'zip';
    default:
      return 'bin';
  }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyBlob(blob: Blob): Promise<boolean> {
  try {
    const CI = (globalThis as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
    if (!CI || !navigator.clipboard?.write) return false;
    await navigator.clipboard.write([new CI({ [blob.type]: blob })]);
    return true;
  } catch {
    return false;
  }
}

async function picturesFolder(): Promise<string> {
  const kids = vfs.children(VFS_ROOT).find((n) => n.kind === 'folder' && n.name === 'Pictures');
  if (kids) return kids.id;
  const f = await vfs.createFolder(VFS_ROOT, 'Pictures');
  return f.id;
}

/** Save into emu Files under Pictures (or a named subfolder). Returns the node name. */
export async function saveToFiles(blob: Blob, name: string, sub?: string): Promise<string> {
  let parent = await picturesFolder();
  if (sub) {
    const existing = vfs.children(parent).find((n) => n.kind === 'folder' && n.name === sub);
    parent = existing ? existing.id : (await vfs.createFolder(parent, sub)).id;
  }
  const file = new File([blob], name, { type: blob.type });
  await vfs.createFile(parent, file);
  return name;
}

export function canShare(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.canShare;
}

export async function shareBlob(blob: Blob, name: string): Promise<boolean> {
  try {
    if (!canShare()) return false;
    const file = new File([blob], name, { type: blob.type });
    if (!navigator.canShare({ files: [file] })) return false;
    await navigator.share({ files: [file], title: name });
    return true;
  } catch {
    return false;
  }
}
