import { readFileSync } from 'node:fs';
import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createAnnouncementRequest,
  updateUserRequest,
  type AdminAnnouncement,
  type AdminUser,
  type AuditEntry,
  type PasswordResetLink,
  type ServerOverview,
} from '@nightweaver/shared';
import { and, count, desc, eq, gt, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { audit } from '../audit.ts';
import { randomToken, sha256 } from '../auth/crypto.ts';
import { deleteUserSessions, effectivePermissions } from '../auth/sessions.ts';
import { announcementDismissals, announcements, auditLog, characters, chats, messages, passwordResets, sessions, users, type User } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { ApiError } from '../http/errors.ts';
import { currentUser, requireAdmin } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';
import { getLlmSettings, pickModel } from '../llm/settings.ts';
import { LlmError } from '../llm/lmstudio.ts';

const RESET_TTL_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const STARTED_AT = new Date();
const VERSION: string = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

const notFound = () => new ApiError(404, 'NOT_FOUND', 'User not found.');
const notOnYourself = (what: string) => new ApiError(409, 'CONFLICT', `You can't ${what} your own account here.`);

function findUser(c: Context<AppEnv>, id: string): User {
  const row = c.var.deps.db.select().from(users).where(eq(users.id, id)).get();
  if (!row) throw notFound();
  return row;
}

/** Every account with activity counts. Never chat content: admins must not be able to read chats. */
function listUsers(c: Context<AppEnv>): AdminUser[] {
  const me = currentUser(c);
  const now = Date.now();
  const rows = c.var.deps.db
    .select({
      user: users,
      // Aliased subqueries: drizzle leaves columns unqualified inside sql``, which SQLite finds ambiguous.
      characters: sql<number>`(select count(*) from characters ch where ch.owner_id = "users"."id")`,
      chats: sql<number>`(select count(*) from chats ct where ct.user_id = "users"."id")`,
      messages: sql<number>`(select count(*) from messages m join chats ct on ct.id = m.chat_id where ct.user_id = "users"."id")`,
      lastActive: sql<number | null>`(select max(s.last_seen_at) from sessions s where s.user_id = "users"."id")`,
      sessions: sql<number>`(select count(*) from sessions s where s.user_id = "users"."id" and s.expires_at > ${now})`,
    })
    .from(users)
    .orderBy(desc(users.role), users.createdAt)
    .all();
  return rows.map((r) => ({
    id: r.user.id,
    username: r.user.username,
    displayName: r.user.displayName,
    role: r.user.role,
    permissions: effectivePermissions(r.user),
    disabled: r.user.disabledAt !== null,
    createdAt: r.user.createdAt.toISOString(),
    lastActiveAt: r.lastActive ? new Date(r.lastActive).toISOString() : null,
    sessions: r.sessions,
    characters: r.characters,
    chats: r.chats,
    messages: r.messages,
    isYou: r.user.id === me.id,
  }));
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else if (e.isFile()) total += (await stat(p).catch(() => null))?.size ?? 0;
  }
  return total;
}

async function fileSize(p: string) {
  return (await stat(p).catch(() => null))?.size ?? 0;
}

const announcementColumns = {
  a: announcements,
  author: users.displayName,
  dismissals: sql<number>`(select count(*) from announcement_dismissals d where d.announcement_id = "announcements"."id")`,
};

