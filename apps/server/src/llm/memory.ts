import { estimateTokens, type ChatMessage } from '@nightweaver/prompt';
import { desc, eq } from 'drizzle-orm';
import { ChatTree } from '../chat-tree.ts';
import type { Db } from '../db/index.ts';
import { characters, chats, chatSummaries, users, type ChatSummaryRow, type Message } from '../db/schema.ts';
import type { LlmClient } from './lmstudio.ts';
import { DEFAULT_LOADED_CONTEXT, getLlmSettings, pickModel } from './settings.ts';

/** Summarise once the unsummarised story fills this share of the prompt budget… */
const SUMMARIZE_AT = 0.6;
/** …keeping roughly this share of it word for word at the end. */
const KEEP_RECENT = 0.35;
/** Always keep at least this many recent messages out of the summary. */
const MIN_RECENT = 4;
/** A summary must cover at least this many new messages to be worth a request. */
const MIN_CHUNK = 4;
const SUMMARY_MAX_TOKENS = 700;
const SUMMARY_TIMEOUT_MS = 180_000;

const SYSTEM = [
  'You keep the memory of a long, ongoing roleplay story.',
  'Write an updated summary of everything that has happened so far, combining the previous summary with the new events.',
  'Write in past tense and third person, using the characters’ names. Keep what matters for continuing the story:',
  'who is who, places, facts revealed, promises and plans, how the relationship has changed, and unresolved threads.',
  'Leave out small talk and repetition. At most about 300 words. Output only the summary.',
].join(' ');

const messageTokens = (m: Pick<Message, 'content'>) => estimateTokens(m.content) + 6;
/** Messages that are part of the story (not failed or empty replies). */
export const storyMessages = (path: Message[]) => path.filter((m) => m.status !== 'error' && m.content.trim());

export interface AppliedSummary {
  row: ChatSummaryRow;
  /** Index in the path of the last message the summary covers. */
  index: number;
}

/** The newest summary that covers a prefix of this path, if any. */
export function summaryForPath(db: Db, chatId: string, path: Pick<Message, 'id'>[]): AppliedSummary | null {
  const rows = db.select().from(chatSummaries).where(eq(chatSummaries.chatId, chatId)).orderBy(desc(chatSummaries.createdAt)).all();
  if (!rows.length) return null;
  const position = new Map(path.map((m, i) => [m.id, i]));
  let best: AppliedSummary | null = null;
  for (const row of rows) {
    const index = position.get(row.upToMessageId);
    if (index !== undefined && (!best || index > best.index)) best = { row, index };
  }
  return best;
}

/** Removes summaries that include `messageId` (it was edited, so they may be wrong now). */
export function forgetSummariesCovering(db: Db, chatId: string, messageId: string) {
  const tree = ChatTree.load(db, chatId);
  for (const row of db.select().from(chatSummaries).where(eq(chatSummaries.chatId, chatId)).all())
    if (tree.pathTo(row.upToMessageId).some((m) => m.id === messageId)) db.delete(chatSummaries).where(eq(chatSummaries.id, row.id)).run();
}

export class ChatMemory {
  private readonly db: Db;
  private readonly llm: LlmClient;
  private readonly running = new Set<string>();

  constructor(opts: { db: Db; llm: LlmClient }) {
    this.db = opts.db;
    this.llm = opts.llm;
  }

  isSummarizing(chatId: string) {
    return this.running.has(chatId);
  }

  /**
   * Called after each finished reply. Summarises the older part of the story once it would
   * soon stop fitting the context; `force` does it now, whatever the size.
   * Returns the new summary, or null when nothing was done.
   */
  async maybeSummarize(chatId: string, { force = false } = {}): Promise<ChatSummaryRow | null> {
    if (this.running.has(chatId)) return null;
    this.running.add(chatId);
    try {
      return await this.summarize(chatId, force);
    } catch (e) {
      console.error('Summary failed:', e instanceof Error ? e.message : e);
      return null;
    } finally {
      this.running.delete(chatId);
    }
  }

  private async summarize(chatId: string, force: boolean): Promise<ChatSummaryRow | null> {
    const row = this.db
      .select({ chat: chats, characterName: characters.name, userName: users.displayName })
      .from(chats)
      .innerJoin(characters, eq(characters.id, chats.characterId))
      .innerJoin(users, eq(users.id, chats.userId))
      .where(eq(chats.id, chatId))
      .get();
    if (!row) return null;
    const path = ChatTree.load(this.db, chatId).pathTo(row.chat.headMessageId);
    const settings = getLlmSettings(this.db);
    const models = await this.llm.listModels();
    const model = pickModel(models, settings.model);
    if (!model) return null;
    const budget = (model.loadedContext ?? DEFAULT_LOADED_CONTEXT) - settings.maxTokens;

    const applied = summaryForPath(this.db, chatId, path);
    const pending = storyMessages(path.slice(applied ? applied.index + 1 : 0));
    const pendingTokens = pending.reduce((n, m) => n + messageTokens(m), 0);
    if (!force && pendingTokens < budget * SUMMARIZE_AT) return null;

    // Keep the most recent messages verbatim; summarise everything before them.
    let keep = 0;
    let kept = 0;
    // Summarising on request keeps just the last few; otherwise keep a share of the context.
    while (keep < pending.length && (keep < MIN_RECENT || (!force && kept + messageTokens(pending[pending.length - 1 - keep]!) <= budget * KEEP_RECENT))) {
      kept += messageTokens(pending[pending.length - 1 - keep]!);
      keep++;
    }
    const chunk = pending.slice(0, pending.length - keep);
    if (chunk.length < (force ? 1 : MIN_CHUNK)) return null;

    // The summary must cover an unbroken stretch of the story. If the stretch is too long for one
    // request, cover its beginning now; the next run continues from there.
    const line = (m: Message) => `${m.role === 'assistant' ? row.characterName : row.userName}: ${m.content.trim()}`;
    const room = (model.loadedContext ?? DEFAULT_LOADED_CONTEXT) - SUMMARY_MAX_TOKENS - estimateTokens(applied?.row.content ?? '') - 300;
    let size = chunk.reduce((n, m) => n + estimateTokens(line(m)) + 1, 0);
    while (chunk.length > 1 && size > room) size -= estimateTokens(line(chunk.pop()!)) + 1;
    const lines = chunk.map(line);

    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: [
          applied ? `Previous summary:\n${applied.row.content}` : 'There is no previous summary yet; this is the beginning of the story.',
          `New events, oldest first:\n\n${lines.join('\n\n')}`,
          `Write the updated summary of the story between ${row.userName} and ${row.characterName}.`,
        ].join('\n\n---\n\n'),
      },
    ];

    let text = '';
    for await (const ev of this.llm.streamChat({
      model: model.key,
      messages,
      temperature: 0.3,
      topP: 0.9,
      maxTokens: SUMMARY_MAX_TOKENS,
      reasoning: false,
      signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
    })) {
      if (ev.type === 'delta') text += ev.content;
    }
    text = text.trim();
    if (!text) return null;
    return this.db.insert(chatSummaries).values({ chatId, upToMessageId: chunk.at(-1)!.id, content: text }).returning().get();
  }
}

export { SYSTEM as SUMMARY_SYSTEM_PROMPT };
