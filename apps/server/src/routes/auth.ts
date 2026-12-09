import { timingSafeEqual } from 'node:crypto';
import { loginRequest, registerRequest, resetPasswordRequest, setupRequest, type MeResponse, type Permissions } from '@nightweaver/shared';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { getDummyHash, hashPassword, sha256, verifyPassword } from '../auth/crypto.ts';
import { normalizeInviteCode } from '../auth/invite-code.ts';
import { deleteSession, deleteUserSessions, effectivePermissions } from '../auth/sessions.ts';
import { invites, passwordResets, users } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { ApiError, rateLimited } from '../http/errors.ts';
import { clearSessionCookie, currentUser, requireUser, startSession } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';

/** Every unauthenticated auth endpoint counts against the client's IP budget. */
function limitIp(c: Context<AppEnv>) {
  const wait = c.var.deps.limits.ip.hit(`auth:${c.var.deps.clientIp(c)}`);
  if (wait > 0) throw rateLimited(wait);
}

const usernameTaken = () =>
  new ApiError(409, 'CONFLICT', 'That username is taken.', { username: ['That username is taken.'] });

export const authRoutes = new Hono<AppEnv>()
  .get('/setup', (c) => {
    const row = c.var.deps.db.select({ n: count() }).from(users).get();
    return c.json({ needsSetup: (row?.n ?? 0) === 0 });
  })

  .post('/setup', jsonBody(setupRequest), async (c) => {
    limitIp(c);
    const { db, setup } = c.var.deps;
    const body = c.req.valid('json');
    if (!setup.token) throw new ApiError(409, 'SETUP_DONE', 'NightWeaver is already set up. Sign in instead.');
    const expected = Buffer.from(sha256(setup.token));
    const given = Buffer.from(sha256(body.setupToken.trim()));
    if (!timingSafeEqual(expected, given))
      throw new ApiError(403, 'FORBIDDEN', 'That setup code is not right. Check the server console.', { setupToken: ['Wrong setup code.'] });

    const passwordHash = await hashPassword(body.password);
    const user = db.transaction((tx) => {
      const existing = tx.select({ n: count() }).from(users).get();
      if ((existing?.n ?? 0) > 0) throw new ApiError(409, 'SETUP_DONE', 'NightWeaver is already set up. Sign in instead.');
      return tx
        .insert(users)
        .values({ username: body.username, displayName: body.displayName, passwordHash, role: 'admin' })
        .returning()
        .get();
    });
    setup.token = null;
    startSession(c, user.id);
    return c.json(toMe(user), 201);
  })

  .post('/auth/login', jsonBody(loginRequest), async (c) => {
    limitIp(c);
    const { db, limits } = c.var.deps;
    const { username, password } = c.req.valid('json');
    const lockedFor = limits.username.check(username);
    if (lockedFor > 0) throw rateLimited(lockedFor);

    const user = db.select().from(users).where(eq(users.username, username)).get();
    const ok = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), password);
    if (!user || !ok) {
      limits.username.hit(username);
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong username or password.');
    }
    limits.username.reset(username);
    // Only revealed after the right password, so it does not confirm which accounts exist.
    if (user.disabledAt) throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account has been disabled. Ask the admin of this NightWeaver.');
    startSession(c, user.id);
    return c.json(toMe(user));
  })

  .post('/auth/register', jsonBody(registerRequest), async (c) => {
    limitIp(c);
    const { db } = c.var.deps;
    const body = c.req.valid('json');
    const codeHash = sha256(normalizeInviteCode(body.inviteCode));
    const passwordHash = await hashPassword(body.password);

    const user = db.transaction((tx) => {
      const invite = tx
        .select()
        .from(invites)
        .where(and(eq(invites.codeHash, codeHash), isNull(invites.usedBy), gt(invites.expiresAt, new Date())))
        .get();
      if (!invite)
        throw new ApiError(400, 'INVALID_INVITE', 'This invite code is not valid or has expired.', { inviteCode: ['Invalid or expired code.'] });
      if (tx.select({ id: users.id }).from(users).where(eq(users.username, body.username)).get()) throw usernameTaken();
      const created = tx
        .insert(users)
        .values({ username: body.username, displayName: body.displayName, passwordHash, role: 'member' })
        .returning()
        .get();
      tx.update(invites).set({ usedBy: created.id, usedAt: new Date() }).where(eq(invites.id, invite.id)).run();
      return created;
    });
    startSession(c, user.id);
    return c.json(toMe(user), 201);
  })

  .get('/invites/check/:code', (c) => {
    limitIp(c);
    const codeHash = sha256(normalizeInviteCode(c.req.param('code')));
    const invite = c.var.deps.db
      .select({ id: invites.id })
      .from(invites)
      .where(and(eq(invites.codeHash, codeHash), isNull(invites.usedBy), gt(invites.expiresAt, new Date())))
      .get();
    return c.json({ valid: Boolean(invite) });
  })

  /** Whether a password reset link is still usable, and for whom. */
  .get('/auth/reset/:token', (c) => {
    limitIp(c);
    const row = findReset(c, c.req.param('token'));
    return c.json(row ? { valid: true, username: row.username } : { valid: false, username: null });
  })

  /** Sets a new password from an admin-created reset link, ends all other sessions and signs in. */
  .post('/auth/reset', jsonBody(resetPasswordRequest), async (c) => {
    limitIp(c);
    const { db } = c.var.deps;
    const { token, password } = c.req.valid('json');
    const passwordHash = await hashPassword(password);
    const user = db.transaction((tx) => {
      const row = findReset(c, token);
      if (!row) throw new ApiError(400, 'INVALID_RESET', 'This reset link is not valid or has expired. Ask the admin for a new one.');
      tx.update(passwordResets).set({ usedAt: new Date() }).where(eq(passwordResets.id, row.id)).run();
      return tx.update(users).set({ passwordHash }).where(eq(users.id, row.userId)).returning().get()!;
    });
    deleteUserSessions(db, user.id);
    c.var.deps.limits.username.reset(user.username);
    startSession(c, user.id);
    return c.json(toMe(user));
  })

  .post('/auth/logout', (c) => {
    const token = c.var.sessionToken;
    if (token) deleteSession(c.var.deps.db, token);
    clearSessionCookie(c);
    return c.body(null, 204);
  })

  .get('/auth/me', requireUser, (c) => c.json(toMe(currentUser(c))));

function findReset(c: Context<AppEnv>, token: string) {
  return c.var.deps.db
    .select({ id: passwordResets.id, userId: passwordResets.userId, username: users.username })
    .from(passwordResets)
    .innerJoin(users, eq(users.id, passwordResets.userId))
    .where(and(eq(passwordResets.tokenHash, sha256(token.trim())), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date()), isNull(users.disabledAt)))
    .get();
}

function toMe(u: { id: string; username: string; displayName: string; role: 'admin' | 'member'; permissions: Permissions }): MeResponse {
  return { user: { id: u.id, username: u.username, displayName: u.displayName, role: u.role, permissions: effectivePermissions(u) } };
}
