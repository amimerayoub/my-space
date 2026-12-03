import type { Note, Shortcut, VNode } from '@/types';
import { idb } from '@/lib/idb';
import { useMachine } from './machine';
import { useWindows } from './windows';
import { vfs } from './vfs';

/* ---------------------------------------------------------------------------
   Backup: export the whole machine as one JSON file, optionally encrypted
   with AES-GCM (PBKDF2-SHA256, 250k iterations). Import validates the shape
   before it touches IndexedDB, so a bad file cannot corrupt the machine.
   ------------------------------------------------------------------------- */

export interface BackupFile {
  format: 'emu-backup';
  version: 1;
  exportedAt: string;
  machine: {
    settings: unknown;
    notes: Note[];
    shortcuts: Shortcut[];
    desktopItems: unknown;
    desktopPositions: unknown;
    pinnedApps: string[];
  };
  nodes: VNode[];
  blobs: { key: string; type: string; data: string }[];
}

export interface EncryptedBackup {
  format: 'emu-backup-encrypted';
  version: 1;
  exportedAt: string;
  salt: string;
  iv: string;
  data: string;
}

function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function deriveKey(passphrase: string, salt: Uint8Array, usage: KeyUsage[]) {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: 250_000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export async function buildBackup(): Promise<BackupFile> {
  const machine = useMachine.getState();
  const nodes = await vfs.rawNodes();
  const blobRecords = await idb.getAll<{ key: string; blob: Blob }>('blobs');
  const blobs: BackupFile['blobs'] = [];
  for (const record of blobRecords) {
    const buffer = await record.blob.arrayBuffer();
    blobs.push({
      key: record.key,
      type: record.blob.type,
      data: bufferToBase64(buffer),
    });
  }
  return {
    format: 'emu-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    machine: {
      settings: machine.settings,
      notes: machine.notes,
      shortcuts: machine.shortcuts,
      desktopItems: machine.desktopItems,
      desktopPositions: machine.desktopPositions,
      pinnedApps: machine.pinnedApps,
    },
    nodes,
    blobs,
  };
}

export async function exportBackup(passphrase?: string): Promise<Blob> {
  const backup = await buildBackup();
  useMachine.getState().patchSettings({ lastBackupAt: Date.now() });
  if (!passphrase) {
    return new Blob([JSON.stringify(backup)], { type: 'application/json' });
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, ['encrypt']);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(backup)),
  );
  const envelope: EncryptedBackup = {
    format: 'emu-backup-encrypted',
    version: 1,
    exportedAt: backup.exportedAt,
    salt: bufferToBase64(salt.buffer),
    iv: bufferToBase64(iv.buffer),
    data: bufferToBase64(cipher),
  };
  return new Blob([JSON.stringify(envelope)], { type: 'application/json' });
}

function assertBackup(value: unknown): asserts value is BackupFile {
  if (!value || typeof value !== 'object') throw new Error('Not a backup file');
  const v = value as Partial<BackupFile>;
  if (v.format !== 'emu-backup') throw new Error('Unrecognised backup format');
  if (v.version !== 1) throw new Error(`Unsupported backup version: ${String(v.version)}`);
  if (!Array.isArray(v.nodes)) throw new Error('Backup is missing its file tree');
  if (!v.machine || typeof v.machine !== 'object') throw new Error('Backup is missing machine state');
}

export async function importBackup(file: File, passphrase?: string): Promise<void> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }

  let backup: BackupFile;
  if ((parsed as EncryptedBackup).format === 'emu-backup-encrypted') {
    if (!passphrase) throw new Error('This backup is encrypted. Enter its passphrase.');
    const env = parsed as EncryptedBackup;
    const salt = new Uint8Array(base64ToBuffer(env.salt));
    const iv = new Uint8Array(base64ToBuffer(env.iv));
    const key = await deriveKey(passphrase, salt, ['decrypt']);
    let plain: ArrayBuffer;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, base64ToBuffer(env.data));
    } catch {
      throw new Error('Wrong passphrase, or the backup is damaged.');
    }
    backup = JSON.parse(new TextDecoder().decode(plain)) as BackupFile;
  } else {
    backup = parsed as BackupFile;
  }

  assertBackup(backup);

  // Restore machine state first, files second.
  useMachine.getState().hydrate(backup.machine as never);
  useWindows.getState().hydrate({ windows: [], activeWorkspace: 0, focusOrder: [], nextZ: 10 });
  await vfs.replaceAll(backup.nodes);
  for (const blob of backup.blobs) {
    const bytes = new Uint8Array(base64ToBuffer(blob.data));
    await idb.put('blobs', blob.key, new Blob([bytes], { type: blob.type }));
  }
  useMachine.getState().notify({
    title: 'Backup restored',
    body: `${backup.nodes.length} items imported.`,
    kind: 'success',
  });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
