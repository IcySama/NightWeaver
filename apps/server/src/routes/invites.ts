import { createInviteRequest, type InviteSummary } from '@nightweaver/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { sha256 } from '../auth/crypto.ts';
import { generateInviteCode } from '../auth/invite-code.ts';
import { invites, users } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { ApiError } from '../http/errors.ts';
import { currentUser, requireAdmin } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';

const DAY = 24 * 60 * 60 * 1000;

/** Invite management. Admin-only for now; friend invites for members come with the social features. */
export const inviteRoutes = new Hono<AppEnv>()
  .use(requireAdmin)

  .get('/', (c) => {
    const rows = c.var.deps.db
      .select({ invite: invites, usedByName: users.displayName })
      .from(invites)
      .leftJoin(users, eq(users.id, invites.usedBy))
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
    // The plain code is returned exactly once and never stored.
    return c.json({ id: row.id, code, expiresAt: expiresAt.toISOString() }, 201);
  })

  .delete('/:id', (c) => {
    const result = c.var.deps.db
      .delete(invites)
      .where(and(eq(invites.id, c.req.param('id')), isNull(invites.usedBy)))
      .run();
    if (result.changes === 0) throw new ApiError(404, 'NOT_FOUND', 'Invite not found or already used.');
    return c.body(null, 204);
  });
