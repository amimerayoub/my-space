import type { Mode, ResolvedMode, ThemePack } from '@/types';
import { resolveMode } from '@/services/theme';

/* ---------------------------------------------------------------------------
   ThemePreview: a miniature of the shell in one pack's colours, used by
   Settings → Appearance and the Get Started tour.

   Every value is a token: the pack's own override when it ships one, the live
   value otherwise. Reading a single background token is what made the old card
   a black rectangle in every theme — a mockup of bar, window and dock shows
   what actually changes between packs.
   ------------------------------------------------------------------------- */

function token(pack: ThemePack, mode: ResolvedMode, name: `--${string}`, fallback: string): string {
  return pack.tokens[mode]?.[name] ?? fallback;
}

export function ThemePreview({ pack, mode }: { pack: ThemePack; mode: Mode | ResolvedMode }) {
  const resolved = resolveMode(mode);
  const bg = token(pack, resolved, '--color-bg-secondary', 'var(--color-bg-secondary)');
  const panel = token(pack, resolved, '--color-bg-tertiary', 'var(--color-bg-tertiary)');
  const accent = token(pack, resolved, '--color-accent', 'var(--color-accent)');
  const text = token(pack, resolved, '--color-text-secondary', 'var(--color-text-secondary)');

  return (
    <span className="theme-preview" style={{ background: bg, color: text }} aria-hidden="true">
      <span className="theme-preview__bar">
        <i style={{ background: accent, width: 10 }} />
        <i style={{ background: 'currentColor', opacity: 0.5 }} />
        <i style={{ background: 'currentColor', opacity: 0.3 }} />
      </span>
      <span className="theme-preview__win" style={{ background: panel }}>
        <i style={{ background: accent }} />
        <i style={{ background: 'currentColor', opacity: 0.25 }} />
      </span>
      <span className="theme-preview__dock">
        {[0, 1, 2, 3].map((i) => (
          <i key={i} style={i === 1 ? { background: accent } : { background: 'currentColor', opacity: 0.35 }} />
        ))}
      </span>
    </span>
  );
}
