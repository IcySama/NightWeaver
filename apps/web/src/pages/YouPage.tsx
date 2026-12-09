import type { BackupStatus, InviteSummary } from '@nightweaver/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Archive, Check, Copy, DatabaseBackup, Download, LogOut, Plus, Share, Smartphone, Ticket, X } from 'lucide-react';
import { useState } from 'react';
import { EnginePanel } from '../components/EnginePanel.tsx';
import { Alert, Button, buttonClass, cx, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { meQuery, useLogout } from '../lib/auth.ts';
import { isIos, isStandalone, promptInstall, usePwa } from '../lib/pwa.ts';

export function YouPage() {
  const { data: me } = useQuery(meQuery);
  const logout = useLogout();
  const navigate = useNavigate();
  if (!me) return null;

  return (
    <>
      <PageHeader title="You" />
      <div className="flex max-w-2xl flex-col gap-6 px-5 pb-8 lg:px-10">
        <section className="flex items-center gap-4 rounded-3xl border border-ink-800 bg-ink-900/70 p-5">
          <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-thread font-display text-2xl text-ink-950">
            {me.displayName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-medium">{me.displayName}</p>
            <p className="truncate text-sm text-mist-500">
              @{me.username}
              {me.role === 'admin' && <span className="ml-2 rounded-full bg-moon/10 px-2 py-0.5 text-xs text-moon">admin</span>}
            </p>
          </div>
          <Button variant="quiet" onClick={() => logout.mutate(undefined, { onSuccess: () => navigate({ to: '/login' }) })} loading={logout.isPending} aria-label="Sign out">
            <LogOut className="size-4" />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </section>

        <AppPanel />
        <EnginePanel canEdit={me.role === 'admin'} />
        <DataPanel />
        {me.role === 'admin' && <InvitesPanel />}
        {me.role === 'admin' && <BackupsPanel />}
      </div>
    </>
  );
}

/** Download everything you have in NightWeaver. */
function DataPanel() {
  return (
    <section className="rounded-3xl border border-ink-800 bg-ink-900/70 p-5">
      <h2 className="mb-2 flex items-center gap-2 text-lg font-medium">
        <Archive className="size-5 text-moon" /> Your data
      </h2>
      <p className="text-sm leading-relaxed text-mist-400">
        A ZIP with your characters as card files, every chat (readable and in SillyTavern format) and a complete copy with all branches and memories.
      </p>
      <a href="/api/me/export" download className={buttonClass('ghost', 'mt-4 h-10 px-4')}>
        <Download className="size-4" /> Download everything
      </a>
    </section>
  );
}

const backupsQuery = { queryKey: ['backups'], queryFn: () => api<BackupStatus>('/admin/backups') };

const fmtBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Automatic database backups. They stay on the host machine; the app can't download them. */
function BackupsPanel() {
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

/** Installing NightWeaver as an app on the home screen. */
function AppPanel() {
  const { canInstall } = usePwa();
  let body;
  if (isStandalone()) {
    body = <p className="text-sm text-mist-400">You're using the installed app.</p>;
  } else if (!window.isSecureContext) {
    body = (
      <p className="text-sm leading-relaxed text-mist-400">
        Installing needs a secure (HTTPS) address. Ask whoever runs NightWeaver to set up Tailscale (see the README), then open the <span className="text-mist-200">https://…ts.net</span> address on this device.
      </p>
    );
  } else if (canInstall) {
    body = (
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-mist-400">Add NightWeaver to your home screen. It opens full screen, like an app.</p>
        <Button variant="ghost" className="h-10 shrink-0 px-4" onClick={() => void promptInstall()}>
          Install
        </Button>
      </div>
    );
  } else if (isIos()) {
    body = (
      <p className="text-sm leading-relaxed text-mist-400">
        In Safari, tap <Share className="inline size-4 align-[-3px] text-mist-200" aria-label="Share" /> then <span className="text-mist-200">Add to Home Screen</span>.
      </p>
    );
  } else {
    body = <p className="text-sm text-mist-400">Use your browser's menu to install NightWeaver or add it to your home screen.</p>;
  }
  return (
    <section className="rounded-3xl border border-ink-800 bg-ink-900/70 p-5">
      <h2 className="mb-2 flex items-center gap-2 text-lg font-medium">
        <Smartphone className="size-5 text-moon" /> App
      </h2>
      {body}
    </section>
  );
}

const invitesQuery = { queryKey: ['invites'], queryFn: () => api<{ invites: InviteSummary[] }>('/invites') };

function InvitesPanel() {
  const qc = useQueryClient();
  const { data } = useQuery(invitesQuery);
  const [fresh, setFresh] = useState<{ code: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const create = useMutation({
    mutationFn: () => api<{ id: string; code: string; expiresAt: string }>('/invites', { body: {} }),
    onSuccess: (r) => {
      setFresh(r);
      setCopied(false);
      qc.invalidateQueries({ queryKey: invitesQuery.queryKey });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api<void>(`/invites/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: invitesQuery.queryKey }),
  });

  const link = fresh ? `${location.origin}/join?code=${fresh.code}` : '';

  return (
    <section className="rounded-3xl border border-ink-800 bg-ink-900/70 p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-medium">
            <Ticket className="size-5 text-moon" /> Invites
          </h2>
          <p className="mt-0.5 text-sm text-mist-500">Each invite works once and expires after 7 days.</p>
        </div>
        <Button variant="ghost" className="h-10 shrink-0 px-4" onClick={() => create.mutate()} loading={create.isPending}>
          <Plus className="size-4" /> New
        </Button>
      </div>

      {create.error && <Alert>{create.error.message}</Alert>}

      {fresh && (
        <div className="mb-4 rounded-2xl border border-moon/30 bg-moon/5 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-moon">Share this — it is shown only once</p>
          <p className="mt-2 break-all font-mono text-[15px] tracking-wide">{fresh.code}</p>
          <Button
            variant="ghost"
            className="mt-3 h-10 w-full"
            onClick={async () => {
              // The Clipboard API needs HTTPS (or localhost); fall back to selecting the text.
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              } catch {
                window.prompt('Copy this invite link:', link);
              }
            }}
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copied' : 'Copy invite link'}
          </Button>
        </div>
      )}

      <ul className="divide-y divide-ink-800">
        {data?.invites.length === 0 && <li className="py-3 text-sm text-mist-500">No invites yet.</li>}
        {data?.invites.map((inv) => (
          <li key={inv.id} className="flex items-center gap-3 py-3 text-sm">
            <span
              className={cx(
                'rounded-full px-2 py-0.5 text-xs',
                inv.status === 'active' && 'bg-emerald-400/10 text-emerald-300',
                inv.status === 'used' && 'bg-ink-700 text-mist-400',
                inv.status === 'expired' && 'bg-ink-800 text-mist-500',
              )}
            >
              {inv.status}
            </span>
            <span className="min-w-0 flex-1 truncate text-mist-400">
              {inv.status === 'used' ? `Joined: ${inv.usedBy ?? 'deleted user'}` : `Expires ${new Date(inv.expiresAt).toLocaleDateString()}`}
            </span>
            {inv.status === 'active' && (
              <button className="rounded-lg p-1.5 text-mist-500 hover:bg-ink-800 hover:text-danger" aria-label="Revoke invite" onClick={() => revoke.mutate(inv.id)}>
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
