import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';
import './styles/apps.css';
import './styles/tools.css';
import './styles/icons.css';
import { App } from './App';
import { applyTheme, cacheThemeForBoot } from './services/theme';
import { syncLocaleFromSettings } from './services/i18n';
import { hydrateMachine, attachPersistence, claimWriter, startChannel } from './services/persistence';
import { useMachine } from './services/machine';
import { Button } from './components/ui';
import { requestTakeover, isWriteOwner } from './services/persistence';

function render(node: React.ReactNode) {
  const el = document.getElementById('root');
  if (el) createRoot(el).render(<StrictMode>{node}</StrictMode>);
}

function renderTakeoverNotice() {
  render(
    <div className="boot-screen">
      <div className="col" style={{ alignItems: 'center', gap: 'var(--space-4)' }}>
        <p className="boot-meta">Another tab already runs this machine.</p>
        <Button variant="primary" icon="refresh" onClick={() => requestTakeover()}>
          Take over here
        </Button>
      </div>
    </div>,
  );
}

async function start() {
  if (!('indexedDB' in window)) {
    // No IndexedDB (private mode): run in memory, changes are lost on reload.
    useMachine.getState().notify({
      title: 'Storage unavailable',
      body: 'This browser blocks local storage, so the session will not be saved.',
      kind: 'warning',
      timeout: 8000,
    });
  } else if (!(await claimWriter())) {
    startChannel(() => {});
    renderTakeoverNotice();
    return;
  }

  try {
    await hydrateMachine();
  } catch (err) {
    console.error('hydrate failed', err);
  }
  attachPersistence();
  const settings = useMachine.getState().settings;
  applyTheme(settings);
  cacheThemeForBoot(settings);
  syncLocaleFromSettings(settings);
  render(<App />);
  if (!isWriteOwner()) void claimWriter().then((owned) => owned && void hydrateMachine());
}

void start();

/* ---------------------------------------------------------------------------
   Service worker: offline shell + an "update ready" prompt. Production only;
   the browser requires a secure context, so this is inert on plain http LAN
   addresses unless served over https.
   ------------------------------------------------------------------------- */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          if (!next) return;
          next.addEventListener('statechange', () => {
            if (next.state !== 'installed' || !navigator.serviceWorker.controller) return;
            dispatchEvent(
              new CustomEvent('emu:toast', {
                detail: {
                  title: 'Update ready',
                  body: 'A new version of emu is available.',
                  timeout: 0,
                  action: { label: 'Reload now', run: () => next.postMessage({ type: 'emu:skip-waiting' }) },
                },
              }),
            );
          });
        });
      })
      .catch(() => {
        /* offline support is a bonus; it must never block boot */
      });
  });
}
