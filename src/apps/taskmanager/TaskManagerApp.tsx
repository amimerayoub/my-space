import { useEffect, useState } from 'react';
import type { AppProps } from '@/types';
import { useWindows } from '@/services/windows';
import { useMachine } from '@/services/machine';
import { getApp, iconIdFor } from '@/services/appRegistry';
import { AppIcon } from '@/components/AppIcon';
import { formatBytes } from '@/lib/idb';
import { Button } from '@/components/ui';

/* ---------------------------------------------------------------------------
   Task Manager: the open windows, what they cost, and a force-close.
   Memory is an estimate (heap of the page + a per-window figure); the browser
   gives no per-window number to web code.
   ------------------------------------------------------------------------- */

interface Metrics {
  heapUsed?: number;
  heapTotal?: number;
  limit?: number;
}

function heap(): Metrics {
  const m = (performance as unknown as { memory?: Metrics }).memory;
  return m ?? {};
}

export default function TaskManagerApp({ setTitle }: AppProps) {
  const windows = useWindows((s) => s.windows);
  const notes = useMachine((s) => s.notes);
  const [tick, setTick] = useState(0);
  const [metrics, setMetrics] = useState<Metrics>(heap);

  useEffect(() => setTitle('Task Manager'), [setTitle]);
  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((t) => t + 1);
      setMetrics(heap());
    }, 1500);
    return () => window.clearInterval(id);
  }, []);

  const perWindow = Math.round((metrics.heapUsed ?? 0) / Math.max(1, windows.length));

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title">Task Manager</span>
        <span className="spacer" />
        <span className="mono text-xs muted">refreshed every 1.5s · {tick}</span>
      </div>
      <div className="app__body">
        <div className="app__main app__scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Window</th>
                <th>Workspace</th>
                <th className="num">State</th>
                <th className="num">Est. memory</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {windows.map((w) => (
                <tr key={w.id}>
                  <td>
                    <span className="row">
                      <AppIcon id={iconIdFor(getApp(w.appId)) ?? 'emu'} size={32} />
                      <span className="truncate">{w.title}</span>
                    </span>
                  </td>
                  <td className="mono">{w.workspace + 1}</td>
                  <td className="num">{w.minimized ? 'hidden' : w.maximized ? 'maximised' : 'open'}</td>
                  <td className="num">{formatBytes(perWindow)}</td>
                  <td>
                    <span className="row">
                      <Button size="sm" variant="ghost" onClick={() => useWindows.getState().focus(w.id)}>
                        Focus
                      </Button>
                      <Button size="sm" variant="danger" icon="close" onClick={() => useWindows.getState().close(w.id)}>
                        End
                      </Button>
                    </span>
                  </td>
                </tr>
              ))}
              {!windows.length ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No windows open. The shell itself is not a process you can end.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>

          <p className="hint">
            Estimates only: web pages cannot see other tabs or per-window allocation. Closing a window releases what it
            held once the browser collects it.
          </p>
        </div>

        <aside className="app__pane app__scroll" aria-label="Machine">
          <p className="section-label">This machine</p>
          <div className="list">
            {[
              ['Heap used', metrics.heapUsed ? formatBytes(metrics.heapUsed) : 'unavailable'],
              ['Heap limit', metrics.limit ? formatBytes(metrics.limit) : 'unavailable'],
              ['Notes', String(notes.length)],
              ['Windows', String(windows.length)],
            ].map(([k, v]) => (
              <div key={k} className="list-row">
                <span className="list-row__title">{k}</span>
                <span className="spacer" />
                <span className="mono text-xs">{v}</span>
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="danger"
            icon="trash"
            className="pad-3"
            block
            onClick={() => {
              useWindows.getState().closeAll();
              useMachine.getState().notify({ title: 'All windows closed', kind: 'info' });
            }}
          >
            End all windows
          </Button>
        </aside>
      </div>
    </div>
  );
}
