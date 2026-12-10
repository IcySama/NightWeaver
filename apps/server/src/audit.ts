import type { Db } from './db/index.ts';
import { auditLog } from './db/schema.ts';

export interface AuditActor {
  id: string;
  displayName: string;
}

/** Records an admin action. Details must never include chat content or secrets. */
export function audit(db: Db, actor: AuditActor, action: string, target?: { id: string; displayName: string } | null, details: Record<string, unknown> = {}) {
  db.insert(auditLog)
    .values({ actorId: actor.id, actorName: actor.displayName, action, targetUserId: target?.id ?? null, targetName: target?.displayName ?? null, details })
    .run();
}
