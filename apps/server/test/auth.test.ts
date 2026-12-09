import { describe, expect, it } from 'vitest';
import { admin, makeHarness, ORIGIN, setupAdmin } from './harness.ts';

describe('first-run setup', () => {
  it('reports that setup is needed, then creates the admin and signs them in', async () => {
    const h = makeHarness();
    const c = h.client();
    expect((await c.get('/setup')).json).toEqual({ needsSetup: true });

    const r = await c.post('/setup', admin);
    expect(r.status).toBe(201);
    expect(r.json.user).toMatchObject({ username: 'icy', role: 'admin' });
    expect(r.setCookie).toMatch(/nw_session=.+; .*HttpOnly/);
    expect(r.setCookie).toMatch(/SameSite=Lax/);

    expect((await c.get('/auth/me')).json.user.username).toBe('icy');
    expect((await c.get('/setup')).json).toEqual({ needsSetup: false });
    expect(h.deps.setup.token).toBeNull();
  });

  it('rejects a wrong setup code', async () => {
    const h = makeHarness();
    const r = await h.client().post('/setup', { ...admin, setupToken: 'nope' });
    expect(r.status).toBe(403);
    expect(r.json.error.fields.setupToken).toBeDefined();
  });

  it('cannot be run twice', async () => {
    const h = makeHarness();
    await setupAdmin(h);
    h.deps.setup.token = 'test-setup-token'; // even if a token were somehow still around
    const r = await h.client().post('/setup', { ...admin, username: 'other' });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('SETUP_DONE');
  });

  it('validates input with field messages', async () => {
    const h = makeHarness();
    const r = await h.client().post('/setup', { ...admin, username: 'a b', password: 'short' });
    expect(r.status).toBe(400);
    expect(Object.keys(r.json.error.fields).sort()).toEqual(['password', 'username']);
  });
});

describe('login and logout', () => {
  it('signs in case-insensitively and signs out', async () => {
    const h = makeHarness();
    await setupAdmin(h);
    const c = h.client();
    expect((await c.get('/auth/me')).status).toBe(401);
    const r = await c.post('/auth/login', { username: 'ICY', password: admin.password });
    expect(r.status).toBe(200);
    expect((await c.get('/auth/me')).status).toBe(200);

    const stolenCookie = c.cookie;
    expect((await c.post('/auth/logout')).status).toBe(204);
    expect((await c.get('/auth/me')).status).toBe(401);
    // The old token is revoked server-side, not just removed from the browser.
    c.cookie = stolenCookie;
    expect((await c.get('/auth/me')).status).toBe(401);
  });

  it('gives the same error for unknown users and wrong passwords', async () => {
    const h = makeHarness();
    await setupAdmin(h);
    const a = await h.client().post('/auth/login', { username: 'icy', password: 'wrong password!' });
    const b = await h.client().post('/auth/login', { username: 'ghost', password: 'wrong password!' });
    expect(a.status).toBe(401);
    expect(b.json).toEqual(a.json);
  });

  it('locks a username after 5 failed attempts, even with the right password', async () => {
    const h = makeHarness();
    await setupAdmin(h);
    for (let i = 0; i < 5; i++) {
      const ip = { 'x-test-ip': `10.0.1.${i}` }; // spread across IPs
      expect((await h.client().post('/auth/login', { username: 'icy', password: 'wrong password!' }, ip)).status).toBe(401);
    }
    const r = await h.client().post('/auth/login', { username: 'icy', password: admin.password });
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBeTruthy();
  });

  it('limits auth attempts per IP', async () => {
    const h = makeHarness();
    await setupAdmin(h);
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await h.client().post('/auth/login', { username: `user${i}`, password: 'x' }, { 'x-test-ip': '10.9.9.9' })).status;
    expect(last).toBe(429);
  });
});

describe('invites and registration', () => {
  it('lets the admin invite someone who can then register once', async () => {
    const h = makeHarness();
    const adminClient = await setupAdmin(h);
    const inv = await adminClient.post('/invites', { note: 'for Sam' });
    expect(inv.status).toBe(201);
    expect(inv.json.code).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){4}$/);

    const guest = h.client();
    expect((await guest.get(`/invites/check/${inv.json.code.toLowerCase()}`)).json).toEqual({ valid: true });

    const reg = await guest.post('/auth/register', { inviteCode: inv.json.code.replaceAll('-', ' '), username: 'sam', displayName: 'Sam', password: 'another long password' });
    expect(reg.status).toBe(201);
    expect(reg.json.user).toMatchObject({ username: 'sam', role: 'member' });

    const again = await h.client().post('/auth/register', { inviteCode: inv.json.code, username: 'sam2', displayName: 'Sam', password: 'another long password' });
    expect(again.json.error.code).toBe('INVALID_INVITE');

    const list = await adminClient.get('/invites');
    expect(list.json.invites[0]).toMatchObject({ note: 'for Sam', status: 'used', usedBy: 'Sam' });
  });

  it('rejects taken usernames without using up the invite', async () => {
    const h = makeHarness();
    const adminClient = await setupAdmin(h);
    const { code } = (await adminClient.post('/invites', {})).json;
    const r = await h.client().post('/auth/register', { inviteCode: code, username: 'icy', displayName: 'X', password: 'another long password' });
    expect(r.status).toBe(409);
    expect((await h.client().get(`/invites/check/${code}`)).json.valid).toBe(true);
  });

  it('keeps invite management admin-only', async () => {
    const h = makeHarness();
    const adminClient = await setupAdmin(h);
    const { code } = (await adminClient.post('/invites', {})).json;
    const member = h.client();
    await member.post('/auth/register', { inviteCode: code, username: 'sam', displayName: 'Sam', password: 'another long password' });
    expect((await member.get('/invites')).status).toBe(403);
    expect((await member.post('/invites', {})).status).toBe(403);
    expect((await h.client().get('/invites')).status).toBe(401);
  });

  it('can revoke an unused invite', async () => {
    const h = makeHarness();
    const adminClient = await setupAdmin(h);
    const { id, code } = (await adminClient.post('/invites', {})).json;
    expect((await adminClient.del(`/invites/${id}`)).status).toBe(204);
    expect((await h.client().get(`/invites/check/${code}`)).json.valid).toBe(false);
  });
});

describe('security baseline', () => {
  it('blocks cross-site form posts (CSRF)', async () => {
    const h = makeHarness();
    const res = await h.app.request(`${ORIGIN}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://evil.example', 'sec-fetch-site': 'cross-site' },
      body: 'username=icy&password=x',
    });
    expect(res.status).toBe(403);
  });

  it('sends security headers', async () => {
    const h = makeHarness();
    const res = await h.app.request(`${ORIGIN}/api/health`);
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('returns JSON 404s for unknown API routes', async () => {
    const h = makeHarness();
    const r = await h.client().get('/nope');
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('NOT_FOUND');
  });

  it('rejects oversized bodies', async () => {
    const h = makeHarness();
    const r = await h.client().post('/auth/login', { username: 'x', password: 'y'.repeat(2 * 1024 * 1024) });
    expect(r.status).toBe(413);
  });
});
