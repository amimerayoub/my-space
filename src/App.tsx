import { useEffect } from 'react';
import { useMachine } from '@/services/machine';
import { isPhone, watchPhone } from '@/services/device';
import { useWindows } from '@/services/windows';
import { useUi } from '@/services/ui';
import { applyTheme, cacheThemeForBoot } from '@/services/theme';
import { syncLocaleFromSettings } from '@/services/i18n';
import { useGlobalShortcuts } from '@/services/shortcuts';
import { launchApp, openFile, prefetchLastUsedApp } from '@/services/launch';
import { TopBar } from './components/TopBar';
import { WindowsLayer } from './components/WindowsLayer';
import { BootScreen } from './components/BootScreen';
import { Dock } from './components/Dock';
import { Launcher } from './components/Launcher';
import { CollectionOverlays } from './components/Collection';
import { SearchOverlay } from './components/SearchOverlay';
import { Panels } from './components/Panels';
import { DesktopIcons } from './components/DesktopIcons';
import { useIconWarmup } from './components/AppIcon';
import { LockScreen, Overview, Switcher, Toasts, ShortcutHelp, ShutdownScreen, BrightnessDim } from './components/Overlays';

export function App() {
  const settings = useMachine((s) => s.settings);
  const layout = settings.layout;
  const booting = useUi((s) => s.booting);
  const locked = useUi((s) => s.locked);
  const shutdown = useUi((s) => s.shutdown);

  useGlobalShortcuts();
  useIconWarmup();

  const phone = useMachine((s) => s.phone);
  useEffect(() => {
    applyTheme(settings);
    cacheThemeForBoot(settings);
    syncLocaleFromSettings(settings);
  }, [settings, phone]);

  // Live phone flag: drives data-mobile CSS, the auto lite profile and the
  // install nudge. Same breakpoint as base.css so JS and CSS never disagree.
  useEffect(() => {
    const apply = (p: boolean) => {
      document.body.dataset.mobile = p ? '1' : '0';
      useMachine.getState().setPhone(p);
    };
    apply(isPhone());
    return watchPhone(apply);
  }, []);

  // First boot only: the Get Started tour opens itself.
  useEffect(() => {
    if (booting || settings.firstRunDone) return;
    const id = window.setTimeout(() => launchApp('getstarted', { first: true }), 350);
    return () => window.clearTimeout(id);
  }, [booting, settings.firstRunDone]);

  // The one allowed prefetch: the app the user opened last, on idle, on a
  // fast connection without data saver. Collections are never bulk-loaded.
  useEffect(() => {
    if (booting) return;
    prefetchLastUsedApp();
  }, [booting]);

  useEffect(() => {
    const onLock = () => useUi.getState().setLocked(true);
    const onGetStarted = () => launchApp('getstarted');
    const onShortcuts = () => useUi.getState().setShortcuts(true);
    const onNewWindow = (e: Event) => {
      const appId = (e as CustomEvent<string>).detail;
      if (appId) launchApp(appId);
    };
    const onOpenFile = (e: Event) => {
      const d = (e as CustomEvent<{ nodeId: string; name: string }>).detail;
      if (d?.nodeId && d?.name) openFile(d.nodeId, d.name);
    };
    // Scripting hooks: the service-worker update prompt, the terminal and the
    // e2e suite all talk to the shell through these.
    const onToast = (e: Event) => useMachine.getState().notify((e as CustomEvent).detail);
    const onTheme = (e: Event) => {
      const patch = (e as CustomEvent<Partial<typeof settings>>).detail;
      if (patch && typeof patch === 'object') useMachine.getState().patchSettings(patch);
    };
    window.addEventListener('emu:lock', onLock);
    window.addEventListener('emu:get-started', onGetStarted);
    window.addEventListener('emu:shortcuts', onShortcuts);
    window.addEventListener('emu:new-window', onNewWindow);
    window.addEventListener('emu:open-file', onOpenFile);
    window.addEventListener('emu:toast', onToast);
    window.addEventListener('emu:theme', onTheme);
    return () => {
      window.removeEventListener('emu:lock', onLock);
      window.removeEventListener('emu:get-started', onGetStarted);
      window.removeEventListener('emu:shortcuts', onShortcuts);
      window.removeEventListener('emu:new-window', onNewWindow);
      window.removeEventListener('emu:open-file', onOpenFile);
      window.removeEventListener('emu:toast', onToast);
      window.removeEventListener('emu:theme', onTheme);
    };
  }, []);

  // Launching, closing or focusing a window dismisses shell overlays, so the
  // desktop never shows a launcher on top of the app you just opened. Only the
  // events that matter: a resize tick or a workspace move must not.
  useEffect(() => {
    let last = useWindows.getState();
    return useWindows.subscribe((s) => {
      if (s.activeId !== last.activeId || s.windows.length !== last.windows.length) {
        useUi.getState().closeOverlays();
      }
      last = s;
    });
  }, []);


  return (
    <div className={`desktop ${layout === 'macos' ? 'desktop--mac' : ''} ${settings.reducedMotion ? 'desktop--lite' : ''}`}>
      <TopBar />
      <div className="desktop__body">
        {settings.showDesktopIcons ? <DesktopIcons /> : null}
        <WindowsLayer />
        <Dock />
      </div>
      <Panels />
      <Launcher />
      <CollectionOverlays />
      <SearchOverlay />
      <Overview />
      <Switcher />
      <ShortcutHelp />
      <Toasts />
      <BrightnessDim />
      {locked ? <LockScreen /> : null}
      {shutdown ? <ShutdownScreen /> : null}
      {booting ? <BootScreen /> : null}
    </div>
  );
}
