import type { AdminUser, AuditEntry } from '@nightweaver/shared';
import { describe, expect, it } from 'vitest';
import { importCard, readEvents, startChat } from './chat-helpers.ts';
import { admin as adminAccount, makeHarness, setupAdmin, type Client } from './harness.ts';

type H = ReturnType<typeof makeHarness>;
const PASSWORD = 'another long password';

async function member(h: H, admin: Client, username = 'sam') {
  const { code } = (await admin.post('/invites', {})).json;
  const c = h.client();
  const r = await c.post('/auth/register', { inviteCode: code, username, displayName: username[0]!.toUpperCase() + username.slice(1), password: PASSWORD });
  expect(r.status).toBe(201);
  return { client: c, id: r.json.user.id as string };
}

const users = async (admin: Client) => (await admin.get('/admin/users')).json.users as AdminUser[];
const auditLog = async (admin: Client) => (await admin.get('/admin/audit')).json.entries as AuditEntry[];

describe('user management', () => {
  it('lists accounts with counts but never chat content, and only for admins', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    const { chatId } = await startChat(sam.client);
    h.llm.reply = 'A private reply.';
    await sam.client.post(`/chats/${chatId}/messages`, { content: 'My secret diary' });
    await readEvents(sam.client, chatId);

    const res = await admin.get('/admin/users');
    expect(res.status).toBe(200);
    const row = (res.json.users as AdminUser[]).find((u) => u.username === 'sam')!;
    expect(row).toMatchObject({ role: 'member', disabled: false, characters: 1, chats: 1, sessions: 1, isYou: false });
    expect(row.messages).toBeGreaterThanOrEqual(3);
    expect(row.permissions).toEqual({ importCharacters: true, shareWithEveryone: false, createInvites: false });
    expect(JSON.stringify(res.json)).not.toContain('secret diary');

    expect((await sam.client.get('/admin/users')).status).toBe(403);
    expect((await sam.client.get('/admin/overview')).status).toBe(403);
  });

  it('promotes and demotes, but never your own account', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    const me = (await users(admin)).find((u) => u.isYou)!;

    expect((await admin.patch(`/admin/users/${sam.id}`, { role: 'admin' })).status).toBe(200);
    expect((await sam.client.get('/auth/me')).json.user).toMatchObject({ role: 'admin', permissions: { shareWithEveryone: true } });
    expect((await sam.client.get('/admin/users')).status).toBe(200);
    await admin.patch(`/admin/users/${sam.id}`, { role: 'member' });
    expect((await sam.client.get('/admin/users')).status).toBe(403);

    expect((await admin.patch(`/admin/users/${me.id}`, { role: 'member' })).status).toBe(409);
    expect((await admin.patch(`/admin/users/${me.id}`, { disabled: true })).status).toBe(409);
  });

  it('disabling signs someone out and blocks sign-in until enabled again', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    await admin.patch(`/admin/users/${sam.id}`, { disabled: true });
    expect((await sam.client.get('/auth/me')).status).toBe(401);

    const again = h.client();
    const denied = await again.post('/auth/login', { username: 'sam', password: PASSWORD });
    expect(denied.status).toBe(403);
    expect(denied.json.error.code).toBe('ACCOUNT_DISABLED');
    // A wrong password still says only "wrong password", so it doesn't reveal the account state.
    expect((await again.post('/auth/login', { username: 'sam', password: 'nope nope nope' })).json.error.code).toBe('INVALID_CREDENTIALS');

    await admin.patch(`/admin/users/${sam.id}`, { disabled: false });
    expect((await again.post('/auth/login', { username: 'sam', password: PASSWORD })).status).toBe(200);
  });

  it('signs someone out everywhere', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    const r = await admin.post(`/admin/users/${sam.id}/sign-out`);
    expect(r.status).toBe(200);
    expect((await sam.client.get('/auth/me')).status).toBe(401);
  });
});

describe('permissions', () => {
  it('controls importing, sharing and inviting per member', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);

    // Defaults: may import, may not share or invite.
    const own = await importCard(sam.client);
    expect((await sam.client.patch(`/characters/${own.id}/visibility`, { visibility: 'public' })).status).toBe(403);
    expect((await sam.client.post('/invites', {})).status).toBe(403);

    await admin.patch(`/admin/users/${sam.id}`, { permissions: { importCharacters: false, shareWithEveryone: true, createInvites: true } });
    expect((await sam.client.get('/auth/me')).json.user.permissions).toEqual({ importCharacters: false, shareWithEveryone: true, createInvites: true });
    expect((await sam.client.upload('/characters/import', { file: new Blob(['{}']) })).status).toBe(403);
    expect((await sam.client.patch(`/characters/${own.id}/visibility`, { visibility: 'public' })).status).toBe(200);

    // Members who may invite see only their own invites.
    expect((await sam.client.post('/invites', {})).status).toBe(201);
    const mine = (await sam.client.get('/invites')).json.invites;
    const all = (await admin.get('/invites')).json.invites;
    expect(mine).toHaveLength(1);
    expect(all.length).toBeGreaterThan(1);
    const adminInvite = all.find((i: { id: string; usedBy: string | null }) => !mine.some((m: { id: string }) => m.id === i.id) && i.usedBy === null);
    if (adminInvite) expect((await sam.client.del(`/invites/${adminInvite.id}`)).status).toBe(404);
  });

  it('changes only the permissions named', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    await admin.patch(`/admin/users/${sam.id}`, { permissions: { createInvites: true } });
    expect((await users(admin)).find((u) => u.id === sam.id)!.permissions).toEqual({ importCharacters: true, shareWithEveryone: false, createInvites: true });
  });
});

