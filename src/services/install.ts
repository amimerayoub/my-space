import { kv } from './kv';

/* ---------------------------------------------------------------------------
   PWA install flow. The service worker and manifest already make emu
   installable; this captures the browser's beforeinstallprompt (Chromium
   family) so a button in the top bar can trigger it, and remembers when the
   user said "maybe later". iOS has no prompt API - the UI shows its manual
   steps instead. No telemetry: nothing here leaves the device.
 ------------------------------------------------------------------------- */

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: PromptEvent | null = null;
let resolved: (available: boolean) => void = () => {};
/** Resolves true once the browser has decided (event fired or load passed). */
export const promptAvailable: Promise<boolean> = new Promise((r) => {
  resolved = r;
});

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as PromptEvent;
    resolved(true);
    window.dispatchEvent(new CustomEvent('emu:install-available'));
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    void kv.set('install.done', Date.now());
    window.dispatchEvent(new CustomEvent('emu:install-available'));
  });
  // If the page settles with no event, the browser will not prompt here.
  window.addEventListener('load', () => setTimeout(() => resolved(deferred !== null), 4000));
}

export function canPrompt(): boolean {
  return deferred !== null;
}

/** Shows the native install dialog; returns 'accepted' | 'dismissed' | 'none'. */
export async function promptInstall(): Promise<string> {
  if (!deferred) return 'none';
  const ev = deferred;
  deferred = null;
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  resolved(false);
  window.dispatchEvent(new CustomEvent('emu:install-available'));
  return outcome;
}

export async function installDismissed(): Promise<boolean> {
  const [done, later] = await Promise.all([kv.get<number | null>('install.done', null), kv.get<number | null>('install.later', null)]);
  if (done) return true; // already installed: never nag again
  if (!later) return false;
  // "maybe later" expires after 3 days
  if (Date.now() - later > 3 * 864e5) {
    void kv.remove('install.later');
    return false;
  }
  return true;
}

export async function dismissInstall(): Promise<void> {
  await kv.set('install.later', Date.now());
  window.dispatchEvent(new CustomEvent('emu:install-available'));
}
