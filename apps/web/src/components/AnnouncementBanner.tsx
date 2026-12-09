import type { Announcement } from '@nightweaver/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, TriangleAlert, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { api } from '../lib/api.ts';
import { cx } from './ui.tsx';

export const announcementsQuery = {
  queryKey: ['announcements'],
  queryFn: () => api<{ announcements: Announcement[] }>('/announcements'),
  // New messages show up within a few minutes, and when the app comes back to the foreground.
  refetchInterval: 5 * 60_000,
  refetchOnWindowFocus: true,
};

/** Messages from the admin, newest first, each closable. */
export function AnnouncementBanner() {
  const qc = useQueryClient();
  const { data } = useQuery(announcementsQuery);
  const dismiss = useMutation({
    mutationFn: (id: string) => api<void>(`/announcements/${id}/dismiss`, { method: 'POST' }),
    onMutate: (id) =>
      qc.setQueryData<{ announcements: Announcement[] }>(announcementsQuery.queryKey, (d) => d && { announcements: d.announcements.filter((a) => a.id !== id) }),
  });
  const list = data?.announcements ?? [];
  if (!list.length) return null;
  return (
    <div className="flex flex-col gap-2 px-4 pt-3 lg:px-10" role="region" aria-label="Announcements">
      <AnimatePresence initial={false}>
        {list.map((a) => (
          <motion.div
            key={a.id}
            layout
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, height: 0, marginTop: -8 }}
            className={cx(
              'flex max-w-3xl items-start gap-3 rounded-2xl border p-3.5 text-sm',
              a.level === 'warning' ? 'border-amber-300/30 bg-amber-300/10' : 'border-moon/25 bg-moon/5',
            )}
          >
            {a.level === 'warning' ? <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" aria-label="Important" /> : <Megaphone className="mt-0.5 size-4 shrink-0 text-moon" aria-hidden />}
            <div className="min-w-0 flex-1">
              <p className="font-medium text-mist-50">{a.title}</p>
              {a.body && <p className="mt-0.5 whitespace-pre-wrap text-mist-200">{a.body}</p>}
              {a.author && <p className="mt-1 text-xs text-mist-400">— {a.author}</p>}
            </div>
            <button onClick={() => dismiss.mutate(a.id)} className="-m-1 rounded-lg p-1.5 text-mist-400 hover:bg-ink-800 hover:text-mist-50" aria-label={`Close announcement "${a.title}"`}>
              <X className="size-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
