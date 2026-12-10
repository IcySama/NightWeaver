import type { BackupStatus } from '@nightweaver/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup } from 'lucide-react';
import { api } from '../lib/api.ts';
import { Alert, Button } from './ui.tsx';

const backupsQuery = { queryKey: ['backups'], queryFn: () => api<BackupStatus>('/admin/backups') };

export const fmtBytes = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`;

/** Automatic database backups. They stay on the host machine; the app can't download them. */
export function BackupsPanel() {
  const qc = useQueryClient();
  const { data } = useQuery(backupsQuery);
  const run = useMutation({
    mutationFn: () => api<BackupStatus>('/admin/backups', { method: 'POST' }),
    onSuccess: (r) => qc.setQueryData(backupsQuery.queryKey, r),
  });
  const latest = data?.backups[0];
  return (
    <section className="rounded-3xl border border-ink-800 bg-ink-900/70 p-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-medium">
          <DatabaseBackup className="size-5 text-moon" /> Backups
        </h2>
        <Button variant="ghost" className="h-10 shrink-0 px-4" onClick={() => run.mutate()} loading={run.isPending}>
          Back up now
        </Button>
      </div>
      {data && (
        <p className="text-sm leading-relaxed text-mist-400">
          {data.enabled ? `Daily, keeping the last ${data.keep}. ` : 'Automatic backups are off (NW_BACKUP_KEEP=0). '}
          {latest ? `Last backup ${new Date(latest.createdAt).toLocaleString()} (${fmtBytes(latest.bytes)}).` : 'No backups yet.'}
        </p>
      )}
      {run.error && <div className="mt-3"><Alert>{run.error.message}</Alert></div>}
      {data && (
        <p className="mt-3 text-xs leading-relaxed text-mist-500">
          Saved on the server in <span className="break-all font-mono text-mist-400">{data.folder}</span>. They include everyone's chats, so they can't be downloaded here. Restoring is explained in the README.
        </p>
      )}
    </section>
  );
}