export const adminRoutes = new Hono<AppEnv>()
  .use(requireAdmin)

  .get('/users', (c) => c.json({ users: listUsers(c) }))

  /** Role, permissions, or disabling an account. You can't demote or disable yourself, so one admin always remains. */
  .patch('/users/:id', jsonBody(updateUserRequest), (c) => {
    const { db, generations } = c.var.deps;
    const me = currentUser(c);
    const target = findUser(c, c.req.param('id'));
    const body = c.req.valid('json');
    if (target.id === me.id && (body.role !== undefined || body.disabled !== undefined)) throw notOnYourself('change the role of or disable');

    const patch: Partial<User> = {};
    if (body.role !== undefined && body.role !== target.role) patch.role = body.role;
    if (body.permissions) patch.permissions = { ...effectivePermissions({ role: 'member', permissions: target.permissions }), ...body.permissions };
    if (body.disabled !== undefined && body.disabled !== (target.disabledAt !== null)) patch.disabledAt = body.disabled ? new Date() : null;
    if (Object.keys(patch).length) db.update(users).set(patch).where(eq(users.id, target.id)).run();

    if (patch.disabledAt) {
      deleteUserSessions(db, target.id);
      for (const chat of db.select({ id: chats.id }).from(chats).where(eq(chats.userId, target.id)).all()) generations.cancel(chat.id);
    }
    if (patch.role) audit(db, me, patch.role === 'admin' ? 'user.promoted' : 'user.demoted', target);
    if (patch.permissions) audit(db, me, 'user.permissions', target, { ...body.permissions });
    if (patch.disabledAt !== undefined) audit(db, me, patch.disabledAt ? 'user.disabled' : 'user.enabled', target);
    return c.json({ users: listUsers(c) });
  })

  .post('/users/:id/sign-out', (c) => {
    const { db } = c.var.deps;
    const target = findUser(c, c.req.param('id'));
    if (target.id === currentUser(c).id) throw notOnYourself('sign out');
    const ended = deleteUserSessions(db, target.id);
    audit(db, currentUser(c), 'user.signed_out', target, { sessions: ended });
    return c.json({ users: listUsers(c) });
  })

  /** A one-time link (24 h) for someone who forgot their password. The admin never sees or sets the password. */
  .post('/users/:id/password-reset', (c) => {
    const { db } = c.var.deps;
    const target = findUser(c, c.req.param('id'));
    if (target.disabledAt) throw new ApiError(409, 'CONFLICT', 'Enable the account first.');
    const token = randomToken(24);
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);
    db.transaction((tx) => {
      // Only the newest link works.
      tx.update(passwordResets).set({ usedAt: new Date() }).where(and(eq(passwordResets.userId, target.id), isNull(passwordResets.usedAt))).run();
      tx.insert(passwordResets).values({ tokenHash: sha256(token), userId: target.id, createdBy: currentUser(c).id, expiresAt }).run();
    });
    audit(db, currentUser(c), 'user.reset_link', target);
    const link: PasswordResetLink = { path: `/reset?token=${token}`, expiresAt: expiresAt.toISOString() };
    return c.json(link, 201);
  })

  /**
   * Deletes the account with its private characters and all its chats. Characters it shared with
   * everyone move to the admin, so other people's chats with them keep working.
   */
  .delete('/users/:id', (c) => {
    const { db, generations } = c.var.deps;
    const me = currentUser(c);
    const target = findUser(c, c.req.param('id'));
    if (target.id === me.id) throw notOnYourself('delete');
    for (const chat of db.select({ id: chats.id }).from(chats).where(eq(chats.userId, target.id)).all()) generations.cancel(chat.id);
    const moved = db.transaction((tx) => {
      const n = tx
        .update(characters)
        .set({ ownerId: me.id })
        .where(and(eq(characters.ownerId, target.id), eq(characters.visibility, 'public')))
        .run().changes;
      // Logged before the delete (same transaction): the entry keeps the name, and the link to the account is cleared.
      audit(db, me, 'user.deleted', target, { username: target.username, sharedCharactersMoved: n });
      tx.delete(users).where(eq(users.id, target.id)).run();
      return n;
    });
    return c.json({ users: listUsers(c), sharedCharactersMoved: moved });
  })

  .get('/overview', async (c) => {
    const { db, llm, generations, config, backups } = c.var.deps;
    const now = Date.now();
    const one = <T,>(q: { get(): T | undefined }) => q.get();
    const userCount = one(db.select({ n: count() }).from(users))?.n ?? 0;
    const admins = one(db.select({ n: count() }).from(users).where(eq(users.role, 'admin')))?.n ?? 0;
    const disabled = one(db.select({ n: count() }).from(users).where(isNotNull(users.disabledAt)))?.n ?? 0;
    const active = one(db.select({ n: sql<number>`count(distinct ${sessions.userId})` }).from(sessions).where(gt(sessions.lastSeenAt, new Date(now - WEEK_MS))))?.n ?? 0;

    let llmInfo: ServerOverview['llm'];
    const stats = generations.stats();
    try {
      const models = await llm.listModels();
      llmInfo = { reachable: true, model: pickModel(models, getLlmSettings(db).model)?.displayName ?? null, error: null, ...stats };
    } catch (e) {
      llmInfo = { reachable: false, model: null, error: e instanceof LlmError ? e.message : 'Cannot reach LM Studio.', ...stats };
    }

    const inMemory = config.dataDir.endsWith(':memory:');
    const list = await backups.list();
    let disk: { diskFree: number | null; diskTotal: number | null } = { diskFree: null, diskTotal: null };
    if (!inMemory) {
      const fsStat = await statfs(config.dataDir).catch(() => null);
      if (fsStat) disk = { diskFree: fsStat.bavail * fsStat.bsize, diskTotal: fsStat.blocks * fsStat.bsize };
    }
    const dbFile = join(config.dataDir, 'nightweaver.db');
    const overview: ServerOverview = {
      version: VERSION,
      node: process.version,
      startedAt: STARTED_AT.toISOString(),
      users: { total: userCount, admins, disabled, activeLastWeek: active },
      content: {
        characters: one(db.select({ n: count() }).from(characters))?.n ?? 0,
        sharedCharacters: one(db.select({ n: count() }).from(characters).where(eq(characters.visibility, 'public')))?.n ?? 0,
        chats: one(db.select({ n: count() }).from(chats))?.n ?? 0,
        messages: one(db.select({ n: count() }).from(messages))?.n ?? 0,
      },
      llm: llmInfo,
      storage: {
        database: inMemory ? null : (await fileSize(dbFile)) + (await fileSize(`${dbFile}-wal`)),
        assets: inMemory ? null : await dirSize(join(config.dataDir, 'assets')),
        backups: list.reduce((n, b) => n + b.bytes, 0),
        ...disk,
      },
      lastBackupAt: list[0]?.createdAt.toISOString() ?? null,
    };
    return c.json(overview);
  })

  .get('/announcements', (c) => {
    const now = new Date();
    const rows = c.var.deps.db
      .select(announcementColumns)
      .from(announcements)
      .leftJoin(users, eq(users.id, announcements.createdBy))
      .orderBy(desc(announcements.createdAt))
      .all();
    const list: AdminAnnouncement[] = rows.map((r) => ({ ...toAnnouncement(r.a, r.author), dismissals: r.dismissals, active: !r.a.expiresAt || r.a.expiresAt > now }));
    return c.json({ announcements: list });
  })

  .post('/announcements', jsonBody(createAnnouncementRequest), (c) => {
    const { db } = c.var.deps;
    const body = c.req.valid('json');
    const me = currentUser(c);
    const row = db
      .insert(announcements)
      .values({
        title: body.title,
        body: body.body,
        level: body.level,
        createdBy: me.id,
        expiresAt: body.expiresInHours ? new Date(Date.now() + body.expiresInHours * 3600_000) : null,
      })
      .returning()
      .get();
    audit(db, me, 'announcement.created', null, { title: row.title, level: row.level });
    return c.json({ announcement: toAnnouncement(row, me.displayName) }, 201);
  })

  .delete('/announcements/:id', (c) => {
    const { db } = c.var.deps;
    const row = db.delete(announcements).where(eq(announcements.id, c.req.param('id'))).returning().get();
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Announcement not found.');
    audit(db, currentUser(c), 'announcement.deleted', null, { title: row.title });
    return c.body(null, 204);
  })

  /** Newest first, 50 at a time; pass `before` (an entry's time) for older ones. */
  .get('/audit', (c) => {
    const before = Number(c.req.query('before'));
    const rows = c.var.deps.db
      .select()
      .from(auditLog)
      .where(Number.isFinite(before) && before > 0 ? lt(auditLog.createdAt, new Date(before)) : undefined)
      .orderBy(desc(auditLog.createdAt), desc(sql`rowid`))
      .limit(50)
      .all();
    const entries: AuditEntry[] = rows.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      actor: r.actorName || null,
      action: r.action,
      target: r.targetName,
      details: r.details,
    }));
    return c.json({ entries });
  });

