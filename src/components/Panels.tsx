import { useState } from 'react';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';
import { useUi } from '@/services/ui';
import { useMachine } from '@/services/machine';
import { useI18n, useT } from '@/services/i18n';
import { useWindows } from '@/services/windows';
import { launchApp } from '@/services/launch';
import { Slider, Button } from './ui';
import { PowerMenu } from './TopBar';
import { canPrompt, dismissInstall, promptInstall } from '@/services/install';
import { isIOS } from '@/services/device';

function kindIcon(kind: string) {
  return kind === 'success' ? 'check' : kind === 'warning' ? 'warning' : kind === 'error' ? 'error' : 'info';
}

function Notifications() {
  const t = useT();
  const logs = useUi((s) => s.logs);
  const locale = useI18n((s) => s.locale);
  return (
    <div className="panel" role="dialog" aria-label={t('shell.notifications')}>
      <div className="panel__head">
        <span className="panel__title">{t('shell.notifications')}</span>
        <button type="button" className="icon-btn" aria-label={t('shell.clearAll')} onClick={() => useUi.getState().clearLogs()}>
          <Icon name="trash" size={15} />
        </button>
      </div>
      <div className="panel__body">
        {!logs.length ? (
          <p className="muted text-sm">{t('shell.noNotifications')}</p>
        ) : (
          [...logs].reverse().map((n) => (
            <article className="notif" key={n.id}>
              <span className="notif__icon">
                <Icon name={kindIcon(n.kind)} size={15} />
              </span>
              <div className="grow">
                <p className="notif__title">{n.title}</p>
                {n.body ? <p className="notif__body">{n.body}</p> : null}
                <p className="notif__time">{new Date(n.createdAt ?? Date.now()).toLocaleTimeString(locale)}</p>
              </div>
              {n.action ? (
                <Button size="sm" variant="ghost" onClick={n.action.run}>
                  {n.action.label}
                </Button>
              ) : null}
            </article>
          ))
        )}
      </div>
      <div className="panel__foot row">
        <span className="spacer" />
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            useUi.getState().clearLogs();
            useWindows.getState().windows.forEach((w) => useWindows.getState().close(w.id));
          }}
        >
          Close all windows
        </Button>
      </div>
    </div>
  );
}

function QuickSettings() {
  const t = useT();
  const settings = useMachine((s) => s.settings);
  const patch = useMachine((s) => s.patchSettings);
  const ui = useUi();

  const tiles = [
    {
      label: 'Dark mode',
      icon: settings.mode === 'dark' ? 'moon' : 'sun',
      on: settings.mode === 'dark',
      run: () => patch({ mode: settings.mode === 'dark' ? 'light' : 'dark' }),
    },
    {
      label: 'Auto',
      icon: 'palette',
      on: settings.mode === 'auto',
      run: () => patch({ mode: 'auto' }),
    },
    {
      label: 'High contrast',
      icon: 'eye',
      on: settings.highContrast,
      run: () => patch({ highContrast: !settings.highContrast }),
    },
    {
      label: 'Reduced motion',
      icon: 'sliders',
      on: settings.reducedMotion,
      run: () => patch({ reducedMotion: !settings.reducedMotion }),
    },
    {
      label: settings.layout === 'macos' ? 'macOS layout' : 'GNOME layout',
      icon: 'monitor',
      on: true,
      run: () => patch({ layout: settings.layout === 'macos' ? 'gnome' : 'macos' }),
    },
    {
      label: settings.showDesktopIcons ? 'Desktop icons' : 'Icons hidden',
      icon: 'grid',
      on: settings.showDesktopIcons,
      run: () => patch({ showDesktopIcons: !settings.showDesktopIcons }),
    },
  ];

  return (
    <div className="panel" role="dialog" aria-label={t('shell.quickSettings')}>
      <div className="panel__head">
        <span className="panel__title">{t('shell.quickSettings')}</span>
        <button type="button" className="icon-btn" aria-label={t('settings.title')} onClick={() => launchApp('settings')}>
          <Icon name="settings" size={15} />
        </button>
      </div>
      <div className="panel__body">
        <div className="qs-grid">
          {tiles.map((tile) => (
            <button
              key={tile.label}
              type="button"
              className={`qs-tile ${tile.on ? 'is-on' : ''}`}
              aria-pressed={tile.on}
              onClick={tile.run}
            >
              <Icon name={tile.icon} size={15} />
              {tile.label}
            </button>
          ))}
        </div>
        <Slider label={t('shell.volume')} value={ui.volume} onChange={ui.setVolume} />
        <Slider label={t('shell.brightness')} value={ui.brightness} onChange={ui.setBrightness} />
      </div>
      <div className="panel__foot row">
        <span className="row muted text-xs">
          <Icon name="shield" size={13} /> Data stays on this device
        </span>
        <span className="spacer" />
        <PowerMenu />
      </div>
    </div>
  );
}

