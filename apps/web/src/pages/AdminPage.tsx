import {
  PERMISSION_LABELS,
  PERMISSIONS,
  type AdminAnnouncement,
  type AdminUser,
  type AuditEntry,
  type CreateAnnouncementRequest,
  type PasswordResetLink,
  type Permission,
  type ServerOverview,
  type UpdateUserRequest,
} from '@nightweaver/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Activity, Ban, Check, Copy, HardDrive, KeyRound, LogOut, Megaphone, MessageCircle, ScrollText, Server, Shield, Trash, TriangleAlert, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { BackupsPanel, fmtBytes } from '../components/BackupsPanel.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Alert, Button, cx, PageHeader } from '../components/ui.tsx';
import { api } from '../lib/api.ts';

export type AdminTab = 'overview' | 'users' | 'announcements' | 'log';

const TABS: { id: AdminTab; label: string; icon: typeof Users }[] = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'announcements', label: 'Announce', icon: Megaphone },
  { id: 'log', label: 'Log', icon: ScrollText },
];

const usersQuery = { queryKey: ['admin', 'users'], queryFn: () => api<{ users: AdminUser[] }>('/admin/users') };
const overviewQuery = { queryKey: ['admin', 'overview'], queryFn: () => api<ServerOverview>('/admin/overview'), refetchInterval: 15_000 };
const adminAnnouncementsQuery = { queryKey: ['admin', 'announcements'], queryFn: () => api<{ announcements: AdminAnnouncement[] }>('/admin/announcements') };

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function ago(iso: string | null): string {
  if (!iso) return 'never';
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(Math.round(s), 'second');
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(iso).toLocaleDateString();
}

export function AdminPage() {
  const { tab: requested } = useSearch({ strict: false }) as { tab?: string };
  const tab: AdminTab = TABS.find((t) => t.id === requested)?.id ?? 'overview';
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title="Admin" subtitle="Run this NightWeaver. Chats stay private: you see numbers, never conversations." />
      <div className="max-w-3xl px-5 pb-10 lg:px-10">
        <div role="tablist" aria-label="Admin sections" className="mb-6 grid grid-cols-4 gap-1 rounded-full border border-ink-700 bg-ink-900 p-1 text-sm">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => navigate({ to: '/admin', search: { tab: id }, replace: true })}
              className={cx('flex h-10 items-center justify-center gap-1.5 rounded-full px-2 transition', tab === id ? 'bg-ink-700 text-mist-50' : 'text-mist-400 hover:text-mist-50')}
            >
              <Icon className="hidden size-4 shrink-0 sm:block" aria-hidden />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
        <div role="tabpanel">
          {tab === 'overview' && <OverviewTab />}
          {tab === 'users' && <UsersTab />}
          {tab === 'announcements' && <AnnouncementsTab />}
          {tab === 'log' && <LogTab />}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ overview */

