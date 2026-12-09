/* ---------------------------------------------------------------------------
   Office (OOXML) to paper blocks. A .docx/.pptx is a zip of XML; we unzip
   locally with fflate (already a dependency for the image suite) and read the
   text runs. This is intentionally "Basic conversion": headings, paragraphs,
   lists, and images that are stored in the package. Complex layouts, charts
   and revision marks are not reproduced - the UI says so up front.
   ------------------------------------------------------------------------- */

import { unzipSync, strFromU8 } from 'fflate';
import type { PaperBlock } from './paper';

const decodeMedia = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const xmlText = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&');

export function docxToPaper(bytes: Uint8Array): PaperBlock[] {
  const zip = unzipSync(bytes.subarray(0), {
    filter: (f) => f.name === 'word/document.xml' || f.name === 'word/_rels/document.xml.rels' || /^word\/media\/image\d+\.(png|jpe?g)$/i.test(f.name),
  });
  const docXml = zip['word/document.xml'] ? strFromU8(zip['word/document.xml']) : '';
  if (!docXml) throw new Error('this .docx has no document body (maybe it is a legacy .doc - save it as .docx first)');
  const rels: Record<string, string> = {};
  const relXml = zip['word/_rels/document.xml.rels'] ? strFromU8(zip['word/_rels/document.xml.rels']) : '';
  for (const m of relXml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*\/>/g)) rels[m[1]] = m[2].replace(/^\.\.\//, '');
  const out: PaperBlock[] = [];
  const paras = docXml.match(/<w:p(?: [^>]*)?>(?:[\s\S]*?)<\/w:p>|<w:p(?: [^>]*)?\/>/g) ?? [];
  for (const para of paras.slice(0, 4000)) {
    const texts = [...para.matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => xmlText(m[1]));
    const text = texts.join('').trim();
    const style = /<w:pStyle w:val="([^"]+)"/.exec(para)?.[1] ?? '';
    const heading = /heading(\d)/i.exec(style);
    const isNum = /<w:numPr>/.test(para);
    const embed = /r:embed="([^"]+)"/.exec(para)?.[1];
    if (heading) out.push({ t: 'head', level: Math.min(3, Number(heading[1])) as 1 | 2 | 3, text: text || ' ' });
    else if (isNum) out.push({ t: 'li', text: text || '-', depth: 0 });
    else if (text) out.push({ t: 'p', text });
    if (embed) {
      const target = rels[embed];
      const entry = target && zip[target];
      if (entry) {
        const isPng = /\.png$/i.test(target!);
        out.push({ t: 'img', bytes: entry.slice(), wPt: isPng ? 380 : 420 });
      }
    }
  }
  if (!out.length) out.push({ t: 'p', text: '' });
  void decodeMedia;
  return out;
}

export function pptxToPaper(bytes: Uint8Array): PaperBlock[] {
  const zip = unzipSync(bytes.subarray(0), { filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name) });
  const names = Object.keys(zip).sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
  if (!names.length) throw new Error('this .pptx has no slides (legacy .ppt must be re-saved as .pptx)');
  const out: PaperBlock[] = [];
  names.forEach((n, i) => {
    const xml = strFromU8(zip[n]);
    out.push({ t: 'head', level: 2, text: `Slide ${i + 1}` });
    const paras = xml.match(/<a:p>([\s\S]*?)<\/a:p>/g) ?? [];
    for (const para of paras) {
      const text = [...para.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => xmlText(m[1])).join('').trim();
      if (!text) continue;
      const isTitle = /<p:sp>/.test(xml.slice(0, xml.indexOf(para) + 400)) && out.filter((b) => b.t === 'p').length === 0;
      if (isTitle && text.length < 90) out.push({ t: 'head', level: 3, text });
      else out.push({ t: 'p', text });
    }
    out.push({ t: 'break' });
  });
  return out;
}
