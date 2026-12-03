import { useEffect, useMemo, useState } from 'react';
import type { AppProps } from '@/types';
import { Button, Icon } from '@/components/ui';
import { contrast, hexToRgb, rgbToHex } from '@/lib/color';
import { useMachine } from '@/services/machine';

/* ---------------------------------------------------------------------------
   Colour — pick a colour, read every format, check contrast, generate a ramp.
   "Use as accent" writes it straight into the theme (tokens stay the source of
   truth: the accent token is the one thing a user is allowed to set).
   ------------------------------------------------------------------------- */

type HSL = { h: number; s: number; l: number };

function hexToHsl(hex: string): HSL {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
  }
  return { h: Math.round((h * 60 + 360) % 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToHex({ h, s, l }: HSL): string {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex({ r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) });
}

const mix = (hex: string, target: string, amount: number): string => {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  return rgbToHex({
    r: Math.round(a.r + (b.r - a.r) * amount),
    g: Math.round(a.g + (b.g - a.g) * amount),
    b: Math.round(a.b + (b.b - a.b) * amount),
  });
};

const RAMP = [0.9, 0.7, 0.45, 0.2, 0, -0.2, -0.45, -0.7, -0.9];

export default function ColorApp({ setTitle }: AppProps) {
  const [hex, setHex] = useState('#00e5ff');
  const accent = useMachine((s) => s.settings.accent);
  useEffect(() => setTitle('Colour'), [setTitle]);

  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
  const rgb = value ? hexToRgb(value) : null;
  const hsl = value ? hexToHsl(value) : null;

  const formats = useMemo(() => {
    if (!value || !rgb || !hsl) return [];
    return [
      { name: 'HEX', value },
      { name: 'RGB', value: `rgb(${rgb.r} ${rgb.g} ${rgb.b})` },
      { name: 'HSL', value: `hsl(${hsl.h} ${hsl.s}% ${hsl.l}%)` },
      { name: 'CSS var', value: `var(--color-accent)` },
    ];
  }, [value, rgb, hsl]);

  const readings = useMemo(() => {
    if (!value) return [];
    return [
      { label: 'on black', fg: value, bg: '#000000' },
      { label: 'on white', fg: value, bg: '#ffffff' },
      { label: 'black text', fg: '#000000', bg: value },
      { label: 'white text', fg: '#ffffff', bg: value },
    ].map((r) => {
      const ratio = contrast(r.fg, r.bg);
      return {
        ...r,
        ratio,
        aa: ratio >= 4.5,
        aaa: ratio >= 7,
        large: ratio >= 3,
      };
    });
  }, [value]);

  const harmonies = useMemo(() => {
    if (!value || !hsl) return [];
    const at = (shift: number, dl = 0) => hslToHex({ ...hsl, h: (hsl.h + shift + 360) % 360, l: Math.min(96, Math.max(6, hsl.l + dl)) });
    return [
      { name: 'Complementary', colours: [value, at(180)] },
      { name: 'Analogous', colours: [at(-30), value, at(30)] },
      { name: 'Triadic', colours: [value, at(120), at(240)] },
      { name: 'Split', colours: [value, at(150), at(210)] },
    ];
  }, [value, hsl]);

  const ramp = useMemo(() => {
    if (!value) return [];
    return RAMP.map((step) => {
      const target = step < 0 ? '#000000' : '#ffffff';
      const colour = mix(value, target, Math.abs(step));
      return { colour, label: step === 0 ? '50' : step > 0 ? String(Math.round(step * 100)) : String(Math.round((1 + step) * 100)) };
    });
  }, [value]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      useMachine.getState().notify({ title: 'Copied', body: text, kind: 'success' });
    } catch {
      /* clipboard permission denied — the value is still on screen */
    }
  };

  return (
    <div className="app color">
      <header className="app__bar">
        <input
          type="color"
          className="color__swatch"
          aria-label="Pick a colour"
          value={value ?? '#00e5ff'}
          onChange={(e) => setHex(e.target.value)}
        />
        <input
          className="color__hex mono"
          aria-label="Hex value"
          value={hex}
          spellCheck={false}
          onChange={(e) => setHex(e.target.value)}
        />
        {!value && <span className="text-xs" style={{ color: 'var(--color-error)' }}>Needs #rrggbb</span>}
        <span className="spacer" />
        <Button
          size="sm"
          icon="palette"
          disabled={!value}
          onClick={() => {
            const next = value ?? '#00e5ff';
            useMachine.getState().patchSettings({ accent: next });
            useMachine.getState().notify({
              title: 'Accent updated',
              body: `${next} is now the machine accent.`,
              kind: 'success',
            });
          }}
        >
          Use as accent
        </Button>
        {accent && (
          <Button size="sm" variant="ghost" onClick={() => useMachine.getState().patchSettings({ accent: null })}>
            Reset
          </Button>
        )}
      </header>

      <div className="color__body scroll">
        <section>
          <h3 className="color__h">Formats</h3>
          <div className="color__formats">
            {formats.map((f) => (
              <button key={f.name} type="button" className="color__format" onClick={() => copy(f.value)}>
                <span className="text-xs muted">{f.name}</span>
                <code className="mono">{f.value}</code>
                <Icon name="copy" size={13} />
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="color__h">Contrast (WCAG)</h3>
          <div className="color__grid">
            {readings.map((r) => (
              <div key={r.label} className="color__read" style={{ background: r.bg, color: r.fg }}>
                <span className="color__readLabel">Aa · {r.label}</span>
                <span className="mono">{r.ratio.toFixed(2)}</span>
                <span className="color__badges">
                  <i className={r.aaa ? 'is-pass' : ''}>AAA</i>
                  <i className={r.aa ? 'is-pass' : ''}>AA</i>
                  <i className={r.large ? 'is-pass' : ''}>Large</i>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className="color__h">Tints and shades</h3>
          <div className="color__ramp">
            {ramp.map((step) => (
              <button
                key={step.colour}
                type="button"
                className="color__rampCell"
                style={{ background: step.colour }}
                title={`${step.colour} · ${step.label}`}
                onClick={() => copy(step.colour)}
              >
                <span className="mono">{step.label}</span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="color__h">Harmonies</h3>
          <div className="color__harmonies">
            {harmonies.map((h) => (
              <div key={h.name} className="color__harmony">
                <span className="text-xs muted">{h.name}</span>
                <div>
                  {h.colours.map((c) => (
                    <button key={c} type="button" style={{ background: c }} className="color__dot" title={c} onClick={() => setHex(c)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
