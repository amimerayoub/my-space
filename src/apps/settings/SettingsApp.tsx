import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AppProps, LayoutStyle, Mode } from '@/types';
import { useMachine } from '@/services/machine';
import { themePacks, getPack } from '@/themes';
import { useUi } from '@/services/ui';
import { useI18n, locales, useT } from '@/services/i18n';
import { exportBackup, importBackup, buildBackup, downloadBlob } from '@/services/backup';
import { storageEstimate, formatBytes, requestPersistence } from '@/lib/idb';
import { vfs } from '@/services/vfs';
import { resetMachine } from '@/services/persistence';
import { setPin, clearPin } from '@/services/pin';
import { SHORTCUTS } from '@/services/shortcuts';
import { restartMachine } from '@/services/power';
import { Button, Card, ConfirmDialog, Field, Input, Kbd, Segmented, Select, Slider, Toggle } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { AppIcon } from '@/components/AppIcon';
import { ThemePreview } from '@/components/ThemePreview';

/* ---------------------------------------------------------------------------
   Settings. Every control writes to machine settings (IndexedDB) and the theme
   service applies it live; nothing here reloads except the explicit power
   actions.
   ------------------------------------------------------------------------- */

const SECTIONS = [
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'desktop', label: 'Desktop & dock', icon: 'monitor' },
  { id: 'language', label: 'Language & region', icon: 'globe' },
  { id: 'storage', label: 'Storage & backup', icon: 'archive' },
  { id: 'privacy', label: 'Privacy & lock', icon: 'shield' },
  { id: 'keyboard', label: 'Keyboard', icon: 'key' },
  { id: 'about', label: 'About', icon: 'info' },
];

