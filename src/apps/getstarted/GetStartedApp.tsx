import { useEffect, useState } from 'react';
import type { AppProps, LayoutStyle, Locale, Mode } from '@/types';
import { useMachine } from '@/services/machine';
import { themePacks } from '@/themes';
import { locales } from '@/services/i18n';
import { launchApp } from '@/services/launch';
import { Button, Card, Kbd, Segmented, Toggle } from '@/components/ui';
import { AppTile, Icon } from '@/components/Icon';

/* ---------------------------------------------------------------------------
   Get Started: five short steps, opened on the first boot and reachable from
   the launcher afterwards. "Don't show again" writes settings.firstRunDone.
   ------------------------------------------------------------------------- */

const STEPS = ['Welcome', 'Look', 'Shell', 'Language', 'Creator'];

const titles: Record<string, string> = {
  Welcome: 'Welcome to emu',
  Look: 'Pick a look',
  Shell: 'Pick a shell',
  Language: 'Language & time',
  Creator: 'Who built this',
};

export default function GetStartedApp({ setTitle, close }: AppProps) {
  const settings = useMachine((s) => s.settings);
  const patch = useMachine((s) => s.patchSettings);
  const [step, setStep] = useState(0);
  const [dontShow, setDontShow] = useState(true);

  // Leaving "show this at startup" ticked means the tour is finished for good;
  // either way the window closes, because the user said they were done.
  const finish = () => {
    patch({ firstRunDone: dontShow });
    close();
  };

  useEffect(() => setTitle(`Get Started — ${titles[STEPS[step]]}`), [step, setTitle]);

  return (
    <div className="app">
      <div className="app__bar">
        <span className="app__bar-title">Get Started</span>
        <span className="spacer" />
        <span className="mono muted text-xs">
          {step + 1} / {STEPS.length}
        </span>
      </div>

      <div className="app__body">
        <div className="app__main app__scroll">
          <div className="col" style={{ padding: 'var(--space-6)', gap: 'var(--space-6)', maxWidth: 680 }}>
            {step === 0 ? (
              <>
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(30px, 5vw, 52px)', lineHeight: 1.05 }}>
                  A desktop that lives in your browser.
                </h2>
                <p className="muted">
                  Windows, files, notes, games and small tools. Nothing is uploaded: IndexedDB keeps everything on this
                  device, and Settings → Storage is how you take it with you.
                </p>
                <div className="col gap-2">
                  {[
                    ['search', 'Ctrl / ⌘ + K finds apps, notes, files and math.'],
                    ['grid', 'The dock holds pinned apps; right-click anything for its menu.'],
                    ['layers', 'Drag a window to a screen edge to snap it. Alt + Tab cycles.'],
                    ['palette', 'Settings → Appearance changes theme, wallpaper and shell.'],
                  ].map(([icon, text]) => (
                    <p key={text} className="row text-sm">
                      <span className="search-item__icon">
                        <Icon name={icon} size={15} />
                      </span>
                      {text}
                    </p>
                  ))}
                </div>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <h3>Theme</h3>
                <div className="row wrap gap-3">
                  {themePacks.map((p) => (
                    <Card
                      key={p.id}
                      style={{
                        width: 180,
                        cursor: 'pointer',
                        borderColor: settings.themePack === p.id ? 'var(--color-accent-line)' : undefined,
                      }}
                      onClick={() => patch({ themePack: p.id, wallpaper: null, layout: p.id === 'graphite' ? 'macos' : 'gnome' })}
                    >
                      <div className="col gap-2">
                        <div
                          aria-hidden="true"
                          style={{
                            height: 62,
                            borderRadius: 'var(--radius-sm)',
                            background: p.tokens.dark?.['--color-bg-primary'] ?? 'var(--color-bg-primary)',
                            border: '1px solid var(--glass-border)',
                            position: 'relative',
                          }}
                        >
                          <span
                            style={{
                              position: 'absolute',
                              left: 10,
                              bottom: 10,
                              width: 40,
                              height: 6,
                              borderRadius: 999,
                              background: p.tokens.dark?.['--color-accent'] ?? 'var(--color-accent)',
                            }}
                          />
                        </div>
                        <strong className="text-sm">{p.name}</strong>
                        <span className="text-xs muted">{p.description}</span>
                      </div>
                    </Card>
                  ))}
                </div>
                <Segmented
                  label="Mode"
                  value={settings.mode as Mode}
                  onChange={(mode) => patch({ mode })}
                  options={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                />
              </>
            ) : null}

            {step === 2 ? (
              <>
                <h3>Shell</h3>
                <Segmented
                  label="Layout"
                  value={settings.layout}
                  onChange={(layout: LayoutStyle) => patch({ layout })}
                  options={[
                    { value: 'gnome', label: 'Fedora / GNOME-like', icon: 'grid' },
                    { value: 'macos', label: 'macOS-like', icon: 'layers' },
                  ]}
                />
                <p className="muted text-sm">
                  Both layouts read the same windows, files and notes underneath — it is a skin, not a different
                  machine. Neither uses any third-party artwork.
                </p>
                <div className="row wrap gap-3 text-sm">
                  <span className="pill">Top bar clock</span>
                  <span className="pill">Dock with running dots</span>
                  <span className="pill">Workspaces</span>
                  <span className="pill">Snap to edges</span>
                </div>
              </>
            ) : null}

            {step === 3 ? (
              <>
                <h3>Language &amp; time</h3>
                <div className="row wrap">
                  {locales.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className={`chip ${settings.locale === l.id ? 'is-active' : ''}`}
                      onClick={() => patch({ locale: l.id as Locale })}
                    >
                      {l.native}
                    </button>
                  ))}
                </div>
                <Toggle label="24-hour clock" checked={settings.clock24h} onChange={(v) => patch({ clock24h: v })} />
                <Toggle label="Show seconds" checked={settings.showSeconds} onChange={(v) => patch({ showSeconds: v })} />
                <p className="text-xs muted">Arabic flips the whole shell to right-to-left.</p>
              </>
            ) : null}

            {step === 4 ? (
              <>
                <h3>Who built this</h3>
                <p className="muted">
                  emu is the portfolio project of Amr — the machine itself is the demo. Open the portfolio inside this
                  desktop; if the site refuses to be embedded you get a card with a normal link instead.
                </p>
                <div className="row wrap">
                  <Button
                    variant="primary"
                    icon="briefcase"
                    onClick={() => {
                      launchApp('portfolio');
                      finish();
                    }}
                  >
                    Open amimer.art in a window
                  </Button>
                  <a className="btn btn--secondary" href="https://amimer.art" target="_blank" rel="noreferrer">
                    <Icon name="external" size={15} /> Open in a new tab
                  </a>
                </div>
              </>
            ) : null}
          </div>
        </div>

        <aside className="app__pane app__scroll" aria-label="Steps">
          <p className="section-label">Tour</p>
          <div className="list">
            {STEPS.map((s, i) => (
              <button
                key={s}
                type="button"
                className={`list-row ${i === step ? 'is-selected' : ''}`}
                onClick={() => setStep(i)}
              >
                <span className="list-row__icon">
                  <Icon name={i < step ? 'check' : 'panel'} size={14} />
                </span>
                <span className="list-row__title">{s}</span>
              </button>
            ))}
          </div>
          <div className="pad-3 col gap-2">
            <Toggle label="Don’t show again" checked={dontShow} onChange={setDontShow} />
            <p className="text-xs muted">
              Reachable later from the launcher (<AppTile name="grid" size={16} />) or the top bar Help menu.
            </p>
          </div>
        </aside>
      </div>

      <div className="app__foot row">
        <Button variant="ghost" icon="close" onClick={finish}>
          Skip tour
        </Button>
        <span className="spacer" />
        <span className="text-xs muted">
          <Kbd>Esc</Kbd> closes this window
        </span>
        {step > 0 ? (
          <Button icon="arrow-left" onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
        ) : null}
        {step < STEPS.length - 1 ? (
          <Button variant="primary" trailingIcon="arrow-right" onClick={() => setStep((s) => s + 1)}>
            Next
          </Button>
        ) : (
          <Button variant="primary" icon="check" onClick={finish}>
            Done
          </Button>
        )}
      </div>
    </div>
  );
}
