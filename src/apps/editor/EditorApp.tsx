import { useEffect, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { VFS_ROOT, vfs, mimeForName, isTextMime } from '@/services/vfs';
import { useMachine } from '@/services/machine';
import { Button, Icon, Segmented } from '@/components/ui';
import { renderMarkdown } from '@/lib/markdown';

/* ---------------------------------------------------------------------------
   Text & code editor over the virtual file system. Saving writes back to the
   same node; new files are created in Documents unless a path was given.
   ------------------------------------------------------------------------- */

export default function EditorApp({ props, setTitle }: AppProps) {
  const notify = useMachine((s) => s.notify);
  const nodeId = typeof props.nodeId === 'string' ? props.nodeId : null;
  const name = String(props.title ?? 'untitled.txt');
  const [text, setText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [id, setId] = useState<string | null>(nodeId);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    if (!nodeId) {
      setText('');
      setId(null);
      setTitle(name);
      return;
    }
    void vfs.readText(nodeId).then((value) => {
      if (!alive) return;
      setText(value ?? '');
      setDirty(false);
      setTitle(vfs.path(nodeId));
    });
    return () => {
      alive = false;
    };
  }, [nodeId, name, setTitle]);

  const save = async () => {
    const node = id ? vfs.get(id) : undefined;
    if (node) {
      await vfs.writeText(node.id, text);
      setDirty(false);
      notify({ title: 'Saved', body: vfs.path(node.id), kind: 'success', timeout: 1800 });
      return node.id;
    }
    const created = await vfs.createTextFile(findDocs(), name, text, mimeForName(name));
    setId(created.id);
    setDirty(false);
    setTitle(vfs.path(created.id));
    notify({ title: 'File created', body: created.name, kind: 'success' });
    return created.id;
  };

  const isPreviewable = /\.(md|markdown)$/i.test(name) || (id ? vfs.get(id)?.mime === 'text/markdown' : false);

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title truncate">{id ? vfs.path(id) : name}</span>
        <span className="spacer" />
        {isPreviewable ? (
          <Segmented
            label="View"
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'write', label: 'Write', icon: 'edit' },
              { value: 'preview', label: 'Preview', icon: 'eye' },
            ]}
          />
        ) : null}
        <Button size="sm" variant={dirty ? 'primary' : 'ghost'} icon="save" onClick={() => void save()}>
          {dirty ? 'Save' : 'Saved'}
        </Button>
        <Button size="sm" variant="ghost" icon="print" onClick={() => window.print()}>
          Print
        </Button>
      </div>
      <div className="app__body">
        <div className="app__main app__scroll print-area" style={{ display: 'flex', flexDirection: 'column' }}>
          {mode === 'write' || !isPreviewable ? (
            <textarea
              ref={areaRef}
              value={text}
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
              spellCheck={false}
              aria-label="File contents"
              style={{
                flex: 1,
                border: 0,
                outline: 'none',
                resize: 'none',
                padding: 'var(--space-4)',
                background: 'var(--color-bg-primary)',
                color: 'var(--color-text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-sm)',
                lineHeight: 1.6,
                tabSize: 2,
              }}
            />
          ) : (
            <div className="md pad-6" style={{ padding: 'var(--space-6)', maxWidth: 760 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />
          )}
        </div>
      </div>
      <div className="app__foot row text-xs muted">
        <Icon name="info" size={12} />
        {text.split('\n').length} lines · {text.length} characters ·{' '}
        {id ? `saved in ${vfs.path(id).split('/').slice(0, -1).join('/') || '/Home'}` : 'not saved yet'} · Ctrl/⌘+S
        {!isTextMime(id ? (vfs.get(id)?.mime ?? '') : mimeForName(name)) ? ' · binary file, editing disabled' : ''}
      </div>
    </div>
  );
}

function findDocs(): string {
  const docs = vfs.children(VFS_ROOT).find((n) => n.name === 'Documents' && n.kind === 'folder');
  return docs?.id ?? VFS_ROOT;
}
