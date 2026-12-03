import { idb } from '@/lib/idb';
import type { VNode } from '@/types';

/* ---------------------------------------------------------------------------
   Virtual file system.
   Metadata lives in the `nodes` store; binary content in `blobs` (by blobKey).
   Text under 512 KiB is inlined on the node so search and previews stay cheap.
   Every mutation is one IndexedDB write; no in-memory-only state survives a
   reload except the caches below, which are rebuilt from disk at boot.
   ------------------------------------------------------------------------- */

const TEXT_LIMIT = 512 * 1024;
const ROOT = 'root';
const TRASH = 'trash'; // virtual folder id, not a real node

const uid = () => `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function ext(name: string) {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function mimeForName(name: string): string {
  const e = ext(name);
  const map: Record<string, string> = {
    md: 'text/markdown',
    markdown: 'text/markdown',
    txt: 'text/plain',
    json: 'application/json',
    js: 'text/javascript',
    ts: 'text/typescript',
    tsx: 'text/typescript',
    jsx: 'text/javascript',
    css: 'text/css',
    html: 'text/html',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    pdf: 'application/pdf',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    mp4: 'video/mp4',
    webm: 'video/webm',
    zip: 'application/zip',
    csv: 'text/csv',
    log: 'text/plain',
  };
  return map[e] ?? 'application/octet-stream';
}

export function isTextMime(mime: string) {
  return (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'image/svg+xml' ||
    mime === 'application/xml'
  );
}

class VFS {
  private nodes = new Map<string, VNode>();
  private version = 0;
  private listeners = new Set<() => void>();
  private loaded = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getVersion = () => this.version;

  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  async init(): Promise<void> {
    if (this.loaded) return;
    const all = await idb.getAll<VNode>('nodes');
    this.nodes.clear();
    for (const n of all) this.nodes.set(n.id, n);
    if (!this.nodes.has(ROOT)) await this.seed();
    this.loaded = true;
    this.emit();
  }

  private async seed() {
    const now = Date.now();
    const mk = (n: Partial<VNode> & Pick<VNode, 'name' | 'kind'>): VNode => ({
      id: uid(),
      parentId: ROOT,
      mime: n.kind === 'folder' ? 'inode/directory' : mimeForName(n.name),
      size: 0,
      createdAt: now,
      updatedAt: now,
      ...n,
    });
    const root: VNode = {
      id: ROOT,
      parentId: null,
      name: 'Home',
      kind: 'folder',
      mime: 'inode/directory',
      size: 0,
      createdAt: now,
      updatedAt: now,
    };
    const docs = mk({ name: 'Documents', kind: 'folder' });
    const projects = mk({ name: 'Projects', kind: 'folder' });
    const pictures = mk({ name: 'Pictures', kind: 'folder' });
    const music = mk({ name: 'Music', kind: 'folder' });
    const downloads = mk({ name: 'Downloads', kind: 'folder' });

    const plan = mk({
      name: 'plan.md',
      kind: 'file',
      parentId: docs.id,
      mime: 'text/markdown',
      text: `# A small plan

- [x] Boot the machine
- [ ] Write something down
- [ ] Pin a website to the desktop
- [ ] Export a backup

Everything here is a file. Files live in IndexedDB, on this device.
`,
    });
    plan.size = plan.text!.length;

    const welcome = mk({
      name: 'read-me-first.txt',
      kind: 'file',
      parentId: ROOT,
      mime: 'text/plain',
      text: `emu — a desktop in your browser.

