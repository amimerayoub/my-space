import { useMachine } from './machine';
import { useUi } from './ui';
import { saveAll } from './persistence';

/* Power and session actions, shared by the top bar, quick settings and search. */

export async function lockMachine() {
  const { settings } = useMachine.getState();
  if (!settings.lockPinHash) {
    useMachine.getState().notify({
      title: 'No PIN set',
      body: 'Add a PIN in Settings → Privacy to lock the machine.',
      kind: 'info',
    });
    return;
  }
  useUi.getState().setLocked(true);
}

export async function restartMachine() {
  await saveAll();
  window.location.reload();
}

export function shutDown() {
  void saveAll();
  useUi.getState().setShutdown(true);
}

export function powerOn() {
  useUi.getState().setShutdown(false);
  window.location.reload();
}