function Tile({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-ink-800 bg-ink-900/70 p-5">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-medium uppercase tracking-wider text-mist-400">
        {icon} {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <p className="font-display text-3xl leading-none text-mist-50">{value}</p>
      <p className="mt-1 text-sm text-mist-400">{label}</p>
    </div>
  );
}

function OverviewTab() {
  const { data: o, error } = useQuery(overviewQuery);
  if (error) return <Alert>{error.message}</Alert>;
  if (!o) return <p className="text-sm text-mist-500">Loading…</p>;
  const size = (n: number | null) => (n === null ? '—' : fmtBytes(n));
  const used = o.storage.diskTotal && o.storage.diskFree !== null ? 1 - o.storage.diskFree / o.storage.diskTotal : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Tile icon={<Users className="size-4 text-moon" />} title="People">
          <div className="grid grid-cols-2 gap-4">
            <Stat value={o.users.total} label={`account${o.users.total === 1 ? '' : 's'}`} />
            <Stat value={o.users.activeLastWeek} label="active this week" />
          </div>
          <p className="mt-3 text-sm text-mist-500">
            {o.users.admins} admin{o.users.admins === 1 ? '' : 's'}
            {o.users.disabled ? ` · ${o.users.disabled} disabled` : ''}
          </p>
        </Tile>
        <Tile icon={<MessageCircle className="size-4 text-moon" />} title="Content">
          <div className="grid grid-cols-2 gap-4">
            <Stat value={o.content.chats} label="chats" />
            <Stat value={o.content.messages.toLocaleString()} label="messages" />
          </div>
          <p className="mt-3 text-sm text-mist-500">
            {o.content.characters} characters · {o.content.sharedCharacters} shared with everyone
          </p>
        </Tile>
        <Tile icon={<Server className="size-4 text-moon" />} title="AI engine">
          <p className={cx('text-[15px] font-medium', o.llm.reachable ? 'text-emerald-300' : 'text-danger')}>{o.llm.reachable ? 'LM Studio connected' : 'LM Studio offline'}</p>
          <p className="mt-1 truncate text-sm text-mist-400">{o.llm.reachable ? (o.llm.model ?? 'No model loaded') : o.llm.error}</p>
          <p className="mt-3 text-sm text-mist-500">
            {o.llm.running} of {o.llm.concurrency} replies running · {o.llm.waiting} waiting
          </p>
        </Tile>
        <Tile icon={<HardDrive className="size-4 text-moon" />} title="Storage">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-mist-400">Database</dt>
            <dd className="text-right text-mist-50">{size(o.storage.database)}</dd>
            <dt className="text-mist-400">Portraits</dt>
            <dd className="text-right text-mist-50">{size(o.storage.assets)}</dd>
            <dt className="text-mist-400">Backups</dt>
            <dd className="text-right text-mist-50">{size(o.storage.backups)}</dd>
            <dt className="text-mist-400">Free disk</dt>
            <dd className="text-right text-mist-50">{size(o.storage.diskFree)}</dd>
          </dl>
          {used !== null && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-800" role="meter" aria-label="Disk used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)}>
              <div className={cx('h-full rounded-full', used > 0.9 ? 'bg-danger' : 'bg-thread')} style={{ width: `${Math.round(used * 100)}%` }} />
            </div>
          )}
        </Tile>
      </div>
      <BackupsPanel />
      <p className="text-xs text-mist-500">
        NightWeaver {o.version} · Node {o.node} · running since {new Date(o.startedAt).toLocaleString()}
      </p>
    </div>
  );
}

/* --------------------------------------------------------------------- users */

