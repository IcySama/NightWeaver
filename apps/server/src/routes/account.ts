import type { BackupStatus } from '@nightweaver/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../http/context.ts';
import { ApiError } from '../http/errors.ts';
import { audit } from '../audit.ts';
import { currentUser, requireAdmin, requireUser } from '../http/session.ts';
import { download, userArchive } from '../export.ts';

/** Your own data: a full export, for keeping or moving elsewhere. */
export const accountRoutes = new Hono<AppEnv>().use(requireUser).get('/export', async (c) => {
  const { db, assets } = c.var.deps;
  return download(await userArchive(db, assets, currentUser(c).id));
});

async function status(c: { var: AppEnv['Variables'] }): Promise<BackupStatus> {
  const { backups } = c.var.deps;
  const list = await backups.list();
  return {
    enabled: backups.enabled,
    keep: backups.keep,
    folder: backups.dir,
    backups: list.map((b) => ({ name: b.name, bytes: b.bytes, createdAt: b.createdAt.toISOString() })),
  };
}

/**
 * Automatic database backups. The admin can see that they happen and start one, but never
 * download them: they hold everyone's chats. Restoring is done on the host machine.
 */
export const backupRoutes = new Hono<AppEnv>()
  .use(requireAdmin)
  .get('/', async (c) => c.json(await status(c)))
  .post('/', async (c) => {
    try {
      const b = await c.var.deps.backups.run();
      audit(c.var.deps.db, currentUser(c), 'backup.created', null, { name: b.name });
    } catch (e) {
      console.error(e);
      throw new ApiError(500, 'INTERNAL', 'The backup failed. Check the server log and free disk space.');
    }
    return c.json(await status(c));
  });
