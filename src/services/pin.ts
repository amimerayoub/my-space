import { useMachine } from './machine';

/* ---------------------------------------------------------------------------
   Lock PIN. Only a salted SHA-256 digest is stored, never the PIN itself.
   This is a privacy screen, not encryption: anything in this browser can be
   read by anyone with access to the browser. Settings says so out loud.
   ------------------------------------------------------------------------- */

const enc = new TextEncoder();

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomSalt(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return toHex(bytes.buffer);
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${salt}:${pin}`));
  return toHex(digest);
}

export async function setPin(pin: string): Promise<void> {
  const salt = randomSalt();
  const lockPinHash = await hashPin(pin, salt);
  useMachine.getState().patchSettings({ lockPinHash, pinSalt: salt });
}

export async function clearPin(): Promise<void> {
  useMachine.getState().patchSettings({ lockPinHash: null, pinSalt: null });
}

export async function verifyPin(pin: string): Promise<boolean> {
  const { lockPinHash, pinSalt } = useMachine.getState().settings;
  if (!lockPinHash || !pinSalt) return false;
  return (await hashPin(pin, pinSalt)) === lockPinHash;
}
