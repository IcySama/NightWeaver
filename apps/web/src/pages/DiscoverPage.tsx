import { Link } from '@tanstack/react-router';
import { Upload } from 'lucide-react';
import { motion } from 'motion/react';
import { buttonClass, PageHeader } from '../components/ui.tsx';

/** Placeholder until the swipe deck lands (Phase 3): shows the empty deck. */
export function DiscoverPage() {
  return (
    <>
      <PageHeader title="Discover" subtitle="Swipe through characters. Right to start a story." />
      <div className="flex flex-col items-center px-5 pt-6">
        <div className="relative h-[420px] w-full max-w-[320px]">
          {[2, 1, 0].map((i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 30, rotate: 0 }}
              animate={{ opacity: 1 - i * 0.25, y: i * -14, rotate: i === 0 ? 0 : i % 2 ? -4 : 4, scale: 1 - i * 0.04 }}
              transition={{ delay: 0.1 + (2 - i) * 0.08, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0 rounded-[28px] border border-ink-700 bg-gradient-to-b from-ink-800 to-ink-900 shadow-2xl shadow-black/50"
            >
              {i === 0 && (
                <div className="flex h-full flex-col items-center justify-center px-8 text-center">
                  <div className="mb-5 size-14 rounded-full bg-thread opacity-80 blur-[1px]" />
                  <p className="font-display text-2xl">The deck is empty</p>
                  <p className="mt-2 text-sm leading-relaxed text-mist-400">Import character cards into your library and they will appear here.</p>
                </div>
              )}
            </motion.div>
          ))}
        </div>
        <Link to="/library" className={buttonClass('ghost', 'mt-10')}>
          <Upload className="size-4" /> Go to library
        </Link>
      </div>
    </>
  );
}
