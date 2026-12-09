import type { Settings } from '@/types';

/* ---------------------------------------------------------------------------
   Device profile: the desktop layout is a luxury on a 1920px monitor and a
   liability on a 390px phone. One module answers the two questions the shell
   and every suite app ask: is this a phone, and should we run lite?

   "Phone" is deliberately the SAME breakpoint the CSS uses (700px / short
   coarse screens), so JS and CSS never disagree about which mode is active.
   Lite mode is automatic on phones unless the user forces Full or Lite in
   Settings; it kills blur, animation and heavy processing caps.
 ------------------------------------------------------------------------- */

const PHONE_MQ = '(max-width: 700px), (max-height: 480px) and (pointer: coarse)';

export function isPhone(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(PHONE_MQ).matches;
}

export function watchPhone(cb: (phone: boolean) => void): () => void {
  const mq = window.matchMedia(PHONE_MQ);
  const handler = () => cb(mq.matches);
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}

/** Installed as a PWA (Add to Home Screen) rather than a browser tab? */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    // iOS Safari exposes its own flag instead of display-mode
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Pure derivation so unit tests and both render paths agree. */
export function computeLite(settings: Pick<Settings, 'performance'>, phone: boolean): boolean {
  if (settings.performance === 'lite') return true;
  if (settings.performance === 'full') return false;
  return phone; // 'auto'
}