Drag windows to the edges to snap them.
Ctrl/Cmd + K searches apps, notes, files and can do maths.
Settings → Storage shows what this machine keeps on disk.
`,
    });
    welcome.size = welcome.text!.length;

    const scratch = mk({
      name: 'scratch.txt',
      kind: 'file',
      parentId: projects.id,
      mime: 'text/plain',
      text: 'nothing here yet\n',
    });
    scratch.size = 11;

    const seedNodes = [root, docs, projects, pictures, music, downloads, plan, welcome, scratch];
    await Promise.all(seedNodes.map((n) => idb.put('nodes', n.id, n, true)));
    for (const n of seedNodes) this.nodes.set(n.id, n);
  }

  get(id: string): VNode | undefined {
    return this.nodes.get(id);
  }

  all(): VNode[] {
    return [...this.nodes.values()];
  }

  /** Nodes in a folder, folders first then alphabetical (numeric-aware). */
  children(parentId: string, opts: { trashed?: boolean } = {}): VNode[] {
    const trashed = opts.trashed ?? false;
    return [...this.nodes.values()]
      .filter((n) => (trashed ? !!n.trashedAt : !n.trashedAt && n.parentId === parentId))
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });
  }

  counts() {
    let files = 0;
    let folders = 0;
    let bytes = 0;
    let trashed = 0;
    for (const n of this.nodes.values()) {
      if (n.trashedAt) trashed++;
      if (n.kind === 'file') {
        files++;
        bytes += n.size;
      } else if (!n.trashedAt) folders++;
    }
    return { files, folders, bytes, trashed };
  }

  path(id: string): string {
    const parts: string[] = [];
    let cur = this.nodes.get(id);
    let guard = 0;
    while (cur && cur.id !== ROOT && guard++ < 64) {
      parts.unshift(cur.name);
      cur = cur.parentId ? this.nodes.get(cur.parentId) : undefined;
    }
    return '/' + parts.join('/');
  }

  findByPath(path: string): VNode | undefined {
    const parts = path.split('/').filter(Boolean);
    let cur: VNode | undefined = this.nodes.get(ROOT);
    for (const part of parts) {
      if (!cur) return undefined;
      cur = [...this.nodes.values()].find(
        (n) => n.parentId === cur!.id && n.name.toLowerCase() === part.toLowerCase() && !n.trashedAt,
      );
    }
    return cur;
  }

  uniqueName(parentId: string, name: string): string {
    const siblings = new Set(
      [...this.nodes.values()]
        .filter((n) => n.parentId === parentId && !n.trashedAt)
        .map((n) => n.name.toLowerCase()),
    );
    if (!siblings.has(name.toLowerCase())) return name;
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const suffix = dot > 0 ? name.slice(dot) : '';
    let i = 2;
    while (siblings.has(`${base} (${i})${suffix}`.toLowerCase())) i++;
    return `${base} (${i})${suffix}`;
  }

  private async persist(node: VNode) {
    this.nodes.set(node.id, node);
    await idb.put('nodes', node.id, node, true);
    this.emit();
  }

  async createFolder(parentId: string, name: string): Promise<VNode> {
    const now = Date.now();
    const node: VNode = {
      id: uid(),
      parentId,
      name: this.uniqueName(parentId, name || 'New folder'),
      kind: 'folder',
      mime: 'inode/directory',
      size: 0,
      createdAt: now,
      updatedAt: now,
    };
    await this.persist(node);
    return node;
  }

  async createTextFile(parentId: string, name: string, text = '', mime?: string): Promise<VNode> {
    const now = Date.now();
    const node: VNode = {
      id: uid(),
      parentId,
      name: this.uniqueName(parentId, name || 'Untitled.txt'),
      kind: 'file',
      mime: mime ?? mimeForName(name || 'Untitled.txt'),
      size: new Blob([text]).size,
      text,
      createdAt: now,
      updatedAt: now,
    };
    await this.persist(node);
    return node;
  }

  async createFile(parentId: string, file: File): Promise<VNode> {
    const now = Date.now();
    const id = uid();
    const node: VNode = {
      id,
      parentId,
      name: this.uniqueName(parentId, file.name || 'file'),
      kind: 'file',
      mime: file.type || mimeForName(file.name),
      size: file.size,
      createdAt: now,
      updatedAt: now,
    };
    if (file.size <= TEXT_LIMIT && (isTextMime(node.mime) || !node.mime)) {
      const text = await file.text();
      node.text = text;
      node.size = new Blob([text]).size;
    } else {
      node.blobKey = id;
      await idb.put('blobs', node.blobKey, file);
    }
    await this.persist(node);
    return node;
  }

  async writeText(id: string, text: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node) return;
    const next: VNode = {
      ...node,
      text,
      blobKey: undefined,
      size: new Blob([text]).size,
      mime: isTextMime(node.mime) ? node.mime : 'text/plain',
      updatedAt: Date.now(),
    };
    await this.persist(next);
  }

  async writeBlob(id: string, blob: Blob, mime?: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node) return;
    const key = node.blobKey ?? id;
    await idb.put('blobs', key, blob);
    await this.persist({
      ...node,
      blobKey: key,
      text: undefined,
      mime: mime ?? node.mime,
      size: blob.size,
      updatedAt: Date.now(),
    });
  }

  async readText(id: string): Promise<string> {
    const node = this.nodes.get(id);
    if (!node) return '';
    if (typeof node.text === 'string') return node.text;
    if (node.blobKey) {
      const blob = await idb.get<Blob>('blobs', node.blobKey);
      if (blob) return await blob.text();
    }
    return '';
  }

  async readBlob(id: string): Promise<Blob | null> {
    const node = this.nodes.get(id);
    if (!node) return null;
    if (node.blobKey) return (await idb.get<Blob>('blobs', node.blobKey)) ?? null;
    if (typeof node.text === 'string') return new Blob([node.text], { type: node.mime });
    return new Blob([], { type: node.mime });
  }

  /** Object URL for media previews. Caller owns revocation. */
  async objectURL(id: string): Promise<string | null> {
    const blob = await this.readBlob(id);
    return blob ? URL.createObjectURL(blob) : null;
  }

  async rename(id: string, name: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node || !name.trim()) return;
    const next: VNode = {
      ...node,
      name: this.uniqueName(node.parentId ?? ROOT, name.trim()),
      mime: node.kind === 'file' ? mimeForName(name.trim()) || node.mime : node.mime,
      updatedAt: Date.now(),
    };
    await this.persist(next);
  }

  private descendants(id: string): VNode[] {
    const out: VNode[] = [];
    const walk = (parent: string) => {
      for (const n of this.nodes.values()) {
        if (n.parentId === parent) {
          out.push(n);
          if (n.kind === 'folder') walk(n.id);
        }
      }
    };
    walk(id);
    return out;
  }

  async move(id: string, parentId: string): Promise<boolean> {
    const node = this.nodes.get(id);
    if (!node || node.id === ROOT || id === parentId) return false;
    if (node.kind === 'folder' && this.descendants(id).some((n) => n.id === parentId)) return false;
    const next: VNode = {
      ...node,
      parentId,
      name: this.uniqueName(parentId, node.name),
      updatedAt: Date.now(),
    };
    await this.persist(next);
    return true;
  }

  async trash(id: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node || node.id === ROOT || node.trashedAt) return;
    // Only the top-level node is marked: children stay with their parent and
    // disappear from listings because the parent is in the trash.
    await this.persist({
      ...node,
      trashedAt: Date.now(),
      originalParentId: node.parentId,
      updatedAt: Date.now(),
    });
  }

  async restore(id: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node) return;
    const parent = node.originalParentId && this.nodes.get(node.originalParentId) ? node.originalParentId : ROOT;
    await this.persist({ ...node, parentId: parent, trashedAt: undefined, originalParentId: undefined });
  }

  async deleteForever(id: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node) return;
    for (const n of [node, ...this.descendants(id)]) {
      if (n.blobKey) await idb.delete('blobs', n.blobKey);
      await idb.delete('nodes', n.id);
      this.nodes.delete(n.id);
    }
    this.emit();
  }

  async emptyTrash(): Promise<void> {
    const trashed = [...this.nodes.values()].filter((n) => n.trashedAt);
    for (const n of trashed) await this.deleteForever(n.id);
    this.emit();
  }

  async toggleStar(id: string): Promise<void> {
    const node = this.nodes.get(id);
    if (!node) return;
    await this.persist({ ...node, starred: !node.starred, updatedAt: Date.now() });
  }

  async writeBinaryBack(id: string, blob: Blob, mime: string): Promise<void> {
    await this.writeBlob(id, blob, mime);
  }

  /** Replace the entire tree (used by backup import). */
  async replaceAll(nodes: VNode[]): Promise<void> {
    for (const n of [...this.nodes.values()]) {
      if (n.blobKey) await idb.delete('blobs', n.blobKey);
    }
    await idb.clear('nodes');
    this.nodes.clear();
    for (const n of nodes) {
      this.nodes.set(n.id, n);
      await idb.put('nodes', n.id, n, true);
    }
    this.emit();
  }

  async rawNodes(): Promise<VNode[]> {
    return [...this.nodes.values()];
  }

  /** Flat list for search. */
  search(query: string, limit = 20): VNode[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return [...this.nodes.values()]
      .filter((n) => !n.trashedAt && n.id !== ROOT)
      .map((n) => {
        const nameHit = n.name.toLowerCase().includes(q);
        const textHit = typeof n.text === 'string' && n.text.toLowerCase().includes(q);
        const score = nameHit ? 3 : textHit ? 1 : 0;
        return { n, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.n);
  }
}

export const vfs = new VFS();
export { ROOT as VFS_ROOT, TRASH as VFS_TRASH };
