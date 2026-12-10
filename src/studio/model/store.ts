import { kv } from '@/services/kv';
import type { Doc } from './types';

/* ---------------------------------------------------------------------------
   Project persistence. Documents (JSON only, assets live in the blob store)
   are kept in the shared 'state' kv space under studio.doc.<id>. An index
   list drives the start screen's "Recent projects". Every save keeps up to
   20 rolling versions so an autosave crash never loses the last hour.
 ------------------------------------------------------------------------- */

const INDEX = 'studio.docs';
const MAX_VERSIONS = 20;

export interface DocIndexEntry {
  id: string;
  name: string;
  kind: string;
  modified: number;
  w: number;
  h: number;
  pages: number;
}

export async function listDocs(): Promise<DocIndexEntry[]> {
  return kv.get<DocIndexEntry[]>(INDEX, []);
}

async function setIndex(list: DocIndexEntry[]): Promise<void> {
  await kv.set(INDEX, list);
}

export async function saveDoc(doc: Doc): Promise<void> {
  const entry: DocIndexEntry = {
    id: doc.id,
    name: doc.name,
    kind: doc.meta.kind ?? 'custom',
    modified: Date.now(),
    w: doc.size.w,
    h: doc.size.h,
    pages: doc.pages.length,
  };
  await kv.set(`studio.doc.${doc.id}`, doc);
  const list = (await listDocs()).filter((d) => d.id !== doc.id);
  list.unshift(entry);
  await setIndex(list.slice(0, 60));
}

export async function loadDoc(id: string): Promise<Doc | null> {
  return kv.get<Doc | null>(`studio.doc.${id}`, null);
}

export async function deleteDoc(id: string): Promise<void> {
  await kv.remove(`studio.doc.${id}`);
  await setIndex((await listDocs()).filter((d) => d.id !== id));
  await kv.remove(`studio.vers.${id}`);
}

/** Snapshot the doc before risky ops / periodically; newest first. */
export async function pushVersion(doc: Doc): Promise<void> {
  const key = `studio.vers.${doc.id}`;
  const vers = kv.get<Doc[]>(key, []);
  const list = [structuredClone(doc), ...(await vers)].slice(0, MAX_VERSIONS);
  await kv.set(key, list);
}

export async function getVersions(id: string): Promise<Doc[]> {
  return kv.get<Doc[]>(`studio.vers.${id}`, []);
}