describe('password reset links', () => {
  it('lets someone choose a new password once, then signs them in', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    const link = (await admin.post(`/admin/users/${sam.id}/password-reset`)).json;
    expect(link.path).toMatch(/^\/reset\?token=[\w-]{20,}$/);
    const token = new URL(link.path, 'http://x').searchParams.get('token')!;

    const visitor = h.client();
    expect((await visitor.get(`/auth/reset/${token}`)).json).toEqual({ valid: true, username: 'sam' });
    const done = await visitor.post('/auth/reset', { token, password: 'a brand new password' });
    expect(done.status).toBe(200);
    expect(done.json.user.username).toBe('sam');
    expect((await visitor.get('/auth/me')).status).toBe(200);

    // Old sessions end, the old password stops working, the link is spent.
    expect((await sam.client.get('/auth/me')).status).toBe(401);
    expect((await h.client().post('/auth/login', { username: 'sam', password: PASSWORD })).status).toBe(401);
    expect((await h.client().post('/auth/login', { username: 'sam', password: 'a brand new password' })).status).toBe(200);
    expect((await h.client().post('/auth/reset', { token, password: 'yet another password' })).json.error.code).toBe('INVALID_RESET');
  });

  it('only the newest link works', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    const first = new URL((await admin.post(`/admin/users/${sam.id}/password-reset`)).json.path, 'http://x').searchParams.get('token')!;
    await admin.post(`/admin/users/${sam.id}/password-reset`);
    expect((await h.client().get(`/auth/reset/${first}`)).json.valid).toBe(false);
  });
});

describe('deleting accounts', () => {
  it("removes their private things but keeps characters they shared, so others' chats survive", async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    const alex = await member(h, admin, 'alex');
    await admin.patch(`/admin/users/${sam.id}`, { permissions: { shareWithEveryone: true } });

    const shared = await importCard(sam.client, { shareWithEveryone: 'true' });
    const secret = await importCard(sam.client);
    const { id: alexChat } = (await alex.client.post('/chats', { characterId: shared.id })).json;

    const r = await admin.del(`/admin/users/${sam.id}`);
    expect(r.status).toBe(200);
    expect(r.json.sharedCharactersMoved).toBe(1);
    expect((await users(admin)).some((u) => u.username === 'sam')).toBe(false);
    expect((await alex.client.get(`/chats/${alexChat}`)).status).toBe(200);
    expect((await admin.get(`/characters/${shared.id}`)).json.character.mine).toBe(true);
    expect((await admin.get(`/characters/${secret.id}`)).status).toBe(404);
    expect((await h.client().post('/auth/login', { username: 'sam', password: PASSWORD })).status).toBe(401);

    const me = (await users(admin)).find((u) => u.isYou)!;
    expect((await admin.del(`/admin/users/${me.id}`)).status).toBe(409);
  });
});

describe('announcements', () => {
  it('shows a message to everyone until they dismiss it or it expires', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    expect((await sam.client.post('/admin/announcements', { title: 'Nope' })).status).toBe(403);

    const made = await admin.post('/admin/announcements', { title: 'Maintenance tonight', body: 'Back by 23:00.', level: 'warning', expiresInHours: 12 });
    expect(made.status).toBe(201);
    const list = (await sam.client.get('/announcements')).json.announcements;
    expect(list).toEqual([expect.objectContaining({ title: 'Maintenance tonight', body: 'Back by 23:00.', level: 'warning', author: 'Icy' })]);

    expect((await sam.client.post(`/announcements/${list[0].id}/dismiss`)).status).toBe(204);
    expect((await sam.client.get('/announcements')).json.announcements).toEqual([]);
    expect((await admin.get('/announcements')).json.announcements).toHaveLength(1);
    expect((await admin.get('/admin/announcements')).json.announcements[0]).toMatchObject({ dismissals: 1, active: true });

    expect((await admin.del(`/admin/announcements/${list[0].id}`)).status).toBe(204);
    expect((await admin.get('/announcements')).json.announcements).toEqual([]);
  });

  it('hides expired announcements', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const { id } = (await admin.post('/admin/announcements', { title: 'Old news', expiresInHours: 1 })).json.announcement;
    h.deps.db.$client.prepare('update announcements set expires_at = ? where id = ?').run(Date.now() - 1000, id);
    expect((await admin.get('/announcements')).json.announcements).toEqual([]);
    expect((await admin.get('/admin/announcements')).json.announcements[0].active).toBe(false);
  });
});

describe('overview and log', () => {
  it('summarises the server', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    await member(h, admin);
    await startChat(admin);
    const o = (await admin.get('/admin/overview')).json;
    expect(o).toMatchObject({
      users: { total: 2, admins: 1, disabled: 0, activeLastWeek: 2 },
      content: { characters: 1, chats: 1 },
      llm: { reachable: true, model: 'Test Model', running: expect.any(Number), waiting: 0, concurrency: 1 },
    });
    expect(o.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('records admin actions, newest first, with names that survive deletion', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    await admin.patch(`/admin/users/${sam.id}`, { permissions: { createInvites: true } });
    await admin.post(`/admin/users/${sam.id}/password-reset`);
    await admin.del(`/admin/users/${sam.id}`);
    const log = await auditLog(admin);
    expect(log.slice(0, 3).map((e) => e.action)).toEqual(['user.deleted', 'user.reset_link', 'user.permissions']);
    expect(log[0]).toMatchObject({ actor: adminAccount.displayName, target: 'Sam' });
    expect(log.some((e) => e.action === 'invite.created')).toBe(true);
    expect((await sam.client.get('/admin/audit')).status).toBe(401);
  });
});
