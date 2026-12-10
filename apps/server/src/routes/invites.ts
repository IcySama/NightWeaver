import { createInviteRequest, type InviteSummary } from '@nightweaver/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { sha256 } from '../auth/crypto.ts';
import { generateInviteCode } from '../auth/invite-code.ts';
import { invites, users } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { ApiError } from '../http/errors.ts';
import { audit } from '../audit.ts';
import { currentUser, requirePermission } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';

const DAY = 24 * 60 * 60 * 1000;

/** Invites: admins and members allowed to invite. Members see and revoke only their own; admins all. */
export const inviteRoutes = new Hono<AppEnv>()
  .use(requirePermission('createInvites'))

  .get('/', (c) => {
    const me = currentUser(c);
    const rows = c.var.deps.db
      .select({ invite: invites, usedByName: users.displayName })
      .from(invites)
      .leftJoin(users, eq(users.id, invites.usedBy))
      .where(me.role === 'admin' ? undefined : eq(invites.createdBy, me.id))
      .orderBy(desc(invites.createdAt))
      .all();
    const now = Date.now();
    const list: InviteSummary[] = rows.map(({ invite: i, usedByName }) => ({
      id: i.id,
      note: i.note,
      createdAt: i.createdAt.toISOString(),
      expiresAt: i.expiresAt.toISOString(),
      usedBy: usedByName,
      usedAt: i.usedAt?.toISOString() ?? null,
      status: i.usedAt ? 'used' : i.expiresAt.getTime() <= now ? 'expired' : 'active',
    }));
    return c.json({ invites: list });
  })

  .post('/', jsonBody(createInviteRequest), (c) => {
    const { note, expiresInDays } = c.req.valid('json');
    const code = generateInviteCode();
    const expiresAt = new Date(Date.now() + expiresInDays * DAY);
    const row = c.var.deps.db
      .insert(invites)
      .values({ codeHash: sha256(code.replaceAll('-', '')), note, createdBy: currentUser(c).id, expiresAt })
      .returning({ id: invites.id })
      .get();
    audit(c.var.deps.db, currentUser(c), 'invite.created', null, { expiresInDays });
    // The plain code is returned exactly once and never stored.
    return c.json({ id: row.id, code, expiresAt: expiresAt.toISOString() }, 201);
  })

  .delete('/:id', (c) => {
    const me = currentUser(c);
    const result = c.var.deps.db
      .delete(invites)
      .where(and(eq(invites.id, c.req.param('id')), isNull(invites.usedBy), me.role === 'admin' ? undefined : eq(invites.createdBy, me.id)))
      .run();
    if (result.changes === 0) throw new ApiError(404, 'NOT_FOUND', 'Invite not found or already used.');
    audit(c.var.deps.db, me, 'invite.revoked');
    return c.body(null, 204);
  });
