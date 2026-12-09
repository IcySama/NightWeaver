import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { chats, messages, type Message } from './db/schema.ts';

/**
 * A chat is a tree of messages. Alternatives (regenerated replies, edited messages, alternate
 * greetings) are siblings: same parent. The chat's head is the end of the path being shown;
 * each message remembers which child was last on that path, so switching back to an older
 * branch restores the conversation that followed it.
 */
export class ChatTree {
  readonly byId: Map<string, Message>;
  private readonly children = new Map<string | null, Message[]>();

  constructor(all: Message[]) {
    this.byId = new Map(all.map((m) => [m.id, m]));
    for (const m of all) {
      const list = this.children.get(m.parentId) ?? [];
      list.push(m);
      this.children.set(m.parentId, list);
    }
  }

  static load(db: Db, chatId: string) {
    // rowid breaks ties between messages created in the same millisecond (e.g. greetings).
    const rows = db
      .select({ ...getTableColumns(messages), seq: sql<number>`rowid` })
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .orderBy(asc(messages.createdAt), sql`rowid`)
      .all();
    return new ChatTree(rows.map(({ seq: _seq, ...m }) => m));
  }

  /** From `headId` up to the root, returned oldest first. */
  pathTo(headId: string | null): Message[] {
    const path: Message[] = [];
    for (let m = headId ? this.byId.get(headId) : undefined; m; m = m.parentId ? this.byId.get(m.parentId) : undefined) {
      path.push(m);
      if (path.length > this.byId.size) break; // corrupt data guard
    }
    return path.reverse();
  }

  /** Alternatives to `m`, including itself, oldest first. */
  siblingIds(m: Message): string[] {
    return (this.children.get(m.parentId) ?? [m]).map((s) => s.id);
  }

  /** Follows the remembered branch down from `id` to the end of that conversation. */
  descend(id: string): string {
    let current = this.byId.get(id);
    if (!current) return id;
    for (let guard = 0; guard <= this.byId.size; guard++) {
      const kids = this.children.get(current.id);
      if (!kids?.length) break;
      current = kids.find((k) => k.id === current!.activeChildId) ?? kids.at(-1)!;
    }
    return current.id;
  }
}

type Tx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Moves the chat's head to the end of `path` (oldest first, starting at a root) and records
 * the path, so each parent remembers its active child.
 */
export function setHead(db: Tx, chatId: string, path: Pick<Message, 'id' | 'activeChildId'>[]) {
  for (let i = 1; i < path.length; i++)
    if (path[i - 1]!.activeChildId !== path[i]!.id) db.update(messages).set({ activeChildId: path[i]!.id }).where(eq(messages.id, path[i - 1]!.id)).run();
  db.update(chats)
    .set({ headMessageId: path.at(-1)?.id ?? null, updatedAt: new Date() })
    .where(eq(chats.id, chatId))
    .run();
}
