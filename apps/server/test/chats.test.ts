import type { GenerationEvent } from '@nightweaver/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { b64, makePng, tEXt, v2Card } from '../../../packages/cards/test/helpers.ts';
import { messages } from '../src/db/schema.ts';
import { GenerationManager } from '../src/llm/generation.ts';
import { LlmError } from '../src/llm/lmstudio.ts';
import { makeHarness, setupAdmin, type Client } from './harness.ts';

const cardPng = () => new Blob([new Uint8Array(makePng([tEXt('chara', b64(v2Card))]))], { type: 'image/png' });

async function importCard(client: Client, fields: Record<string, string> = {}) {
  const r = await client.upload('/characters/import', { file: cardPng(), ...fields });
  expect(r.status).toBe(201);
  return r.json.character as { id: string; avatar: string; name: string };
}

/** Reads SSE events until the stream ends. */
async function readEvents(client: Client, chatId: string): Promise<GenerationEvent[]> {
  const res = await client.raw(`/chats/${chatId}/events`);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const text = await res.text();
  return text
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => JSON.parse(l.slice(5)));
}

async function startChat(client: Client) {
  const character = await importCard(client);
  const { id } = (await client.post('/chats', { characterId: character.id })).json;
  return { character, chatId: id as string };
}

const waitFor = async (fn: () => boolean) => {
  for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(fn()).toBe(true);
};

describe('character import', () => {
  it('imports a PNG card with its portrait and source link', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const character = await importCard(c, { sourceUrl: 'https://character-tavern.com/character/x' });
    const detail = (await c.get(`/characters/${character.id}`)).json.character;
    expect(detail).toMatchObject({ name: 'Seraphine', creator: 'tester', sourceUrl: 'https://character-tavern.com/character/x', sourceSpec: 'v2', hasLorebook: true });
    expect(detail.avatar).toMatch(/^[a-f0-9]{64}$/);

    const img = await c.raw(`/assets/${detail.avatar}/thumb`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/webp');
    expect((await c.get('/characters')).json.characters).toHaveLength(1);
  });

  it('explains why a file cannot be imported', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const r = await c.upload('/characters/import', { file: new Blob([new Uint8Array(makePng())], { type: 'image/png' }) });
    expect(r.status).toBe(422);
    expect(r.json.error).toMatchObject({ code: 'IMPORT_FAILED' });
    expect(r.json.error.message).toMatch(/no character data/i);

    const bad = await c.upload('/characters/import', { file: cardPng(), sourceUrl: 'javascript:alert(1)' });
    expect(bad.status).toBe(400);
  });

  it('keeps characters and their images private to the owner', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const character = await importCard(admin);
    const other = await member(h, admin);
    expect((await other.get(`/characters/${character.id}`)).status).toBe(404);
    expect((await other.raw(`/assets/${character.avatar}/card`)).status).toBe(404);
    expect((await other.get('/characters')).json.characters).toEqual([]);
  });

  it('deleting a character deletes its chats', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { character, chatId } = await startChat(c);
    expect((await c.del(`/characters/${character.id}`)).status).toBe(204);
    expect((await c.get(`/chats/${chatId}`)).status).toBe(404);
  });
});

