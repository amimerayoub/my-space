import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import { SiteFav } from './ShortcutIcon';
import { useUi } from '@/services/ui';
import { useMachine } from '@/services/machine';
import { useWindows } from '@/services/windows';
import { useI18n, useT } from '@/services/i18n';
import { switcherList, SHORTCUTS } from '@/services/shortcuts';
import { verifyPin } from '@/services/pin';
import { powerOn, restartMachine } from '@/services/power';
import { getApp, iconIdFor } from '@/services/appRegistry';
import { Button, Input, Kbd, Modal } from './ui';
import { useContextMenu } from './ContextMenu';

/* --------------------------------- toasts -------------------------------- */

export function Toasts() {
  const toasts = useMachine((s) => s.toasts);
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" role="log" aria-live="polite">
      {toasts.map((t) => (
        <div className={`toast toast--${t.kind}`} key={t.id}>
          <span className="toast__bar" aria-hidden="true" />
          <div className="grow">
            <p className="notif__title">{t.title}</p>
            {t.body ? <p className="notif__body">{t.body}</p> : null}
            {t.action ? (
              <button
                type="button"
                className="text-sm"
                style={{ color: 'var(--color-accent)', marginTop: 4 }}
                onClick={t.action.run}
              >
                {t.action.label}
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Dismiss"
            onClick={() => useMachine.getState().dismissToast(t.id)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------- overview -------------------------------- */

export function Overview() {
  const t = useT();
  const menu = useContextMenu();
  const open = useUi((s) => s.overview);
  const windows = useWindows((s) => s.windows);
  const activeWorkspace = useWindows((s) => s.activeWorkspace);
  const count = useWindows((s) => s.workspaceCount);
  if (!open) return null;

  return (
    <div className="overview" onClick={() => useUi.getState().setOverview(false)}>
      <div
        className="row"
        role="tablist"
        aria-label={t('shell.workspaces')}
        onClick={(e) => e.stopPropagation()}
      >
        {Array.from({ length: count }).map((_, i) => {
          const n = windows.filter((w) => w.workspace === i).length;
          return (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === activeWorkspace}
              className={`chip ${i === activeWorkspace ? 'is-active' : ''}`}
              onClick={() => useWindows.getState().switchWorkspace(i)}
            >
              {t('shell.workspaces')} {i + 1}
              {n ? <span className="mono">· {n}</span> : null}
            </button>
          );
        })}
        <span className="spacer" />
        <Button
          size="sm"
          variant="ghost"
          icon="close"
          onClick={() => {
            windows.forEach((w) => useWindows.getState().close(w.id));
            useUi.getState().setOverview(false);
          }}
        >
          Close all
        </Button>
      </div>

      <div className="overview__grid" onClick={(e) => e.stopPropagation()}>
        {windows.length === 0 ? (
          <p className="muted">{t('shell.noNotifications')}</p>
        ) : (
          windows.map((w) => (
            <button
              key={w.id}
              type="button"
              className="overview__win"
              onClick={() => {
                useWindows.getState().switchWorkspace(w.workspace);
                useWindows.getState().focus(w.id);
                useUi.getState().setOverview(false);
              }}
              onContextMenu={(e) =>
                menu.open(e, [
                  {
                    label: 'Bring to front',
                    icon: 'arrow-right',
                    run: () => {
                      useWindows.getState().switchWorkspace(w.workspace);
                      useWindows.getState().focus(w.id);
                      useUi.getState().setOverview(false);
                    },
                  },
                  { label: 'Minimise', icon: 'minimize', run: () => useWindows.getState().minimize(w.id) },
                  ...Array.from({ length: count }, (_, i) => ({
                    label: `${i === w.workspace ? '✓ ' : ''}Workspace ${i + 1}`,
                    icon: 'layers',
                    disabled: i === w.workspace,
                    run: () => useWindows.getState().moveToWorkspace(w.id, i),
                  })),
                  { label: '', separator: true },
                  { label: 'Close window', icon: 'close', danger: true, run: () => useWindows.getState().close(w.id) },
                ])
              }
            >
              <span className="row">
                <Icon name={getApp(w.appId)?.icon ?? 'file'} size={14} />
                <span className="truncate grow">{w.title}</span>
                <span className="mono muted">{w.workspace + 1}</span>
              </span>
              <span className="mono muted text-xs">
                {Math.round(w.w)}×{Math.round(w.h)}
              </span>
            </button>
          ))
        )}
        {menu.element}
      </div>
    </div>
  );
}

/* ------------------------------- alt + tab -------------------------------- */

export function Switcher() {
  const open = useUi((s) => s.switcher);
  const activeId = useWindows((s) => s.activeId);
  if (!open) return null;
  const list = switcherList();
  return (
    <div className="switcher" role="dialog" aria-label="Switch window">
      <div className="switcher__rail">
        {list.map((w) => (
          <button
            key={w.id}
            type="button"
            className={`switcher__item ${w.id === activeId ? 'is-active' : ''}`}
            onClick={() => {
              useWindows.getState().focus(w.id);
              useUi.getState().setSwitcher(false);
            }}
          >
            {w.iconUrl ? <SiteFav url={w.iconUrl} label={w.title} size={48} className="site-fav site-fav--lg" /> : <AppIcon id={iconIdFor(getApp(w.appId)) ?? 'emu'} size={48} />}
            <span className="truncate">{w.title}</span>
          </button>
        ))}
        {!list.length ? <span className="muted text-sm">No open windows</span> : null}
      </div>
    </div>
  );
}

/* ------------------------------ shortcuts help ---------------------------- */

export function ShortcutHelp() {
  const open = useUi((s) => s.shortcuts);
  return (
    <Modal
      open={open}
      onClose={() => useUi.getState().setShortcuts(false)}
      title="Keyboard shortcuts"
      width={520}
    >
      <ul style={{ listStyle: 'none', display: 'grid', gap: 'var(--space-2)' }}>
        {SHORTCUTS.map((s) => (
          <li key={s.keys} className="row-between">
            <span className="text-sm">{s.label}</span>
            <Kbd>{s.keys}</Kbd>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/* -------------------------------- lock ------------------------------------ */

export function LockScreen() {
  const t = useT();
  const locale = useI18n((s) => s.locale);
  const pinned = useMachine((s) => !!s.settings.lockPinHash);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(id);
  }, []);

  const unlock = async () => {
    if (!pinned) return useUi.getState().setLocked(false);
    if (await verifyPin(pin)) {
      useUi.getState().setLocked(false);
      setPin('');
      setError('');
    } else setError(t('lock.wrongPin'));
  };

  return (
    <div className="lock-screen">
      <AppIcon id="clock" size={44} label="emu lock screen" />
      <p className="lock-screen__time">{now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</p>
      <p className="muted">{now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <form
        className="lock-screen__form"
        onSubmit={(e) => {
          e.preventDefault();
          void unlock();
        }}
      >
        {pinned ? (
          <Input
            type="password"
            inputMode="numeric"
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder={t('lock.enterPin')}
            aria-label={t('lock.enterPin')}
            aria-invalid={!!error}
            style={{ width: 180 }}
          />
        ) : null}
        <Button type="submit" variant="primary" icon="lock">
          {t('lock.unlock')}
        </Button>
      </form>
      {error ? (
        <p style={{ color: 'var(--color-error)' }} role="alert">
          <Icon name="error" size={13} /> {error}
        </p>
      ) : null}
      <div className="row" style={{ marginTop: 'var(--space-6)' }}>
        <Button size="sm" variant="ghost" icon="restart" onClick={() => void restartMachine()}>
          {t('shell.restart')}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------ powered off ------------------------------- */

export function ShutdownScreen() {
  const on = useUi((s) => s.shutdown);
  if (!on) return null;
  return (
    <div className="boot-screen">
      <p className="boot-meta">Session saved on this device.</p>
      <button
        type="button"
        className="icon-btn"
        aria-label="Power on"
        title="Power on"
        style={{ width: 64, height: 64, borderRadius: '50%', border: '1px solid var(--glass-border)' }}
        onClick={powerOn}
      >
        <Icon name="power" size={26} />
      </button>
    </div>
  );
}

/* --------------------------- screen brightness ---------------------------- */

export function BrightnessDim() {
  const brightness = useUi((s) => s.brightness);
  const opacity = Math.max(0, (100 - brightness) / 260);
  if (opacity <= 0.001) return null;
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'var(--color-bg-primary)',
        opacity,
        pointerEvents: 'none',
      }}
    />
  );
}
