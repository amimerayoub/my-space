import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppProps, Note } from '@/types';
import { useMachine } from '@/services/machine';
import { renderMarkdown } from '@/lib/markdown';
import { Button, EmptyState, Icon, IconButton, Input, Segmented, Toggle } from '@/components/ui';
import { useContextMenu } from '@/components/ContextMenu';

/* ---------------------------------------------------------------------------
   Notes: markdown, autosave, colours, tags, desktop sticky notes, print.
   Everything lives in IndexedDB on this device.
   ------------------------------------------------------------------------- */

const COLORS: Record<string, string | undefined> = {
  neutral: undefined,
  cyan: 'var(--color-accent-line)',
  blue: 'var(--color-info)',
  amber: 'var(--color-warning)',
  green: 'var(--color-success)',
  red: 'var(--color-error)',
};

function stamp(ts: number, locale: string) {
  return new Date(ts).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function NotesApp({ props, setTitle }: AppProps) {
  const notes = useMachine((s) => s.notes);
  const upsert = useMachine((s) => s.upsertNote);
  const remove = useMachine((s) => s.deleteNote);
  const notify = useMachine((s) => s.notify);
  const [selected, setSelected] = useState<string | null>((props.noteId as string) ?? null);
  const [view, setView] = useState<'edit' | 'read'>('read');
  const [query, setQuery] = useState('');
  const menu = useContextMenu();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // stable: `upsert` is a store action, so the mount effect above can depend on it
  const create = useCallback(() => {
    const id = upsert({ title: 'Untitled', body: '' });
    setSelected(id);
    setView('edit');
  }, [upsert]);

  useEffect(() => {
    if (props.new) create();
    else if (typeof props.noteId === 'string') setSelected(props.noteId as string);
  }, [props.noteId, props.new, create]);

  const note = useMemo(() => notes.find((n) => n.id === selected) ?? null, [notes, selected]);

  useEffect(() => {
    setTitle(note?.title || 'Notes');
  }, [note?.title, setTitle]);

  useEffect(() => {
    if (view === 'edit') bodyRef.current?.focus();
  }, [view, selected]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...notes]
      .filter((n) => !q || `${n.title} ${n.body} ${n.tags.join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [notes, query]);

  function patch(patch: Partial<Note>) {
    if (!note) return;
    upsert({ id: note.id, ...patch });
  }

  const html = useMemo(() => (note ? renderMarkdown(note.body) : ''), [note]);

  if (!notes.length && !query) {
    return (
      <div className="app">
        <div className="app__body">
          <div className="app__main">
            <EmptyState
              icon="note"
              title="No notes yet"
              body="Notes are stored in this browser only. Export a backup from Settings before you clear site data."
              action={
                <Button variant="primary" icon="plus" onClick={create}>
                  New note
                </Button>
              }
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title">{note?.title || 'Notes'}</span>
        <span className="spacer" />
        <Segmented
          label="Mode"
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'read', label: 'Read', icon: 'eye' },
            { value: 'edit', label: 'Edit', icon: 'edit' },
          ]}
        />
        {note ? (
          <>
            <IconButton
              icon="pin"
              label={note.pinned ? 'Unpin note' : 'Pin note'}
              active={note.pinned}
              onClick={() => {
                useMachine.getState().toggleNotePinned(note.id);
                notify({ title: note.pinned ? 'Unpinned' : 'Pinned', kind: 'success' });
              }}
            />
            <IconButton
              icon="monitor"
              label={note.onDesktop ? 'Unpin from desktop' : 'Pin to desktop'}
              active={!!note.onDesktop}
              onClick={() => patch({ onDesktop: !note.onDesktop, desktopPos: note.desktopPos ?? { x: 24, y: 120 } })}
            />
            <IconButton icon="print" label="Print" onClick={() => window.print()} />
            <IconButton
              icon="trash"
              label="Delete note"
              variant="danger"
              onClick={() => {
                remove(note.id);
                setSelected(null);
                notify({ title: 'Note deleted', body: 'It is gone from this device.', kind: 'warning' });
              }}
            />
          </>
        ) : null}
      </div>

      <div className="app__body">
        <aside className="app__pane app__scroll" aria-label="All notes">
          <div className="pad-3">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search notes"
              aria-label="Search notes"
            />
          </div>
          <div className="list">
            {list.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`list-row ${n.id === selected ? 'is-selected' : ''}`}
                onContextMenu={(e) =>
                  menu.open(e, [
                    { label: 'Open', icon: 'arrow-right', run: () => setSelected(n.id) },
                    {
                      label: n.pinned ? 'Unpin' : 'Pin note',
                      icon: 'pin',
                      run: () => useMachine.getState().toggleNotePinned(n.id),
                    },
                    {
                      label: n.onDesktop ? 'Remove sticky note' : 'Show as sticky note',
                      icon: 'monitor',
                      run: () =>
                        useMachine.getState().upsertNote({
                          id: n.id,
                          onDesktop: !n.onDesktop,
                          desktopPos: n.desktopPos ?? { x: 24, y: 160 },
                        }),
                    },
                    { label: '', separator: true },
                    {
                      label: 'Delete',
                      icon: 'trash',
                      danger: true,
                      run: () => {
                        useMachine.getState().deleteNote(n.id);
                        if (selected === n.id) setSelected(null);
                      },
                    },
                  ])
                }
                onClick={() => setSelected(n.id)}
                style={n.pinned ? { borderLeft: '2px solid var(--color-accent)' } : undefined}
              >
                <span className="list-row__main">
                  <span className="list-row__title truncate">{n.title || 'Untitled'}</span>
                  <span className="list-row__sub truncate">
                    {stamp(n.updatedAt, 'en')} · {n.body.trim().slice(0, 40) || 'empty'}
                  </span>
                </span>
                {n.color !== 'neutral' ? (
                  <span
                    aria-hidden="true"
                    style={{ width: 8, height: 8, borderRadius: '50%', background: COLORS[n.color] ?? 'var(--color-accent)' }}
                  />
                ) : null}
              </button>
            ))}
            {!list.length ? <p className="muted text-sm pad-3">Nothing matches “{query}”.</p> : null}
          </div>
          <div className="pad-3">
            <Button block icon="plus" onClick={create}>
              New note
            </Button>
          </div>
          {menu.element}
        </aside>

        <div className="app__main app__scroll print-area">
          {!note ? (
            <EmptyState icon="note" title="Pick a note" body="Or start a new one — autosave is on." />
          ) : (
            <div className="col pad-4" style={{ maxWidth: 720, margin: '0 auto' }}>
              <input
                className="input"
                style={{
                  border: '0',
                  background: 'transparent',
                  fontFamily: 'var(--font-display)',
                  fontSize: 'var(--text-2xl)',
                  padding: 0,
                }}
                value={note.title}
                onChange={(e) => patch({ title: e.target.value })}
                aria-label="Note title"
              />
              <div className="row wrap text-xs muted">
                <span className="mono">{stamp(note.updatedAt, 'en')}</span>
                <span>·</span>
                <span>{note.body.trim().split(/\s+/).filter(Boolean).length} words</span>
                <span className="spacer" />
                {Object.keys(COLORS).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`chip ${note.color === c ? 'is-active' : ''}`}
                    aria-label={`Colour ${c}`}
                    aria-pressed={note.color === c}
                    onClick={() => patch({ color: c })}
                    style={{ width: 22, height: 22, padding: 0, background: COLORS[c] }}
                  />
                ))}
              </div>

              {view === 'edit' ? (
                <textarea
                  ref={bodyRef}
                  className="input textarea"
                  style={{ minHeight: 320, resize: 'vertical', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)' }}
                  value={note.body}
                  onChange={(e) => patch({ body: e.target.value })}
                  placeholder="# Markdown works here"
                  aria-label="Note body"
                />
              ) : (
                <div className="md" dangerouslySetInnerHTML={{ __html: html }} />
              )}

              <div className="row wrap">
                <Input
                  value={note.tags.join(', ')}
                  onChange={(e) =>
                    patch({ tags: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })
                  }
                  placeholder="tags, comma, separated"
                  aria-label="Tags"
                  style={{ maxWidth: 280 }}
                />
                <Toggle
                  label="Sticky note on the desktop"
                  checked={!!note.onDesktop}
                  onChange={(v) => patch({ onDesktop: v, desktopPos: note.desktopPos ?? { x: 24, y: 160 } })}
                />
                <span className="spacer" />
                <Button
                  size="sm"
                  variant="ghost"
                  icon="download"
                  onClick={() => {
                    const blob = new Blob([`# ${note.title}\n\n${note.body}`], { type: 'text/markdown' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `${note.title || 'note'}.md`;
                    a.click();
                    URL.revokeObjectURL(a.href);
                  }}
                >
                  Export .md
                </Button>
              </div>
              {note.tags.length ? (
                <p className="text-xs muted">
                  <Icon name="star" size={12} /> {note.tags.join(' · ')}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <div className="app__foot row text-xs muted">
        <Icon name="shield" size={12} /> Saved on this device as you type. No server, no account.
      </div>
    </div>
  );
}