function CalendarPanel() {
  const t = useT();
  const locale = useI18n((s) => s.locale);
  const clock24h = useMachine((s) => s.settings.clock24h);
  const [month, setMonth] = useState(() => new Date());
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const today = new Date();
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const weekdayNames = Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' }),
  );

  return (
    <div className="panel" role="dialog" aria-label={t('menu.view')}>
      <div className="panel__head">
        <AppIcon id="calendar" size={16} className="app-icon--tiny" />
        <span className="panel__title">
          {month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
        </span>
        <span className="row">
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous month"
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          >
            <Icon name="arrow-left" size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Next month"
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          >
            <Icon name="arrow-right" size={15} />
          </button>
        </span>
      </div>
      <div className="panel__body">
        <p className="mono" style={{ fontSize: 'var(--text-2xl)' }}>
          {today.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: !clock24h })}
        </p>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            gap: 2,
            textAlign: 'center',
            fontSize: 'var(--text-xs)',
          }}
        >
          {weekdayNames.map((w) => (
            <span key={w} className="muted mono">
              {w}
            </span>
          ))}
          {cells.map((d, i) => {
            const isToday =
              d === today.getDate() &&
              month.getMonth() === today.getMonth() &&
              month.getFullYear() === today.getFullYear();
            return (
              <span
                key={i}
                className="mono"
                style={{
                  padding: '5px 0',
                  borderRadius: 'var(--radius-sm)',
                  background: isToday ? 'var(--color-accent-soft)' : 'transparent',
                  color: isToday ? 'var(--color-accent)' : d ? 'var(--color-text-primary)' : 'transparent',
                }}
              >
                {d ?? 0}
              </span>
            );
          })}
        </div>
      </div>
      <div className="panel__foot row">
        <Button size="sm" variant="ghost" onClick={() => setMonth(new Date())}>
          Today
        </Button>
        <span className="spacer" />
        <Button size="sm" variant="ghost" icon="calendar" onClick={() => launchApp('settings', { section: 'language' })}>
          Date &amp; time
        </Button>
      </div>
    </div>
  );
}

/* Install-as-app nudge: one tap where the browser allows a real prompt
   (Chromium), honest manual steps where it does not (iOS). */
function InstallPanel() {
  const t = useT();
  const [state, setState] = useState<'idle' | 'busy' | 'dismiss'>('idle');
  const promptable = canPrompt();
  const close = () => useUi.getState().setPanel(null);
  const install = async () => {
    setState('busy');
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      close();
      useMachine.getState().notify({ kind: 'success', title: t('install.done') });
    } else {
      setState('idle');
    }
  };
  const later = async () => {
    await dismissInstall();
    close();
  };
  const steps = isIOS()
    ? [t('install.step.ios1'), t('install.step.ios2')]
    : [t('install.step.and1'), t('install.step.and2')];
  return (
    <div className="panel" role="dialog" aria-label={t('install.title')}>
      <div className="panel__head">
        <span className="panel__title">{t('install.title')}</span>
        <button type="button" className="icon-btn" onClick={close} aria-label={t('common.close')}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="panel__body">
        <p className="install__pitch">{t('install.pitch')}</p>
        {promptable ? (
          <button type="button" className="btn btn--primary install__cta" onClick={() => void install()} disabled={state === 'busy'}>
            <Icon name="download" size={15} />
            {state === 'busy' ? t('install.busy') : t('install.cta')}
          </button>
        ) : (
          <ol className="install__steps">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
        {state === 'dismiss' && <p className="install__note">{t('install.manualnote')}</p>}
      </div>
      <div className="panel__foot row">
        <button type="button" className="btn btn--ghost" onClick={() => void later()}>
          {t('install.later')}
        </button>
      </div>
    </div>
  );
}

export function Panels() {
  const panel = useUi((s) => s.panel);
  if (!panel) return null;
  return (
    <>
      {panel === 'notifications' ? <Notifications /> : null}
      {panel === 'quick' ? <QuickSettings /> : null}
      {panel === 'calendar' ? <CalendarPanel /> : null}
      {panel === 'install' ? <InstallPanel /> : null}
    </>
  );
}
