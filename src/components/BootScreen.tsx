import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi } from '@/services/ui';
import { useI18n } from '@/services/i18n';
import { translate } from '@/services/i18n';
import { Icon } from './Icon';
import { AppIcon } from './AppIcon';

const LINES = [
  'mount /dev/indexdb — ok',
  'load theme pack — ok',
  'restore session — ok',
  'start window manager — ok',
  'register apps — ok',
];

export function BootScreen() {
  const setBooting = useUi((s) => s.setBooting);
  const locale = useI18n((s) => s.locale);
  const reduced = document.documentElement.dataset.motion === 'reduced';
  const [step, setStep] = useState(reduced ? LINES.length : 0);
  const [gone, setGone] = useState(false);
  const done = useRef(false);

  const finish = useCallback(() => {
    setGone(true);
    window.setTimeout(() => setBooting(false), reduced ? 0 : 320);
  }, [reduced, setBooting]);

  useEffect(() => {
    if (reduced) {
      const t = window.setTimeout(finish, 220);
      return () => window.clearTimeout(t);
    }
    const id = window.setInterval(() => setStep((s) => Math.min(LINES.length, s + 1)), 260);
    return () => window.clearInterval(id);
  }, [reduced, finish]);

  useEffect(() => {
    if (step >= LINES.length && !done.current) {
      done.current = true;
      window.setTimeout(finish, reduced ? 0 : 420);
    }
  }, [step, reduced, finish]);

  const pct = Math.round((step / LINES.length) * 100);

  return (
    <div className={`boot-screen ${gone ? 'is-done' : ''}`} role="status" aria-live="polite">
      <div className="boot-mark">
        <AppIcon id="emu" size={112} eager label="emu" />
        <span className="boot-logo">emu</span>
      </div>
      <div className="boot-bar" aria-hidden="true">
        <div
          className="boot-bar__fill"
          style={reduced ? { width: `${pct}%`, transform: 'none' } : undefined}
        />
      </div>
      <p className="boot-meta">{step < LINES.length ? translate(locale, 'boot.starting') : translate(locale, 'boot.ready')}</p>
      <ul
        aria-hidden="true"
        style={{
          listStyle: 'none',
          fontFamily: 'var(--font-mono)',
          fontSize: 10,
          letterSpacing: '0.06em',
          color: 'var(--color-text-tertiary)',
          textAlign: 'center',
          lineHeight: 1.9,
        }}
      >
        {LINES.slice(0, step).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {!gone && !reduced ? (
        <button type="button" className="boot-skip" onClick={finish}>
          <span className="row">
            <Icon name="zap" size={13} /> {translate(locale, 'common.skip')}
          </span>
        </button>
      ) : null}
    </div>
  );
}
