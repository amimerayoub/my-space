import { Icon } from './Icon';

/* ---------------------------------------------------------------------------
   FallbackIcon: what an app shows when the pack has no artwork for its id, or
   when the file could not be loaded (offline first run, deleted asset).

   It is a generated tile, not a broken-image box: same rounded square, hairline
   border and top specular as the pack, the app's first letter in the display
   face, and the accent underline. It occupies exactly the same box as AppIcon,
   so a failure never shifts the layout.
   ------------------------------------------------------------------------- */

interface Props {
  /** the visible or accessible name; its first letter becomes the mark */
  label: string;
  size: number;
  /** optional line-icon key from components/Icon.tsx, preferred over a letter */
  glyph?: string;
}

export function FallbackIcon({ label, size, glyph }: Props) {
  const letter = (label.trim().charAt(0) || '?').toUpperCase();
  return (
    <span
      className="fallback-icon"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(4, Math.round(size * 0.26)),
        fontSize: Math.round(size * 0.44),
      }}
    >
      {glyph ? <Icon name={glyph} size={Math.round(size * 0.56)} strokeWidth={1.6} /> : letter}
      <span className="fallback-icon__bar" style={{ width: Math.max(8, size * 0.3) }} />
    </span>
  );
}
