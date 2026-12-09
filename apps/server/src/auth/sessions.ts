import { ALL_PERMISSIONS, MEMBER_DEFAULT_PERMISSIONS, type Permissions } from '@nightweaver/shared';
import { eq, lt } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { sessions, users, type User } from '../db/schema.ts';
import { randomToken, sha256 } from './crypto.ts';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Avoid a DB write on every request: only extend a session when it was last touched this long ago. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export type SessionUser = Pick<User, 'id' | 'username' | 'displayName' | 'role'> & { permissions: Permissions };

/** What someone may do: admins everything, members what the admin allowed (missing keys use the defaults). */
export function effectivePermissions(u: Pick<User, 'role' | 'permissions'>): Permissions {
  return u.role === 'admin' ? { ...ALL_PERMISSIONS } : { ...MEMBER_DEFAULT_PERMISSIONS, ...u.permissions };
}

export function createSession(db: Db, userId: string, userAgent: string): { token: string; expiresAt: Date } {
  const token = randomToken();
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_TTL_MS);
  db.insert(sessions)
    .values({ tokenHash: sha256(token), userId, lastSeenAt: new Date(now), expiresAt, userAgent: userAgent.slice(0, 300) })
    .run();
  return { token, expiresAt };
}

/** Returns the session's user, sliding the expiry forward. Returns null for unknown or expired tokens. */
export function validateSession(db: Db, token: string): { user: SessionUser; expiresAt: Date; renewed: boolean } | null {
  const tokenHash = sha256(token);
  const row = db
    .select({
      session: sessions,
      user: { id: users.id, username: users.username, displayName: users.displayName, role: users.role, permissions: users.permissions, disabledAt: users.disabledAt },
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, tokenHash))
    .get();
  if (!row) return null;
  const now = Date.now();
  if (row.session.expiresAt.getTime() <= now || row.user.disabledAt) {
    db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
    return null;
  }
  const { disabledAt: _disabled, ...u } = row.user;
  const user: SessionUser = { ...u, permissions: effectivePermissions(u) };
  if (now - row.session.lastSeenAt.getTime() < TOUCH_INTERVAL_MS) {
    return { user, expiresAt: row.session.expiresAt, renewed: false };
  }
  const expiresAt = new Date(now + SESSION_TTL_MS);
  db.update(sessions).set({ lastSeenAt: new Date(now), expiresAt }).where(eq(sessions.tokenHash, tokenHash)).run();
  return { user, expiresAt, renewed: true };
}

export function deleteSession(db: Db, token: string) {
  db.delete(sessions).where(eq(sessions.tokenHash, sha256(token))).run();
}

/** Signs someone out everywhere. */
export function deleteUserSessions(db: Db, userId: string) {
  return db.delete(sessions).where(eq(sessions.userId, userId)).run().changes;
}

export function deleteExpiredSessions(db: Db) {
  db.delete(sessions).where(lt(sessions.expiresAt, new Date())).run();
}
