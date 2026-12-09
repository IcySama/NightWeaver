import { buildPrompt, applyMacros } from '@nightweaver/prompt';
import { createChatRequest, editMessageRequest, selectMessageRequest, sendMessageRequest, type ChatDetail, type ChatSummary, type GenerationEvent } from '@nightweaver/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { ChatTree, setHead } from '../chat-tree.ts';
import { characters, chats, messages, type Character, type Chat, type Message } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { toMessageDto } from '../http/dto.ts';
import { ApiError } from '../http/errors.ts';
import { currentUser, requireUser } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';
import { LlmError } from '../llm/lmstudio.ts';
import { DEFAULT_LOADED_CONTEXT, getLlmSettings, pickModel } from '../llm/settings.ts';
import { findVisibleCharacter } from './characters.ts';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Chat not found.');
const busy = () => new ApiError(409, 'BUSY', 'Wait for the current reply to finish, or stop it.');

/** Chats are strictly private: only their owner can see them, admins included. */
function findOwnChat(c: Context<AppEnv>, id: string): { chat: Chat; character: Character } {
  const row = c.var.deps.db
    .select({ chat: chats, character: characters })
    .from(chats)
    .innerJoin(characters, eq(characters.id, chats.characterId))
    .where(and(eq(chats.id, id), eq(chats.userId, currentUser(c).id)))
    .get();
  if (!row) throw notFound();
  return row;
}

/** The conversation currently shown: from the root down to the chat's head. */
function activePath(c: Context<AppEnv>, chat: Chat): Message[] {
  return ChatTree.load(c.var.deps.db, chat.id).pathTo(chat.headMessageId);
}

function chatDetail(c: Context<AppEnv>, chatId: string): ChatDetail {
  const { chat, character } = findOwnChat(c, chatId);
  const tree = ChatTree.load(c.var.deps.db, chat.id);
  return {
    id: chat.id,
    character: { id: character.id, name: character.name, avatar: character.avatarHash, creator: character.creator },
    messages: tree.pathTo(chat.headMessageId).map((m) => ({ ...toMessageDto(m), siblingIds: tree.siblingIds(m) })),
    generating: c.var.deps.generations.isBusy(chat.id),
  };
}

/** Resolves the model and builds the request. Throws a 503 when LM Studio cannot take it. */
async function prepareGeneration(c: Context<AppEnv>, character: Character, history: Message[]) {
  const { db, llm } = c.var.deps;
  const settings = getLlmSettings(db);
  let models;
  try {
    models = await llm.listModels();
  } catch (e) {
    throw new ApiError(503, 'LLM_UNAVAILABLE', e instanceof LlmError ? e.message : 'Cannot reach LM Studio.');
  }
  const model = pickModel(models, settings.model);
  if (!model) throw new ApiError(503, 'LLM_UNAVAILABLE', 'LM Studio has no chat model. Download or load one in LM Studio first.');

  const prompt = buildPrompt({
    character,
    user: { name: currentUser(c).displayName },
    // Failed replies are not part of the story.
    history: history.filter((m) => m.status !== 'error' && m.content.trim()).map((m) => ({ role: m.role, content: m.content })),
    contextTokens: model.loadedContext ?? DEFAULT_LOADED_CONTEXT,
    replyTokens: settings.maxTokens + (settings.reasoning ? 1024 : 0),
  });
  return {
    model: model.key,
    messages: prompt.messages,
    temperature: settings.temperature,
    topP: settings.topP,
    maxTokens: settings.maxTokens + (settings.reasoning ? 1024 : 0),
    reasoning: settings.reasoning,
  };
}

