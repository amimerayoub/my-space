import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { Button, Segmented } from '@/components/ui';
import { renderMarkdown } from '@/lib/markdown';
import { vfs } from '@/services/vfs';
import { useMachine } from '@/services/machine';
import { downloadBlob } from '@/services/backup';

/* ---------------------------------------------------------------------------
   Markdown — write on the left, read on the right. Opens files from Files and
   the terminal, saves back through the VFS, and can export standalone HTML.
   ------------------------------------------------------------------------- */

const SAMPLE = `# Release notes

**emu 1.0** — the whole machine lives in one tab.

## What works
- Windows: drag, snap, quarter-tiling, workspaces
- Files, Notes, Terminal and the VFS underneath them
- Themes, RTL, offline install

> Everything you write stays in this browser.

\`\`\`js
const emu = await boot();
\`\`\`
`;

export default function MarkdownApp({ props, setTitle }: AppProps) {
  const nodeId = typeof props.nodeId === 'string' ? props.nodeId : null;
  const fileName = typeof props.title === 'string' ? props.title : nodeId ? (vfs.get(nodeId)?.name ?? 'untitled.md') : 'untitled.md';
  const [text, setText] = useState(SAMPLE);
  const [view, setView] = useState<'split' | 'write' | 'read'>('split');
  const [dirty, setDirty] = useState(false);
  const loaded = useRef<string | null>(null);

  useEffect(() => setTitle(fileName), [fileName, setTitle]);

  useEffect(() => {
    if (!nodeId || loaded.current === nodeId) return;
    loaded.current = nodeId;
    void vfs.readText(nodeId).then((body) => {
      if (body) {
        setText(body);
        setDirty(false);
      }
    });
  }, [nodeId]);

  const html = useMemo(() => renderMarkdown(text), [text]);
  const stats = useMemo(() => {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return { words, chars: text.length, minutes: Math.max(1, Math.round(words / 220)) };
  }, [text]);

  const save = async () => {
    const name = /\.md$/i.test(fileName) ? fileName : `${fileName}.md`;
    if (nodeId) {
      await vfs.writeText(nodeId, text);
    } else {
      const docs = vfs.children('root').find((n) => n.name === 'Documents');
      await vfs.createTextFile(docs?.id ?? 'root', name, text, 'text/markdown');
    }
    setDirty(false);
    useMachine.getState().notify({ title: 'Saved', body: name, kind: 'success' });
  };

  const exportHtml = () => {
    const doc = `<!doctype html><meta charset="utf-8"><title>${fileName}</title>
<style>body{max-width:46rem;margin:3rem auto;padding:0 1rem;font:16px/1.6 system-ui;color:#111}pre,code{background:#f4f4f5;padding:.15rem .3rem;border-radius:4px}pre{padding:.8rem;overflow:auto}blockquote{margin:0;padding-inline-start:1rem;border-inline-start:2px solid #ccc;color:#555}</style>
${html}`;
    downloadBlob(new Blob([doc], { type: 'text/html' }), fileName.replace(/\.md$/i, '') + '.html');
  };

  return (
    <div className="app markdown">
      <header className="app__bar">
        <Segmented
          label="View"
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'write', label: 'Write' },
            { value: 'split', label: 'Split' },
            { value: 'read', label: 'Read' },
          ]}
        />
        <span className="text-xs muted">
          {stats.words} words · {stats.minutes} min read {dirty ? '· unsaved' : ''}
        </span>
        <span className="spacer" />
        <Button size="sm" icon="download" onClick={exportHtml}>
          HTML
        </Button>
        <Button size="sm" variant="primary" icon="save" onClick={() => void save()}>
          Save
        </Button>
      </header>

      <div className={`markdown__grid markdown__grid--${view}`}>
        {view !== 'read' && (
          <textarea
            className="markdown__editor mono"
            value={text}
            spellCheck={false}
            aria-label="Markdown source"
            onChange={(e) => {
              setText(e.target.value);
              setDirty(true);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                void save();
              }
            }}
          />
        )}
        {view !== 'write' && (
          <div className="markdown__preview scroll md" dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </div>
    </div>
  );
}