/** Banners for everyone: active announcements this person has not dismissed. */
export const announcementRoutes = new Hono<AppEnv>()
  .get('/', (c) => {
    const user = c.var.user;
    if (!user) return c.json({ announcements: [] });
    const now = new Date();
    const rows = c.var.deps.db
      .select({ a: announcements, author: users.displayName })
      .from(announcements)
      .leftJoin(users, eq(users.id, announcements.createdBy))
      .leftJoin(announcementDismissals, and(eq(announcementDismissals.announcementId, announcements.id), eq(announcementDismissals.userId, user.id)))
      .where(and(isNull(announcementDismissals.userId), sql`(${announcements.expiresAt} is null or ${announcements.expiresAt} > ${now.getTime()})`))
      .orderBy(desc(announcements.createdAt))
      .all();
    return c.json({ announcements: rows.map((r) => toAnnouncement(r.a, r.author)) });
  })
  .post('/:id/dismiss', (c) => {
    const user = c.var.user;
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in.');
    const { db } = c.var.deps;
    const exists = db.select({ id: announcements.id }).from(announcements).where(eq(announcements.id, c.req.param('id'))).get();
    if (!exists) throw new ApiError(404, 'NOT_FOUND', 'Announcement not found.');
    db.insert(announcementDismissals).values({ announcementId: exists.id, userId: user.id }).onConflictDoNothing().run();
    return c.body(null, 204);
  });

function toAnnouncement(a: typeof announcements.$inferSelect, author: string | null) {
  return {
    id: a.id,
    title: a.title,
    body: a.body,
    level: a.level,
    createdAt: a.createdAt.toISOString(),
    expiresAt: a.expiresAt?.toISOString() ?? null,
    author,
  };
}