function UsersTab() {
  const { data, error } = useQuery(usersQuery);
  const [selected, setSelected] = useState<string | null>(null);
  const user = data?.users.find((u) => u.id === selected) ?? null;
  if (error) return <Alert>{error.message}</Alert>;
  return (
    <>
      <ul className="flex flex-col gap-2">
        {data?.users.map((u) => (
          <li key={u.id}>
            <button
              onClick={() => setSelected(u.id)}
              className="flex w-full items-center gap-4 rounded-3xl border border-ink-800 bg-ink-900/70 p-4 text-left transition hover:border-ink-600"
            >
              <div className={cx('grid size-12 shrink-0 place-items-center rounded-2xl font-display text-xl', u.disabled ? 'bg-ink-800 text-mist-500' : 'bg-thread text-ink-950')}>
                {u.displayName.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={cx('truncate font-medium', u.disabled && 'text-mist-400 line-through')}>{u.displayName}</span>
                  <span className="truncate text-sm text-mist-500">@{u.username}</span>
                  {u.role === 'admin' && <Badge tone="moon">admin</Badge>}
                  {u.disabled && <Badge tone="danger">disabled</Badge>}
                  {u.isYou && <Badge>you</Badge>}
                </p>
                <p className="mt-1 truncate text-sm text-mist-400">
                  Active {ago(u.lastActiveAt)} · {u.characters} characters · {u.chats} chats · {u.messages.toLocaleString()} messages
                </p>
              </div>
            </button>
          </li>
        ))}
      </ul>
      <Sheet open={user !== null} onClose={() => setSelected(null)} title={user ? user.displayName : 'User'}>
        {user && <ManageUser user={user} onDeleted={() => setSelected(null)} />}
      </Sheet>
    </>
  );
}

function Badge({ children, tone }: { children: ReactNode; tone?: 'moon' | 'danger' }) {
  return (
    <span className={cx('rounded-full px-2 py-0.5 text-xs', tone === 'moon' ? 'bg-moon/10 text-moon' : tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-ink-700 text-mist-200')}>
      {children}
    </span>
  );
}

function Switch({ checked, disabled, onChange, label, hint }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-2xl border border-ink-800 bg-ink-850/60 p-3.5 text-left transition hover:border-ink-600 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-mist-50">{label}</span>
        <span className="block text-sm text-mist-400">{hint}</span>
      </span>
      <span className={cx('relative h-7 w-12 shrink-0 rounded-full transition', checked ? 'bg-thread' : 'bg-ink-700')}>
        <span className={cx('absolute top-1 size-5 rounded-full bg-mist-50 shadow transition-all', checked ? 'left-6' : 'left-1')} />
      </span>
    </button>
  );
}

function ManageUser({ user, onDeleted }: { user: AdminUser; onDeleted: () => void }) {
  const qc = useQueryClient();
  const setUsers = (r: { users: AdminUser[] }) => qc.setQueryData(usersQuery.queryKey, r);
  const update = useMutation({ mutationFn: (body: UpdateUserRequest) => api<{ users: AdminUser[] }>(`/admin/users/${user.id}`, { method: 'PATCH', body }), onSuccess: setUsers });
  const signOut = useMutation({ mutationFn: () => api<{ users: AdminUser[] }>(`/admin/users/${user.id}/sign-out`, { method: 'POST' }), onSuccess: setUsers });
  const reset = useMutation({ mutationFn: () => api<PasswordResetLink>(`/admin/users/${user.id}/password-reset`, { method: 'POST' }) });
  const remove = useMutation({
    mutationFn: () => api<{ users: AdminUser[]; sharedCharactersMoved: number }>(`/admin/users/${user.id}`, { method: 'DELETE' }),
    onSuccess: (r) => {
      setUsers(r);
      void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
      onDeleted();
    },
  });
  const [confirmDelete, setConfirmDelete] = useState('');
  const [copied, setCopied] = useState(false);
  const error = update.error ?? signOut.error ?? reset.error ?? remove.error;
  const isAdmin = user.role === 'admin';
  const resetUrl = reset.data ? `${location.origin}${reset.data.path}` : '';

  return (
    <div className="flex flex-col gap-6">
      <p className="-mt-3 text-sm text-mist-400">
        @{user.username} · joined {new Date(user.createdAt).toLocaleDateString()} · active {ago(user.lastActiveAt)} · {user.sessions} signed-in device{user.sessions === 1 ? '' : 's'}
      </p>
      {error && <Alert>{error.message}</Alert>}

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-medium uppercase tracking-wider text-mist-400">Rights</h3>
        <Switch
          checked={isAdmin}
          disabled={user.isYou || update.isPending}
          onChange={(v) => update.mutate({ role: v ? 'admin' : 'member' })}
          label="Admin"
          hint={user.isYou ? "You can't remove your own admin rights." : 'Full access to this admin area. Still no access to anyone’s chats.'}
        />
        {PERMISSIONS.map((p: Permission) => (
          <Switch
            key={p}
            checked={user.permissions[p]}
            disabled={isAdmin || update.isPending}
            onChange={(v) => update.mutate({ permissions: { [p]: v } })}
            label={PERMISSION_LABELS[p].label}
            hint={isAdmin ? 'Admins can always do this.' : PERMISSION_LABELS[p].hint}
          />
        ))}
      </section>

      {!user.isYou && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium uppercase tracking-wider text-mist-400">Account</h3>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" className="h-10 px-4" loading={reset.isPending} disabled={user.disabled} onClick={() => { setCopied(false); reset.mutate(); }}>
              <KeyRound className="size-4" /> Password reset link
            </Button>
            <Button variant="ghost" className="h-10 px-4" loading={signOut.isPending} disabled={user.sessions === 0} onClick={() => signOut.mutate()}>
              <LogOut className="size-4" /> Sign out everywhere
            </Button>
            <Button variant="ghost" className="h-10 px-4" loading={update.isPending} onClick={() => update.mutate({ disabled: !user.disabled })}>
              {user.disabled ? <Check className="size-4" /> : <Ban className="size-4" />} {user.disabled ? 'Enable account' : 'Disable account'}
            </Button>
          </div>
          {reset.data && (
            <div className="rounded-2xl border border-moon/30 bg-moon/5 p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-moon">Send this to {user.displayName}: it works once, for 24 hours</p>
              <p className="mt-2 break-all font-mono text-sm">{resetUrl}</p>
              <Button
                variant="ghost"
                className="mt-3 h-10 w-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(resetUrl);
                    setCopied(true);
                  } catch {
                    window.prompt('Copy this reset link:', resetUrl);
                  }
                }}
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          )}
        </section>
      )}

      {!user.isYou && (
        <section className="flex flex-col gap-2 border-t border-ink-800 pt-5">
          <h3 className="text-sm font-medium uppercase tracking-wider text-danger">Delete account</h3>
          <p className="text-sm text-mist-400">
            Deletes {user.displayName}'s private characters and all their chats. Characters they shared with everyone move to you, so other people's chats keep working. This can't be undone.
          </p>
          <label className="text-sm text-mist-400">
            Type <span className="font-mono text-mist-50">{user.username}</span> to confirm
            <input
              value={confirmDelete}
              onChange={(e) => setConfirmDelete(e.target.value)}
              autoCapitalize="off"
              spellCheck={false}
              className="mt-1 h-11 w-full rounded-2xl border border-ink-700 bg-ink-900 px-4 text-[16px] text-mist-50 focus:border-danger/60 focus:outline-none"
            />
          </label>
          <Button variant="danger" className="h-10 self-start px-3" disabled={confirmDelete.trim().toLowerCase() !== user.username} loading={remove.isPending} onClick={() => remove.mutate()}>
            <Trash className="size-4" /> Delete {user.displayName}
          </Button>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- announcements */

const EXPIRY: { label: string; hours: number | null }[] = [
  { label: 'Until I delete it', hours: null },
  { label: '1 hour', hours: 1 },
  { label: '1 day', hours: 24 },
  { label: '3 days', hours: 72 },
  { label: '1 week', hours: 168 },
];

function AnnouncementsTab() {
  const qc = useQueryClient();
  const { data } = useQuery(adminAnnouncementsQuery);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [level, setLevel] = useState<'info' | 'warning'>('info');
  const [expiry, setExpiry] = useState(0);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: adminAnnouncementsQuery.queryKey });
    void qc.invalidateQueries({ queryKey: ['announcements'] });
  };
  const create = useMutation({
    mutationFn: (b: CreateAnnouncementRequest) => api('/admin/announcements', { body: b }),
    onSuccess: () => {
      setTitle('');
      setBody('');
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api<void>(`/admin/announcements/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const input = 'w-full rounded-2xl border border-ink-700 bg-ink-900 px-4 text-[16px] text-mist-50 placeholder:text-mist-500 focus:border-moon/60 focus:outline-none';

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-3 rounded-3xl border border-ink-800 bg-ink-900/70 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ title, body, level, expiresInHours: EXPIRY[expiry]!.hours });
        }}
      >
        <h2 className="flex items-center gap-2 text-lg font-medium">
          <Megaphone className="size-5 text-moon" /> Message to everyone
        </h2>
        <p className="-mt-1 text-sm text-mist-400">Shown as a banner at the top of the app until each person closes it.</p>
        {create.error && <Alert>{create.error.message}</Alert>}
        <label className="text-sm text-mist-400">
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required placeholder="Maintenance tonight" className={cx(input, 'mt-1 h-11')} />
        </label>
        <label className="text-sm text-mist-400">
          Message (optional)
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={3} placeholder="The server restarts at 23:00 for about ten minutes." className={cx(input, 'mt-1 resize-y py-3 leading-6')} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-mist-400">
            Style
            <select value={level} onChange={(e) => setLevel(e.target.value as 'info' | 'warning')} className={cx(input, 'mt-1 h-11')}>
              <option value="info">Info</option>
              <option value="warning">Important</option>
            </select>
          </label>
          <label className="text-sm text-mist-400">
            Show for
            <select value={expiry} onChange={(e) => setExpiry(Number(e.target.value))} className={cx(input, 'mt-1 h-11')}>
              {EXPIRY.map((x, i) => (
                <option key={x.label} value={i}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Button type="submit" className="mt-1 h-11 self-start px-5" loading={create.isPending} disabled={!title.trim()}>
          Post to everyone
        </Button>
      </form>

      <ul className="flex flex-col gap-2">
        {data?.announcements.length === 0 && <li className="text-sm text-mist-500">No announcements yet.</li>}
        {data?.announcements.map((a) => (
          <li key={a.id} className={cx('flex items-start gap-3 rounded-3xl border p-4', a.active ? 'border-ink-700 bg-ink-900/70' : 'border-ink-800 bg-ink-900/30 opacity-70')}>
            {a.level === 'warning' ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-amber-300" aria-label="Important" /> : <Megaphone className="mt-0.5 size-5 shrink-0 text-moon" aria-hidden />}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{a.title}</p>
              {a.body && <p className="mt-1 whitespace-pre-wrap text-sm text-mist-400">{a.body}</p>}
              <p className="mt-2 text-xs text-mist-500">
                {ago(a.createdAt)} · {a.active ? (a.expiresAt ? `until ${new Date(a.expiresAt).toLocaleString()}` : 'until deleted') : 'expired'} · closed by {a.dismissals}
              </p>
            </div>
            <button onClick={() => remove.mutate(a.id)} className="rounded-lg p-1.5 text-mist-500 hover:bg-ink-800 hover:text-danger" aria-label={`Delete announcement "${a.title}"`}>
              <Trash className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ----------------------------------------------------------------------- log */

const ACTIONS: Record<string, string> = {
  'user.promoted': 'gave admin rights to',
  'user.demoted': 'removed admin rights from',
  'user.permissions': 'changed the rights of',
  'user.disabled': 'disabled',
  'user.enabled': 'enabled',
  'user.signed_out': 'signed out',
  'user.reset_link': 'created a password reset link for',
  'user.deleted': 'deleted the account of',
  'announcement.created': 'posted an announcement',
  'announcement.deleted': 'deleted an announcement',
  'backup.created': 'ran a backup',
  'engine.settings': 'changed the AI engine settings',
  'invite.created': 'created an invite',
  'invite.revoked': 'revoked an invite',
};

function describeDetails(e: AuditEntry): string | null {
  const d = e.details;
  if (e.action === 'user.permissions')
    return Object.entries(d)
      .map(([k, v]) => `${PERMISSION_LABELS[k as Permission]?.label ?? k}: ${v ? 'on' : 'off'}`)
      .join(', ');
  if (typeof d.title === 'string') return `“${d.title}”`;
  if (e.action === 'user.deleted' && typeof d.sharedCharactersMoved === 'number' && d.sharedCharactersMoved > 0)
    return `${d.sharedCharactersMoved} shared character${d.sharedCharactersMoved === 1 ? '' : 's'} moved to ${e.actor ?? 'the admin'}`;
  return null;
}

function LogTab() {
  const q = useInfiniteQuery({
    queryKey: ['admin', 'audit'],
    queryFn: ({ pageParam }) => api<{ entries: AuditEntry[] }>(`/admin/audit${pageParam ? `?before=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.entries.length === 50 ? new Date(last.entries.at(-1)!.at).getTime() : undefined),
  });
  const entries = q.data?.pages.flatMap((p) => p.entries) ?? [];
  if (q.error) return <Alert>{q.error.message}</Alert>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-mist-400">What admins (and people allowed to invite) did. It never contains chat content.</p>
      <ol className="divide-y divide-ink-800 rounded-3xl border border-ink-800 bg-ink-900/70 px-5">
        {entries.length === 0 && !q.isPending && <li className="py-4 text-sm text-mist-500">Nothing yet.</li>}
        {entries.map((e) => {
          const extra = describeDetails(e);
          return (
            <li key={e.id} className="flex gap-3 py-3.5">
              <Shield className="mt-0.5 size-4 shrink-0 text-mist-500" aria-hidden />
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-mist-200">
                  <span className="font-medium text-mist-50">{e.actor ?? 'Someone'}</span> {ACTIONS[e.action] ?? e.action}
                  {e.target && <span className="font-medium text-mist-50"> {e.target}</span>}
                </p>
                {extra && <p className="mt-0.5 text-mist-400">{extra}</p>}
              </div>
              <time dateTime={e.at} title={new Date(e.at).toLocaleString()} className="shrink-0 text-xs text-mist-500">
                {ago(e.at)}
              </time>
            </li>
          );
        })}
      </ol>
      {q.hasNextPage && (
        <Button variant="ghost" className="h-10 self-center px-4" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          Show older
        </Button>
      )}
    </div>
  );
}
