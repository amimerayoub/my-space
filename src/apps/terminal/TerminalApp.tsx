import { useEffect, useRef, useState } from 'react';
import type { AppProps, VNode } from '@/types';
import { VFS_ROOT, VFS_TRASH, vfs } from '@/services/vfs';
import { useMachine } from '@/services/machine';
import { allApps } from '@/services/appRegistry';
import { themePacks } from '@/themes';
import { launchApp } from '@/services/launch';
import { openFile } from '@/services/launch';
import { evaluateExpression, formatGrouped } from '@/lib/calc';
import { storageEstimate, formatBytes } from '@/lib/idb';

/* ---------------------------------------------------------------------------
   Terminal: a safe, simulated shell over the virtual file system. No eval, no
   network, no host file system — every command works on VFS nodes only.
   ------------------------------------------------------------------------- */

interface Line {
  kind: 'in' | 'out' | 'err';
  text: string;
}

const HELP = `commands
  pwd · ls [path] · cd <path> · cat <file> · mkdir <name> · touch <name>
  echo <text> > <file> · rm <name> · mv <name> <dest> · find <text>
  open <file> · apps · launch <app> · theme <dark|light|auto|pack id> · notes
  calc <expression> · df · date · whoami · help · clear`;

export default function TerminalApp({ setTitle }: AppProps) {
  const notify = useMachine((s) => s.notify);
  const patch = useMachine((s) => s.patchSettings);
  const [cwd, setCwd] = useState(VFS_ROOT);
  const [lines, setLines] = useState<Line[]>([
    { kind: 'out', text: 'emu shell — type `help`. Files live in IndexedDB, not on your disk.' },
  ]);
  const [value, setValue] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [hIndex, setHIndex] = useState(-1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [lines]);

  useEffect(() => setTitle('Terminal'), [setTitle]);

  const say = (kind: Line['kind'], text: string) => setLines((l) => [...l, { kind, text }]);

  const resolve = (raw: string): VNode | undefined => {
    if (!raw || raw === '.') return vfs.get(cwd);
    if (raw === '/') return vfs.get(VFS_ROOT);
    if (raw === '..') return vfs.get(vfs.get(cwd)?.parentId ?? VFS_ROOT);
    const abs = raw.startsWith('/') ? raw : `${vfs.path(cwd)}/${raw}`.replace(/\/+/g, '/');
    return vfs.findByPath(abs) ?? vfs.children(cwd).find((n) => n.name.toLowerCase() === raw.toLowerCase());
  };

  const run = async (input: string) => {
    const [cmd, ...rest] = input.trim().split(/\s+/);
    const arg = rest.join(' ');
    if (!cmd) return;

    switch (cmd) {
      case 'help':
        return say('out', HELP);
      case 'clear':
        return setLines([]);
      case 'pwd':
        return say('out', vfs.path(cwd) || '/Home');
      case 'ls': {
        const where = arg ? resolve(arg) : vfs.get(cwd);
        if (!where) return say('err', `ls: no such folder: ${arg}`);
        const kids = vfs.children(where.id);
        if (!kids.length) return say('out', '(empty)');
        return say(
          'out',
          kids
            .map((k) => `${k.kind === 'folder' ? 'd' : '-'} ${k.name}${k.kind === 'file' ? `  ${formatBytes(k.size)}` : '/'}`)
            .join('\n'),
        );
      }
      case 'cd': {
        if (!arg || arg === '~') return setCwd(VFS_ROOT);
        const node = resolve(arg);
        if (node?.kind !== 'folder') return say('err', `cd: not a folder: ${arg}`);
        return setCwd(node.id);
      }
      case 'cat': {
        const node = resolve(arg);
        if (!node || node.kind !== 'file') return say('err', `cat: no such file: ${arg}`);
        return say('out', node.text ?? (await vfs.readText(node.id)) ?? '(binary — use `open`)');
      }
      case 'mkdir': {
        if (!arg) return say('err', 'mkdir: need a name');
        const node = await vfs.createFolder(cwd, arg);
        return say('out', `created ${vfs.path(node.id)}`);
      }
      case 'touch': {
        if (!arg) return say('err', 'touch: need a name');
        const node = await vfs.createTextFile(cwd, arg, '');
        return say('out', `created ${vfs.path(node.id)}`);
      }
      case 'echo': {
        const m = arg.match(/^([\s\S]*?)\s*>\s*(\S+)$/);
        if (!m) return say('out', arg);
        const existing = resolve(m[2]);
        if (existing?.kind === 'file') {
          await vfs.writeText(existing.id, m[1]);
          return say('out', `wrote ${vfs.path(existing.id)}`);
        }
        const node = await vfs.createTextFile(cwd, m[2], m[1]);
        return say('out', `created ${vfs.path(node.id)}`);
      }
      case 'rm': {
        const node = resolve(arg);
        if (!node) return say('err', `rm: no such item: ${arg}`);
        await vfs.trash(node.id);
        return say('out', `${node.name} → trash`);
      }
      case 'mv': {
        const [from, to] = rest;
        const node = resolve(from);
        const dest = resolve(to);
        if (!node || !dest || dest.kind !== 'folder') return say('err', 'mv: need <name> <folder>');
        await vfs.move(node.id, dest.id);
        return say('out', `moved to ${vfs.path(dest.id)}`);
      }
      case 'find': {
        const hits = vfs.search(arg, 20);
        return say('out', hits.length ? hits.map((h) => vfs.path(h.id)).join('\n') : 'nothing found');
      }
      case 'trash': {
        const kids = vfs.children(VFS_TRASH, { trashed: true });
        return say('out', kids.length ? kids.map((k) => k.name).join('\n') : 'trash is empty');
      }
      case 'open': {
        const node = resolve(arg);
        if (!node) return say('err', `open: no such file: ${arg}`);
        if (node.kind === 'folder') return setCwd(node.id);
        openFile(node.id, node.name);
        return say('out', `opened ${node.name}`);
      }
      case 'apps':
        return say('out', allApps().map((a) => `${a.id}  ${a.title}  (${a.category})`).join('\n'));
      case 'launch': {
        const id = arg.trim().toLowerCase();
        if (!allApps().some((a) => a.id === id)) return say('err', `launch: unknown app: ${id} (see \`apps\`)`);
        launchApp(id);
        return say('out', `launched ${id}`);
      }
      case 'theme': {
        const [what, value] = arg.trim().split(/\s+/);
        if (what === 'pack' && value) {
          const ids = themePacks.map((t) => t.id);
          if (!ids.includes(value)) return say('err', `theme pack: unknown id (try ${ids.join(' | ')})`);
          patch({ themePack: value });
          return say('out', `theme pack → ${value}`);
        }
        const mode = what ?? 'dark';
        if (!['dark', 'light', 'auto'].includes(mode)) {
          return say('err', 'theme: dark | light | auto | pack <' + themePacks.map((t) => t.id).join('|') + '>');
        }
        patch({ mode: mode as 'dark' | 'light' | 'auto' });
        return say('out', `theme → ${mode}`);
      }
      case 'notes': {
        const notes = useMachine.getState().notes;
        return say('out', notes.length ? notes.map((n) => `${n.id}  ${n.title}`).join('\n') : 'no notes yet');
      }
      case 'calc': {
        try {
          return say('out', formatGrouped(evaluateExpression(arg).value));
        } catch (err) {
          return say('err', err instanceof Error ? err.message : 'bad expression');
        }
      }
      case 'df': {
        const est = await storageEstimate();
        const c = vfs.counts();
        return say(
          'out',
          `files ${c.files} · folders ${c.folders} · trashed ${c.trashed} · used ${formatBytes(est.usage)}${est.quota ? ` of ${formatBytes(est.quota)}` : ''} · persisted ${est.persisted}`,
        );
      }
      case 'date':
        return say('out', new Date().toString());
      case 'whoami':
        return say('out', 'guest@emu — no account, everything is local');
      default:
        notify({ title: `Unknown command: ${cmd}`, body: 'Type `help`.', kind: 'warning' });
        return say('err', `${cmd}: command not found — try \`help\``);
    }
  };

  return (
    <div className="app" onClick={() => inputRef.current?.focus()}>
      <div className="app__bar">
        <span className="app__bar-title mono">{vfs.path(cwd) || '/Home'}</span>
        <span className="spacer" />
        <span className="muted text-xs">vfs shell</span>
      </div>
      <div className="app__main app__scroll" style={{ background: 'var(--color-bg-primary)', padding: 'var(--space-3)' }}>
        <div className="mono" style={{ fontSize: 'var(--text-sm)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
          {lines.map((l, i) => (
            <p
              key={i}
              style={{
                color:
                  l.kind === 'err'
                    ? 'var(--color-error)'
                    : l.kind === 'in'
                      ? 'var(--color-accent)'
                      : 'var(--color-text-secondary)',
              }}
            >
              {l.kind === 'in' ? `$ ${l.text}` : l.text}
            </p>
          ))}
          <p className="row" style={{ gap: 'var(--space-2)' }}>
            <span style={{ color: 'var(--color-accent)' }}>$</span>
            <input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  const cmd = value;
                  setValue('');
                  setLines((l) => [...l, { kind: 'in', text: cmd }]);
                  if (cmd.trim()) {
                    setHistory((h) => [cmd, ...h].slice(0, 50));
                    setHIndex(-1);
                  }
                  await run(cmd);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const next = Math.min(history.length - 1, hIndex + 1);
                  if (history[next]) {
                    setHIndex(next);
                    setValue(history[next]);
                  }
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = hIndex - 1;
                  setHIndex(next);
                  setValue(next >= 0 ? (history[next] ?? '') : '');
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  const [head, last] = [value.split(' ').slice(0, -1).join(' '), value.split(' ').pop() ?? ''];
                  const base = last ? resolve(last) : undefined;
                  if (last && base) setValue(`${head ? `${head} ` : ''}${base.name}`);
                }
              }}
              style={{
                flex: 1,
                background: 'none',
                border: 0,
                outline: 'none',
                color: 'var(--color-text-primary)',
                fontFamily: 'inherit',
              }}
              spellCheck={false}
              autoComplete="off"
              aria-label="Terminal input"
            />
          </p>
          <div ref={endRef} />
        </div>
      </div>
    </div>
  );
}
