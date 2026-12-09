import { RefreshCw, WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { applyUpdate, usePwa } from '../lib/pwa.ts';

/** Small floating notices that apply to the whole app: offline, and a new version ready. */
export function AppStatus() {
  const { online, updateReady } = usePwa();
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]" aria-live="polite">
      <AnimatePresence>
        {!online && (
          <motion.div
            key="offline"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            role="status"
            className="flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/95 px-4 py-2 text-sm text-mist-200 shadow-lg backdrop-blur"
          >
            <WifiOff className="size-4 text-moon" aria-hidden /> You're offline. Replies continue on the server.
          </motion.div>
        )}
        {updateReady && (
          <motion.div
            key="update"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-full border border-moon/30 bg-ink-900/95 py-1.5 pl-4 pr-1.5 text-sm text-mist-50 shadow-lg backdrop-blur"
          >
            A new version of NightWeaver is ready.
            <button onClick={applyUpdate} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-thread px-3 font-medium text-ink-950">
              <RefreshCw className="size-3.5" aria-hidden /> Update
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