export default function SettingsApp({ props, setTitle }: AppProps) {
  const t = useT();
  const settings = useMachine((s) => s.settings);
  const notes = useMachine((s) => s.notes);
  const patch = useMachine((s) => s.patchSettings);
  const resetSettings = useMachine((s) => s.resetSettings);
  const notify = useMachine((s) => s.notify);
  const locale = useI18n((s) => s.locale);
  const [section, setSection] = useState<string>((props.section as string) ?? 'appearance');
  const [quota, setQuota] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const filesVersion = useSyncExternalStore(
    (cb) => vfs.subscribe(cb),
    () => vfs.getVersion(),
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [pin, setPinValue] = useState('');
  const [showPin, setShowPin] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof props.section === 'string') setSection(props.section);
  }, [props.section]);

  useEffect(() => {
    if (lastSection.current === section) return;
    lastSection.current = section;
    setTitle(`${t('settings.title')} - ${SECTIONS.find((x) => x.id === section)?.label}`);
  }, [section, setTitle, t]);

  useEffect(() => {
    void storageEstimate().then(setQuota);
  }, [section]);

  // Only re-title when the section actually changes: setTitle writes to the
  // window store, and writing during a subscription notification loops.
  const lastSection = useRef('');

  const counts = useMemo(() => (void filesVersion, vfs.counts()), [filesVersion]);

  const pack = getPack(settings.themePack);

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title">{t('settings.title')}</span>
      </div>
      <div className="app__body">
        <aside className="app__pane app__scroll" aria-label="Settings sections">
          <div className="list">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`list-row ${section === s.id ? 'is-selected' : ''}`}
                onClick={() => setSection(s.id)}
              >
                <span className="list-row__icon">
                  <Icon name={s.icon} size={16} />
                </span>
                <span className="list-row__title">{s.label}</span>
              </button>
            ))}
          </div>
        </aside>

        <div className="app__main app__scroll">
          <div className="col pad-4" style={{ gap: 'var(--space-6)', maxWidth: 760 }}>
            {section === 'appearance' ? (
              <>
                <Field label={t('settings.mode')}>
                  <Segmented
                    label={t('settings.mode')}
                    value={settings.mode as Mode}
                    onChange={(mode) => patch({ mode })}
                    options={[
                      { value: 'auto', label: t('settings.auto'), icon: 'palette' },
                      { value: 'light', label: t('settings.light'), icon: 'sun' },
                      { value: 'dark', label: t('settings.dark'), icon: 'moon' },
                    ]}
                  />
                </Field>

                <div>
                  <p className="section-label" style={{ paddingInlineStart: 0 }}>
                    {t('settings.theme')}
                  </p>
                  <div className="row wrap gap-3" style={{ alignItems: 'stretch' }}>
                    {themePacks.map((p) => (
                      <Card
                        key={p.id}
                        className={p.id === settings.themePack ? 'is-selected' : ''}
                        style={{ width: 190, cursor: 'pointer', borderColor: p.id === settings.themePack ? 'var(--color-accent-line)' : undefined }}
                        onClick={async () => {
                          patch({ themePack: p.id, wallpaper: null });
                          notify({ title: `${p.name} applied`, body: p.description ?? '', kind: 'success' });
                        }}
                      >
                        <div className="col gap-2">
                          <ThemePreview pack={p} mode={settings.mode} />
                          <strong className="text-sm">{p.name}</strong>
                          <span className="text-xs muted">{p.description}</span>
                          <span className="mono text-xs muted">
                            {p.author} · v{p.version}
                          </span>
                        </div>
                      </Card>
                    ))}
                  </div>
                  <p className="hint">
                    A theme pack is one JSON file in <code>src/themes/packs/</code> plus a line in{' '}
                    <code>src/themes/index.ts</code>. Import a pack file here when you build one.
                  </p>
                </div>

                <Field label={t('settings.accent')} hint="Contrast is corrected automatically so text stays readable.">
                  <div className="row">
                    <input
                      type="color"
                      value={settings.accent ?? (pack.tokens.dark?.['--color-accent'] || '#00e5ff')}
                      onChange={(e) => patch({ accent: e.target.value })}
                      aria-label={t('settings.accent')}
                      style={{ width: 44, height: 30, background: 'none', border: 'none' }}
                    />
                    <Button size="sm" variant="ghost" onClick={() => patch({ accent: null })}>
                      Reset to pack
                    </Button>
                  </div>
                </Field>

                <Field label={t('settings.wallpaper')}>
                  <div className="row wrap">
                    <Button
                      icon="upload"
                      onClick={async () => {
                        const input = document.createElement('input');
                        input.type = 'file';
                        input.accept = 'image/*';
                        input.onchange = async () => {
                          const file = input.files?.[0];
                          if (!file) return;
                          if (file.size > 2_000_000) {
                            notify({ title: 'Wallpaper is heavy', body: 'Under 2 MB keeps boot fast.', kind: 'warning' });
                          }
                          const dataUrl = await new Promise<string>((resolve) => {
                            const fr = new FileReader();
                            fr.onload = () => resolve(String(fr.result));
                            fr.readAsDataURL(file);
                          });
                          patch({ wallpaper: dataUrl });
                        };
                        input.click();
                      }}
                    >
                      Upload image
                    </Button>
                    <Button variant="ghost" icon="refresh" onClick={() => patch({ wallpaper: null })}>
                      Pack default
                    </Button>
                    <Slider
                      label="Wallpaper dim"
                      value={settings.wallpaperDim}
                      onChange={(v) => patch({ wallpaperDim: v })}
                      format={(v) => `${v}%`}
                    />
                  </div>
                </Field>

                <div className="form-grid">
                  <Slider
                    label={t('settings.transparency')}
                    value={settings.transparency}
                    onChange={(v) => patch({ transparency: v })}
                    format={(v) => `${v}%`}
                  />
                  <Slider
                    label={t('settings.blur')}
                    value={settings.blur}
                    onChange={(v) => patch({ blur: v })}
                    format={(v) => `${v}px`}
                  />
                  <Slider
                    label={t('settings.fontScale')}
                    value={Math.round(settings.fontScale * 100)}
                    min={85}
                    max={130}
                    onChange={(v) => patch({ fontScale: v / 100 })}
                    format={(v) => `${v}%`}
                  />
                  <Toggle
                    label={t('settings.contrast')}
                    description="Solid accent, stronger borders"
                    checked={settings.highContrast}
                    onChange={(v) => patch({ highContrast: v })}
                  />
                  <Toggle
                    label={t('settings.motion')}
                    description="Instant state changes instead of animation"
                    checked={settings.reducedMotion}
                    onChange={(v) => patch({ reducedMotion: v })}
                  />
                  <Field label={t('settings.performance')} hint={t('settings.performance.hint')}>
                    <Segmented
                      label={t('settings.performance')}
                      value={settings.performance}
                      onChange={(performance) => patch({ performance })}
                      options={[
                        { value: 'auto', label: t('settings.performance.auto'), icon: 'smartphone' },
                        { value: 'full', label: t('settings.performance.full'), icon: 'zap' },
                        { value: 'lite', label: t('settings.performance.lite'), icon: 'feather' },
                      ]}
                    />
                  </Field>
                </div>

                {/* Menu layout: the collection overrides live in the same machine slice. */}
                <div className="row gap-3">
                  <Button
                    icon="layers"
                    onClick={() => {
                      useMachine.getState().resetMenuLayout();
                      useMachine.getState().notify({ title: t('settings.menuLayoutReset'), kind: 'success' });
                    }}
                  >
                    {t('settings.resetMenuLayout')}
                  </Button>
                </div>
              </>
            ) : null}

            {section === 'desktop' ? (
              <>
                <Field label={t('settings.layout')} hint="Same windows and data, different shell.">
                  <Segmented
                    label={t('settings.layout')}
                    value={settings.layout}
                    onChange={(layout: LayoutStyle) => patch({ layout })}
                    options={[
                      { value: 'gnome', label: t('settings.gnome'), icon: 'grid' },
                      { value: 'macos', label: t('settings.macos'), icon: 'layers' },
                    ]}
                  />
                </Field>
                <div className="form-grid">
                  <Field label={t('settings.dockPosition')}>
                    <Select value={settings.dockPosition} onChange={(e) => patch({ dockPosition: e.target.value as never })}>
                      <option value="bottom">Bottom</option>
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </Select>
                  </Field>
                  <Slider
                    label={t('settings.dockSize')}
                    value={settings.dockSize}
                    min={40}
                    max={80}
                    onChange={(v) => patch({ dockSize: v })}
                    format={(v) => `${v}px`}
                  />
                  <Slider
                    label={t('settings.iconSize')}
                    value={settings.iconSize}
                    min={40}
                    max={96}
                    onChange={(v) => patch({ iconSize: v })}
                    format={(v) => `${v}px`}
                  />
                  <Field label={t('settings.iconSet')} hint={t('settings.iconSetHint')}>
                    <Segmented
                      label={t('settings.iconSet')}
                      value={settings.iconSet ?? 'auto'}
                      onChange={(v: 'auto' | 'light' | 'dark') => patch({ iconSet: v })}
                      options={[
                        { value: 'auto', label: t('settings.followTheme') },
                        { value: 'light', label: 'Light glass' },
                        { value: 'dark', label: 'Dark glass' },
                      ]}
                    />
                  </Field>
                  <Toggle
                    label={t('settings.iconShadows')}
                    description={t('settings.iconShadowsHint')}
                    checked={settings.iconShadows === true}
                    onChange={(v) => patch({ iconShadows: v })}
                  />
                  <Toggle
                    label={t('settings.iconOutline')}
                    description={t('settings.iconOutlineHint')}
                    checked={settings.iconOutline === true}
                    onChange={(v) => patch({ iconOutline: v })}
                  />
                  <div className="row gap-3">
                    <Button
                      icon="refresh"
                      onClick={() => {
                        patch({ iconSet: 'auto', iconShadows: false, iconOutline: false, iconSize: 64, dockSize: 56 });
                        useMachine.getState().notify({ title: t('settings.iconsReset'), kind: 'success' });
                      }}
                    >
                      {t('settings.resetIcons')}
                    </Button>
                  </div>
                  <Toggle
                    label="Auto-hide the dock"
                    checked={settings.dockAutoHide}
                    onChange={(v) => patch({ dockAutoHide: v })}
                  />
                  <Toggle
                    label="Desktop icons"
                    description="App and website shortcuts on the desktop"
                    checked={settings.showDesktopIcons}
                    onChange={(v) => patch({ showDesktopIcons: v })}
                  />
                  <Toggle
                    label="Seconds in the clock"
                    checked={settings.showSeconds}
                    onChange={(v) => patch({ showSeconds: v })}
                  />
                </div>
                <Button
                  icon="grid"
                  onClick={() => {
                    patch({ showDesktopIcons: true });
                    useMachine.setState({ desktopPositions: {} });
                    notify({ title: 'Icons rearranged', kind: 'success' });
                  }}
                >
                  Clean up desktop icons
                </Button>
              </>
            ) : null}

            {section === 'language' ? (
              <>
                <Field label={t('settings.language')} hint="Arabic switches the whole shell to right-to-left.">
                  <Select
                    value={settings.locale}
                    onChange={(e) => patch({ locale: e.target.value as never })}
                  >
                    {locales.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.native} - {l.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Toggle
                  label="24-hour clock"
                  checked={settings.clock24h}
                  onChange={(v) => patch({ clock24h: v })}
                />
                <Card style={{ marginTop: 'var(--space-4)' }}>
                  <p className="text-sm">
                    {new Date().toLocaleString(locale, { dateStyle: 'full', timeStyle: 'short' })}
                  </p>
                  <p className="text-xs muted">Dates and numbers follow this locale everywhere in the machine.</p>
                </Card>
              </>
            ) : null}

            {section === 'storage' ? (
              <>
                <div className="row wrap gap-4">
                  <Card style={{ minWidth: 150 }}>
                    <div className="stat">
                      <span className="stat__label">Used</span>
                      <span className="stat__value">{quota ? formatBytes(quota.usage) : '-'}</span>
                    </div>
                  </Card>
                  <Card style={{ minWidth: 150 }}>
                    <div className="stat">
                      <span className="stat__label">Browser allowance</span>
                      <span className="stat__value">{quota?.quota ? formatBytes(quota.quota) : '-'}</span>
                    </div>
                  </Card>
                  <Card style={{ minWidth: 150 }}>
                    <div className="stat">
                      <span className="stat__label">Files</span>
                      <span className="stat__value">
                        {counts.files} · {counts.folders} folders
                      </span>
                    </div>
                  </Card>
                  <Card style={{ minWidth: 150 }}>
                    <div className="stat">
                      <span className="stat__label">Notes</span>
                      <span className="stat__value">{notes.length}</span>
                    </div>
                  </Card>
                </div>

                {!quota?.persisted ? (
                  <Button
                    icon="shield"
                    onClick={async () => {
                      const ok = await requestPersistence();
                      notify({
                        title: ok ? 'Storage marked persistent' : 'Browser decided',
                        body: ok ? 'It will not evict your machine under pressure.' : 'The browser may still clear it.',
                        kind: ok ? 'success' : 'info',
                      });
                      setQuota(await storageEstimate());
                    }}
                  >
                    Ask the browser to keep this data
                  </Button>
                ) : (
                  <p className="pill pill--accent">Persistent storage granted</p>
                )}

                <div className="row wrap">
                  <Button
                    variant="primary"
                    icon="download"
                    onClick={async () => {
                      const blob = await exportBackup();
                      const name = `emu-backup-${new Date().toISOString().slice(0, 10)}.json`;
                      downloadBlob(blob, name);
                      patch({ lastBackupAt: Date.now() });
                      notify({ title: 'Backup downloaded', body: name, kind: 'success' });
                    }}
                  >
                    Export machine (.json)
                  </Button>
                  <Button
                    icon="upload"
                    onClick={() => fileRef.current?.click()}
                  >
                    Import backup
                  </Button>
                  <Button
                    variant="ghost"
                    icon="file-text"
                    onClick={async () => {
                      const backup = await buildBackup();
                      const size = new Blob([JSON.stringify(backup)]).size;
                      notify({ title: 'Backup size', body: formatBytes(size), kind: 'info' });
                    }}
                  >
                    Estimate backup size
                  </Button>
                </div>

                {settings.lastBackupAt ? (
                  <p className="text-xs muted">
                    Last backup: {new Date(settings.lastBackupAt).toLocaleString(locale)}
                  </p>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--color-warning)' }}>
                    <Icon name="warning" size={12} /> No backup yet. Clearing site data erases everything.
                  </p>
                )}

                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.zip"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      await importBackup(file);
                      notify({ title: 'Backup restored', body: 'Reloading…', kind: 'success' });
                      window.setTimeout(() => window.location.reload(), 700);
                    } catch (err) {
                      notify({
                        title: 'Import failed',
                        body: err instanceof Error ? err.message : 'Unreadable backup file.',
                        kind: 'error',
                      });
                    }
                  }}
                />

                <ConfirmDialog
                  open={confirmReset}
                  title={t('settings.reset')}
                  body={t('settings.resetWarning')}
                  confirmLabel={t('settings.reset')}
                  onConfirm={() => void resetMachine()}
                  onClose={() => setConfirmReset(false)}
                />
                <div className="row">
                  <Button variant="ghost" onClick={resetSettings}>
                    Reset settings only
                  </Button>
                  <Button variant="danger" icon="trash" onClick={() => setConfirmReset(true)}>
                    {t('settings.reset')}
                  </Button>
                </div>
              </>
            ) : null}

            {section === 'privacy' ? (
              <>
                <Card>
                  <p className="text-sm">{t('settings.privacyNote')}</p>
                  <p className="text-xs muted" style={{ marginTop: 'var(--space-2)' }}>
                    No analytics, no tracking scripts, no server calls except the websites you open yourself.
                  </p>
                </Card>

                <Field label="Lock screen PIN" hint="Stored as a salted SHA-256 hash. This is a privacy screen, not encryption: anyone with your browser can read the data.">
                  <div className="row wrap">
                    {settings.lockPinHash ? (
                      <>
                        <span className="pill pill--accent">
                          <Icon name="lock" size={12} /> PIN set
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            void clearPin();
                            notify({ title: 'PIN removed', kind: 'info' });
                          }}
                        >
                          Remove PIN
                        </Button>
                      </>
                    ) : (
                      <>
                        <Input
                          type="password"
                          value={pin}
                          onChange={(e) => setPinValue(e.target.value)}
                          placeholder="4+ digits"
                          aria-label="New PIN"
                          style={{ width: 140 }}
                        />
                        <Button
                          variant="primary"
                          icon="lock"
                          onClick={async () => {
                            if (pin.length < 4) return notify({ title: 'Pick 4 digits or more', kind: 'warning' });
                            await setPin(pin);
                            setPinValue('');
                            setShowPin(true);
                            notify({ title: 'PIN set', body: 'Lock the machine from the top bar.', kind: 'success' });
                          }}
                        >
                          Set PIN
                        </Button>
                      </>
                    )}
                  </div>
                </Field>

                <div className="row">
                  <Button icon="lock" onClick={() => useUi.getState().setLocked(true)}>
                    Lock now
                  </Button>
                  <Button icon="restart" onClick={() => void restartMachine()}>
                    {t('shell.restart')}
                  </Button>
                </div>

                <Toggle
                  label={t('settings.persist')}
                  description="Restore windows, positions and notes on the next visit"
                  checked
                  onChange={() =>
                    notify({ title: 'Always on', body: 'Session restore is not optional in this machine.', kind: 'info' })
                  }
                />
                {showPin ? <p className="hint">You can change or remove the PIN at any time.</p> : null}
              </>
            ) : null}

            {section === 'keyboard' ? (
              <>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Keys</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SHORTCUTS.map((s) => (
                      <tr key={s.keys}>
                        <td>{s.label}</td>
                        <td>
                          <Kbd>{s.keys}</Kbd>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="hint">
                  Dragging a window to a screen edge snaps it; double-clicking the title bar maximises it. Everything
                  the shell can do has a keyboard path.
                </p>
              </>
            ) : null}

            {section === 'about' ? (
              <>
                <div className="row gap-3">
                  <AppIcon id="emu" size={64} label="emu" />
                  <div className="col gap-1">
                    <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--text-3xl)' }}>emu</h2>
                    <p className="text-sm muted">
                      A desktop operating system in your browser. Version {import.meta.env.VITE_EMU_VERSION ?? '1.0.0'} ·
                      Electric Glass design system v2.0
                    </p>
                  </div>
                </div>
                <table className="table">
                  <tbody>
                    {[
                      ['Machine', navigator.userAgent.slice(0, 60) + '…'],
                      ['Screen', `${window.screen.width}×${window.screen.height} @ ${window.devicePixelRatio}x`],
                      ['Language', navigator.language],
                      ['Connection', navigator.onLine ? 'online' : 'offline'],
                      ['Data location', 'this browser only'],
                      ['Storage', quota ? `${formatBytes(quota.usage)} used` : '-'],
                    ].map(([k, v]) => (
                      <tr key={k}>
                        <td className="muted">{k}</td>
                        <td className="mono">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="row wrap">
                  <Button icon="briefcase" onClick={() => window.dispatchEvent(new CustomEvent('emu:get-started'))}>
                    Replay Get Started
                  </Button>
                  <Button variant="ghost" icon="key" onClick={() => useUi.getState().setShortcuts(true)}>
                    {t('settings.shortcuts')}
                  </Button>
                  <a className="btn btn--ghost" href="https://amimer.art" target="_blank" rel="noreferrer">
                    <Icon name="external" size={15} /> amimer.art
                  </a>
                </div>
                <p className="hint">
                  Fonts: Inter, Cormorant Garamond and JetBrains Mono (SIL Open Font License), bundled locally so the
                  machine works offline.
                </p>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <div className="app__foot row text-xs muted">
        <Icon name="info" size={12} /> Changes apply instantly and are saved on this device.
      </div>
    </div>
  );
}