describe('chatting', () => {
  it('starts with the greeting, macros applied', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    const chat = (await c.get(`/chats/${chatId}`)).json;
    expect(chat.messages).toEqual([expect.objectContaining({ role: 'assistant', content: '*She looks up.* You made it.', status: 'complete' })]);
    expect(chat.generating).toBe(false);
  });

  it('can start from an alternate greeting', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const character = await importCard(c);
    const { id } = (await c.post('/chats', { characterId: character.id, greetingIndex: 1 })).json;
    expect((await c.get(`/chats/${id}`)).json.messages[0].content).toBe('Another greeting');
  });

  it('streams a reply and saves it', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    const sent = await c.post(`/chats/${chatId}/messages`, { content: 'Hi Seraphine!' });
    expect(sent.status).toBe(201);
    expect(sent.json.reply.status).toBe('pending');

    const events = await readEvents(c, chatId);
    const done = events.find((e) => e.type === 'done');
    expect(done).toMatchObject({ type: 'done', message: { status: 'complete', content: 'Hello there, traveller.' } });

    const chat = (await c.get(`/chats/${chatId}`)).json;
    expect(chat.messages.map((m: { role: string }) => m.role)).toEqual(['assistant', 'user', 'assistant']);
    expect(chat.messages[2].content).toBe('Hello there, traveller.');

    // The prompt carried the card and the conversation, with reasoning disabled.
    const call = h.llm.calls[0]!;
    expect(call.model).toBe('test/model');
    expect(call.reasoning).toBe(false);
    expect(call.messages[0]!.content).toContain('Seraphine is a lighthouse keeper.');
    expect(call.messages.at(-1)).toEqual({ role: 'user', content: 'Hi Seraphine!' });

    const list = (await c.get('/chats')).json.chats;
    expect(list[0]).toMatchObject({ id: chatId, lastMessage: { role: 'assistant', content: 'Hello there, traveller.' } });
  });

  it("reads the character's mood after each reply, without touching the roleplay prompt", async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    await c.post(`/chats/${chatId}/messages`, { content: 'Hi Seraphine!' });
    // The reply is done (and the chat free) first; the mood follows on the same stream.
    const events = await readEvents(c, chatId);
    expect(events.at(-2)).toMatchObject({ type: 'done', moodPending: true, message: { status: 'complete', mood: null } });
    expect(events.at(-1)).toMatchObject({ type: 'mood', mood: { label: 'flustered', emoji: '😳' } });
    expect((await c.get(`/chats/${chatId}`)).json.messages[2].mood).toEqual({ label: 'flustered', emoji: '😳' });

    // A separate small request that sees the reply; the roleplay call never mentions moods.
    const moodCall = h.llm.moodCalls[0]!;
    expect(moodCall.maxTokens).toBeLessThanOrEqual(16);
    expect(moodCall.messages.at(-1)!.content).toContain('Seraphine: Hello there, traveller.');
    expect(JSON.stringify(h.llm.calls[0]!.messages)).not.toMatch(/mood|emoji/i);

    // A failed mood request still delivers the reply, just without a mood.
    h.llm.mood = null;
    await c.post(`/chats/${chatId}/messages`, { content: 'Again' });
    expect((await readEvents(c, chatId)).at(-1)).toMatchObject({ type: 'mood', mood: null });
    expect((await c.get(`/chats/${chatId}`)).json.messages.at(-1)).toMatchObject({ status: 'complete', mood: null });
  });

  it('lets a client reconnect mid-reply and catch up', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    h.llm.hold();
    const { reply } = (await c.post(`/chats/${chatId}/messages`, { content: 'Hi' })).json;

    // Progress is saved to the database while streaming.
    const row = () => h.deps.db.select().from(messages).where(eq(messages.id, reply.id)).get()!;
    await waitFor(() => row().content === 'Hello ');
    expect(row().status).toBe('streaming');
    expect((await c.get(`/chats/${chatId}`)).json.generating).toBe(true);

    const eventsPromise = readEvents(c, chatId);
    await new Promise((r) => setTimeout(r, 20));
    h.llm.release();
    const events = await eventsPromise;
    expect(events[0]).toMatchObject({ type: 'snapshot', content: 'Hello ', phase: 'streaming' });
    expect(events.find((e) => e.type === 'done')).toMatchObject({ message: { content: 'Hello there, traveller.' } });
  });

  it('can stop a reply, keeping what was written, and retry it', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    h.llm.hold();
    await c.post(`/chats/${chatId}/messages`, { content: 'Hi' });
    await waitFor(() => h.deps.generations.isBusy(chatId) && h.llm.calls.length === 1);
    await new Promise((r) => setTimeout(r, 20));

    expect((await c.post(`/chats/${chatId}/messages`, { content: 'again' })).json.error.code).toBe('BUSY');
    expect((await c.post(`/chats/${chatId}/stop`)).json).toEqual({ stopped: true });
    await waitFor(() => !h.deps.generations.isBusy(chatId));
    const last = (await c.get(`/chats/${chatId}`)).json.messages.at(-1);
    expect(last).toMatchObject({ status: 'cancelled', content: 'Hello' });

    h.llm.release();
    expect((await c.post(`/chats/${chatId}/retry`)).status).toBe(200);
    const events = await readEvents(c, chatId);
    expect(events.find((e) => e.type === 'done')).toMatchObject({ message: { status: 'complete', content: 'Hello there, traveller.' } });
    expect((await c.get(`/chats/${chatId}`)).json.messages).toHaveLength(3);
  });

  it('refuses to send while LM Studio is down, without saving anything', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    h.llm.unreachable = true;
    const r = await c.post(`/chats/${chatId}/messages`, { content: 'Hi' });
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe('LLM_UNAVAILABLE');
    expect((await c.get(`/chats/${chatId}`)).json.messages).toHaveLength(1);
  });

  it('records errors from LM Studio on the message and leaves failed replies out of the next prompt', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    h.llm.failWith = new LlmError('UPSTREAM', 'LM Studio answered with an error (500): boom');
    await c.post(`/chats/${chatId}/messages`, { content: 'Hi' });
    const events = await readEvents(c, chatId);
    expect(events.at(-1)).toMatchObject({ type: 'done', message: { status: 'error', error: 'LM Studio answered with an error (500): boom' } });

    h.llm.failWith = null;
    await c.post(`/chats/${chatId}/retry`);
    await readEvents(c, chatId);
    // The retry prompt ends with the user's message, not the failed partial reply.
    expect(h.llm.calls[1]!.messages.at(-1)).toEqual({ role: 'user', content: 'Hi' });
  });

  it('treats a reasoning-only reply as an error with a helpful message', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    h.llm.reply = '';
    h.llm.reasoning = 'Let me think about this...';
    await c.post(`/chats/${chatId}/messages`, { content: 'Hi' });
    const done = (await readEvents(c, chatId)).at(-1);
    expect(done).toMatchObject({ type: 'done', message: { status: 'error' } });
    expect((done as { message: { error: string } }).message.error).toMatch(/only produced reasoning/);
  });

  it('marks replies interrupted by a restart as failed', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    h.llm.hold();
    const { reply } = (await c.post(`/chats/${chatId}/messages`, { content: 'Hi' })).json;
    GenerationManager.recoverInterrupted(h.deps.db);
    const row = h.deps.db.select().from(messages).where(eq(messages.id, reply.id)).get()!;
    expect(row.status).toBe('error');
    h.llm.release();
  });
});

