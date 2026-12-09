import { useSyncExternalStore } from 'react';

/** Install prompt event (Chrome, Edge, Android). Not in the DOM typings yet. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  /** A new version is installed and waiting; reloading switches to it. */
  updateReady: boolean;
  /** The browser offered an install prompt we can show. */
  canInstall: boolean;
  online: boolean;
}

let state: PwaState = { updateReady: false, canInstall: false, online: navigator.onLine };
let waiting: ServiceWorker | null = null;
let installEvent: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function usePwa(): PwaState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Running as an installed app (home screen / app window) rather than a browser tab. */
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** iPhone and iPad Safari, which has no install prompt: people use Share → Add to Home Screen. */
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function promptInstall() {
  if (!installEvent) return;
  const event = installEvent;
  installEvent = null;
  set({ canInstall: false });
  await event.prompt();
}

export function applyUpdate() {
  if (!waiting) return location.reload();
  waiting.postMessage('skip-waiting');
}

export function startPwa() {
  window.addEventListener('online', () => set({ online: true }));
  window.addEventListener('offline', () => set({ online: false }));
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as BeforeInstallPromptEvent;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => set({ canInstall: false }));

  // Service workers need HTTPS (or localhost). Plain-HTTP LAN access simply runs without one.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return;

  void navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
    const track = (worker: ServiceWorker | null) => {
      if (!worker) return;
      const check = () => {
        // Only an update if an older version is already controlling this page.
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          waiting = worker;
          set({ updateReady: true });
        }
      };
      check();
      worker.addEventListener('statechange', check);
    };
    track(reg.waiting);
    reg.addEventListener('updatefound', () => track(reg.installing));
    // Look for a new version when the app comes back to the foreground.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
    });
  });

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!waiting || reloading) return;
    reloading = true;
    location.reload();
  });
}
