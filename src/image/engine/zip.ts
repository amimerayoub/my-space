/* Streaming ZIP via lazy fflate. The module only downloads when a batch
   export actually runs, and never prefetches. Images are already compressed,
   so entries are stored (ZipPassThrough) — zero CPU, true streaming. */

export interface ZipEntry {
  name: string;
  data: Blob | Uint8Array;
}

export async function zipStream(entries: ZipEntry[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const { Zip, ZipPassThrough } = await import('fflate');
  return new Promise<Blob>((resolve, reject) => {
    const chunks: BlobPart[] = [];
    const z = new Zip((err, data, final) => {
      if (err) reject(err);
      else {
        if (data) chunks.push(data);
        if (final) resolve(new Blob(chunks, { type: 'application/zip' }));
      }
    });
    (async () => {
      const parts = entries.map((e) => {
        const p = new ZipPassThrough(e.name);
        z.add(p);
        return p;
      });
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const bytes = e.data instanceof Uint8Array ? e.data : new Uint8Array(await e.data.arrayBuffer());
        parts[i].push(bytes, true); // close this file; z.end() closes the archive
        onProgress?.(i + 1, entries.length);
      }
      z.end();
    })().catch(reject);
  });
}
