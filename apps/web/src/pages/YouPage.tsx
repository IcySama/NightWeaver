import type { InviteSummary } from '@nightweaver/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Check, Copy, LogOut, Plus, Ticket, X } from 'lucide-react';
import { useState } from 'react';
import { EnginePanel } from '../components/EnginePanel.tsx';
import { Alert, Button, cx, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { meQuery, useLogout } from '../lib/auth.ts';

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

        <EnginePanel canEdit={me.role === 'admin'} />
        {me.role === 'admin' && <InvitesPanel />}
      </div>
    </>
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