export const chatRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/', (c) => {
    const { db } = c.var.deps;
    const rows = db
      .select({ chat: chats, character: { id: characters.id, name: characters.name, avatar: characters.avatarHash }, head: { role: messages.role, content: messages.content } })
      .from(chats)
      .innerJoin(characters, eq(characters.id, chats.characterId))
      .leftJoin(messages, eq(messages.id, chats.headMessageId))
      .where(eq(chats.userId, currentUser(c).id))
      .orderBy(desc(chats.updatedAt))
      .all();
    const list: ChatSummary[] = rows.map((r) => ({
      id: r.chat.id,
      character: r.character,
      lastMessage: r.head?.role ? { role: r.head.role, content: r.head.content.slice(0, 200) } : null,
      updatedAt: r.chat.updatedAt.toISOString(),
    }));
    return c.json({ chats: list });
  })

  .post('/', jsonBody(createChatRequest), (c) => {
    const { characterId, greetingIndex } = c.req.valid('json');
    const character = findVisibleCharacter(c, characterId);
    const user = currentUser(c);
    // Every greeting becomes a first message; the others stay one swipe away.
    const greetings = [character.firstMessage, ...character.alternateGreetings].map((g, i) => ({ i, text: g.trim() })).filter((g) => g.text);
    const chosen = greetings.find((g) => g.i === greetingIndex) ?? greetings[0];

    const chat = c.var.deps.db.transaction((tx) => {
      const created = tx.insert(chats).values({ userId: user.id, characterId: character.id }).returning().get();
      let head: Message | undefined;
      for (const g of greetings) {
        const row = tx
          .insert(messages)
          .values({ chatId: created.id, role: 'assistant', content: applyMacros(g.text, character.name, user.displayName) })
          .returning()
          .get();
        if (g === chosen) head = row;
      }
      if (head) setHead(tx, created.id, [head]);
      return created;
    });
    return c.json({ id: chat.id }, 201);
  })

  .get('/:id', (c) => {
    return c.json(chatDetail(c, c.req.param('id')));
  })

  .delete('/:id', (c) => {
    const { chat } = findOwnChat(c, c.req.param('id'));
    c.var.deps.generations.cancel(chat.id);
    c.var.deps.db.delete(chats).where(eq(chats.id, chat.id)).run();
    return c.body(null, 204);
  })

  .post('/:id/messages', jsonBody(sendMessageRequest), async (c) => {
    const { db, generations } = c.var.deps;
    const { chat, character } = findOwnChat(c, c.req.param('id'));
    if (generations.isBusy(chat.id)) throw busy();
    const history = activePath(c, chat);
    const { content } = c.req.valid('json');
    const params = await prepareGeneration(c, character, [...history, { role: 'user', content, status: 'complete' } as Message]);
    if (generations.isBusy(chat.id)) throw busy();

    const { userMessage, reply } = db.transaction((tx) => {
      const userMessage = tx.insert(messages).values({ chatId: chat.id, parentId: chat.headMessageId, role: 'user', content }).returning().get();
      const reply = tx.insert(messages).values({ chatId: chat.id, parentId: userMessage.id, role: 'assistant', status: 'pending' }).returning().get();
      setHead(tx, chat.id, [...history, userMessage, reply]);
      return { userMessage, reply };
    });
    generations.enqueue({ chatId: chat.id, messageId: reply.id, params, characterName: character.name });
    return c.json({ userMessage: toMessageDto(userMessage), reply: toMessageDto(reply) }, 201);
  })

  /** Retries a failed or stopped last reply in place. (Alternative replies come in Phase 2.) */
  .post('/:id/retry', async (c) => {
    const { db, generations } = c.var.deps;
    const { chat, character } = findOwnChat(c, c.req.param('id'));
    if (generations.isBusy(chat.id)) throw busy();
    const path = activePath(c, chat);
    const last = path.at(-1);
    if (!last || last.role !== 'assistant' || !['error', 'cancelled'].includes(last.status) || path.length < 2)
      throw new ApiError(409, 'CONFLICT', 'There is no failed reply to retry.');
    const params = await prepareGeneration(c, character, path.slice(0, -1));
    const reply = db.update(messages).set({ content: '', reasoning: '', status: 'pending', error: null, mood: null, moodEmoji: null }).where(eq(messages.id, last.id)).returning().get();
    generations.enqueue({ chatId: chat.id, messageId: last.id, params, characterName: character.name });
    return c.json({ reply: toMessageDto(reply!) });
  })

  /** A new alternative to the last reply. The earlier ones stay, one swipe away. */
  .post('/:id/regenerate', async (c) => {
    const { db, generations } = c.var.deps;
    const { chat, character } = findOwnChat(c, c.req.param('id'));
    if (generations.isBusy(chat.id)) throw busy();
    const path = activePath(c, chat);
    const last = path.at(-1);
    if (!last || last.role !== 'assistant' || !last.parentId) throw new ApiError(409, 'CONFLICT', 'There is no reply to regenerate.');
    const history = path.slice(0, -1);
    const params = await prepareGeneration(c, character, history);
    if (generations.isBusy(chat.id)) throw busy();
    const reply = db.transaction((tx) => {
      const reply = tx.insert(messages).values({ chatId: chat.id, parentId: last.parentId, role: 'assistant', status: 'pending' }).returning().get();
      setHead(tx, chat.id, [...history, reply]);
      return reply;
    });
    generations.enqueue({ chatId: chat.id, messageId: reply.id, params, characterName: character.name });
    return c.json(chatDetail(c, chat.id));
  })

  /** Shows another alternative (or branch) and the conversation that followed it. */
  .post('/:id/select', jsonBody(selectMessageRequest), (c) => {
    const { db, generations } = c.var.deps;
    const { chat } = findOwnChat(c, c.req.param('id'));
    if (generations.isBusy(chat.id)) throw busy();
    const tree = ChatTree.load(db, chat.id);
    const target = tree.byId.get(c.req.valid('json').messageId);
    if (!target) throw new ApiError(404, 'NOT_FOUND', 'Message not found.');
    db.transaction((tx) => setHead(tx, chat.id, tree.pathTo(tree.descend(target.id))));
    return c.json(chatDetail(c, chat.id));
  })

  /**
   * Editing the character's message fixes it in place. Editing your own message starts a new
   * branch from that point, with a fresh reply; the original stays as an alternative.
   */
  .patch('/:id/messages/:messageId', jsonBody(editMessageRequest), async (c) => {
    const { db, generations } = c.var.deps;
    const { chat, character } = findOwnChat(c, c.req.param('id'));
    if (generations.isBusy(chat.id)) throw busy();
    const tree = ChatTree.load(db, chat.id);
    const target = tree.byId.get(c.req.param('messageId'));
    if (!target) throw new ApiError(404, 'NOT_FOUND', 'Message not found.');
    const { content } = c.req.valid('json');

    if (target.role === 'assistant') {
      if (['pending', 'streaming'].includes(target.status)) throw busy();
      db.update(messages).set({ content, status: 'complete', error: null }).where(eq(messages.id, target.id)).run();
      return c.json(chatDetail(c, chat.id));
    }

    const history = tree.pathTo(target.parentId);
    const params = await prepareGeneration(c, character, [...history, { role: 'user', content, status: 'complete' } as Message]);
    if (generations.isBusy(chat.id)) throw busy();
    const reply = db.transaction((tx) => {
      const edited = tx.insert(messages).values({ chatId: chat.id, parentId: target.parentId, role: 'user', content }).returning().get();
      const reply = tx.insert(messages).values({ chatId: chat.id, parentId: edited.id, role: 'assistant', status: 'pending' }).returning().get();
      setHead(tx, chat.id, [...history, edited, reply]);
      return reply;
    });
    generations.enqueue({ chatId: chat.id, messageId: reply.id, params, characterName: character.name });
    return c.json(chatDetail(c, chat.id));
  })

  .post('/:id/stop', (c) => {
    const { chat } = findOwnChat(c, c.req.param('id'));
    return c.json({ stopped: c.var.deps.generations.cancel(chat.id) });
  })

  /** Live reply stream. Sends a snapshot first, so a reconnecting phone catches up instantly. */
  .get('/:id/events', (c) => {
    const { chat } = findOwnChat(c, c.req.param('id'));
    return streamSSE(c, async (stream) => {
      const pending: GenerationEvent[] = [];
      let wake: (() => void) | null = null;
      const sub = c.var.deps.generations.subscribe(chat.id, (e) => {
        pending.push(e);
        wake?.();
      });
      if (!sub) {
        await stream.writeSSE({ data: JSON.stringify({ type: 'idle' } satisfies GenerationEvent) });
        return;
      }
      stream.onAbort(() => {
        sub.unsubscribe();
        wake?.();
      });
      await stream.writeSSE({ data: JSON.stringify(sub.snapshot) });
      const heartbeat = setInterval(() => void stream.write(': keep-alive\n\n').catch(() => {}), 15_000);
      try {
        while (!stream.aborted) {
          if (!pending.length) await new Promise<void>((r) => (wake = r));
          wake = null;
          for (const e of pending.splice(0)) {
            await stream.writeSSE({ data: JSON.stringify(e) });
            if ((e.type === 'done' && !e.moodPending) || e.type === 'mood') return;
          }
        }
      } finally {
        clearInterval(heartbeat);
        sub.unsubscribe();
      }
    });
  });