describe('chat privacy', () => {
  it('hides chats from everyone else, including the admin', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    const { chatId } = await startChat(sam);

    for (const r of [
      await admin.get(`/chats/${chatId}`),
      await admin.post(`/chats/${chatId}/messages`, { content: 'peek' }),
      await admin.post(`/chats/${chatId}/stop`),
      await admin.del(`/chats/${chatId}`),
    ])
      expect(r.status).toBe(404);
    expect((await admin.raw(`/chats/${chatId}/events`)).status).toBe(404);
    expect((await admin.get('/chats')).json.chats).toEqual([]);
    expect((await sam.get(`/chats/${chatId}`)).status).toBe(200);
  });

  it("cannot start a chat with someone else's character", async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const character = await importCard(admin);
    const sam = await member(h, admin);
    expect((await sam.post('/chats', { characterId: character.id })).status).toBe(404);
  });
});

describe('LM Studio settings', () => {
  it('reports status and lets only the admin change settings', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const status = (await admin.get('/llm/status')).json;
    expect(status).toMatchObject({ reachable: true, activeModel: 'test/model', settings: { reasoning: false, maxTokens: 600 } });

    const saved = await admin.req('PUT', '/llm/settings', { ...status.settings, temperature: 0.7, maxTokens: 800 });
    expect(saved.status).toBe(200);
    expect((await admin.get('/llm/status')).json.settings).toMatchObject({ temperature: 0.7, maxTokens: 800 });

    const sam = await member(h, admin);
    expect((await sam.req('PUT', '/llm/settings', status.settings)).status).toBe(403);

    h.llm.unreachable = true;
    expect((await admin.get('/llm/status')).json).toMatchObject({ reachable: false, error: expect.stringMatching(/LM Studio/) });
  });
});

async function member(h: ReturnType<typeof makeHarness>, admin: Client) {
  const { code } = (await admin.post('/invites', {})).json;
  const c = h.client();
  const r = await c.post('/auth/register', { inviteCode: code, username: `user${Math.random().toString(36).slice(2, 8)}`, displayName: 'Sam', password: 'another long password' });
  expect(r.status).toBe(201);
  return c;
}
