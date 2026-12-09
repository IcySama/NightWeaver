import type { ChatDetail, ChatMemoryInfo } from '@nightweaver/shared';
import { describe, expect, it } from 'vitest';
import { readEvents, startChat, waitFor } from './chat-helpers.ts';
import { makeHarness, setupAdmin, type Client } from './harness.ts';

type H = ReturnType<typeof makeHarness>;

async function say(h: H, c: Client, chatId: string, content: string, reply = 'word '.repeat(150).trim()) {
  h.llm.reply = reply;
  expect((await c.post(`/chats/${chatId}/messages`, { content })).status).toBe(201);
  await readEvents(c, chatId);
}
const memory = async (c: Client, chatId: string) => (await c.get(`/chats/${chatId}/memory`)).json as ChatMemoryInfo;
const systemOf = (h: H) => h.llm.calls.at(-1)!.messages[0]!.content;
const promptText = (h: H) => JSON.stringify(h.llm.calls.at(-1)!.messages);

/** A small context makes the story outgrow it after a few long replies. */
function smallContext(h: H) {
  h.llm.models[0]!.loadedContext = 1400;
}

describe('lorebook', () => {
  it('adds matching lorebook entries to the prompt and reports them', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    await say(h, c, chatId, 'Tell me about the lighthouse.', 'It is old.');
    expect(systemOf(h)).toContain('The lighthouse is 200 years old.');
    expect(systemOf(h)).toContain('Storms come at night.'); // constant entry

    const info = await memory(c, chatId);
    expect(info.lore.entries).toBe(2);
    expect(info.lore.used.sort()).toEqual(['Lighthouse', 'storm']);

    await say(h, c, chatId, 'Nice weather.', 'Indeed.');
    await say(h, c, chatId, 'Lovely.', 'Yes.');
    await say(h, c, chatId, 'Quiet day.', 'Very.');
    // The lighthouse mention has scrolled out of the scan depth.
    expect(systemOf(h)).not.toContain('200 years old');
  });
});

describe('rolling summaries', () => {
  it('summarises older messages once the story outgrows the context, and uses the summary', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    smallContext(h);
    const { chatId } = await startChat(c);
    for (let i = 1; i <= 4; i++) await say(h, c, chatId, `msg ${i}`);
    await waitFor(() => h.llm.summaryCalls.length === 1 && !h.deps.memory.isSummarizing(chatId));

    const req = h.llm.summaryCalls[0]!;
    expect(req.messages[1]!.content).toContain('Icy: msg 1');
    expect(req.messages[1]!.content).not.toContain('msg 4'); // the latest messages stay word for word

    const info = await memory(c, chatId);
    expect(info.summary).toMatchObject({ content: 'They met at the lighthouse and became friends.' });
    expect(info.summary!.coveredMessages).toBeGreaterThanOrEqual(4);

    await say(h, c, chatId, 'msg 5', 'short');
    expect(systemOf(h)).toContain('<story_so_far>');
    expect(systemOf(h)).toContain('They met at the lighthouse and became friends.');
    expect(promptText(h)).not.toContain('"msg 1"');
    expect(promptText(h)).toContain('msg 5');
  });

  it('only applies a summary on branches that contain it', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    smallContext(h);
    const { chatId } = await startChat(c);
    for (let i = 1; i <= 4; i++) await say(h, c, chatId, `msg ${i}`);
    await waitFor(() => h.llm.summaryCalls.length === 1 && !h.deps.memory.isSummarizing(chatId));
    expect((await memory(c, chatId)).summary).not.toBeNull();

    // Editing the first message starts a branch the summary knows nothing about.
    const first = ((await c.get(`/chats/${chatId}`)).json as ChatDetail).messages[1]!;
    h.llm.reply = 'A different story.';
    await c.patch(`/chats/${chatId}/messages/${first.id}`, { content: 'a different start' });
    await readEvents(c, chatId);
    expect((await memory(c, chatId)).summary).toBeNull();
    expect(systemOf(h)).not.toContain('<story_so_far>');

    // Back on the original branch, it applies again.
    await c.post(`/chats/${chatId}/select`, { messageId: first.id });
    expect((await memory(c, chatId)).summary).not.toBeNull();
  });

  it('forgets a summary when a message it covers is edited', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    smallContext(h);
    const { chatId } = await startChat(c);
    for (let i = 1; i <= 4; i++) await say(h, c, chatId, `msg ${i}`);
    await waitFor(() => h.llm.summaryCalls.length === 1 && !h.deps.memory.isSummarizing(chatId));
    const reply1 = ((await c.get(`/chats/${chatId}`)).json as ChatDetail).messages[2]!;
    await c.patch(`/chats/${chatId}/messages/${reply1.id}`, { content: 'Something else happened.' });
    expect((await memory(c, chatId)).summary).toBeNull();
  });

  it('lets you summarise now, fix the summary by hand, and forget it', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    expect((await c.post(`/chats/${chatId}/memory/summarize`)).status).toBe(409);
    expect((await c.req('PUT', `/chats/${chatId}/memory`, { content: 'x' })).status).toBe(404);

    for (let i = 1; i <= 3; i++) await say(h, c, chatId, `msg ${i}`, 'ok');
    await waitFor(() => !h.deps.memory.isSummarizing(chatId));
    const forced = await c.post(`/chats/${chatId}/memory/summarize`);
    expect(forced.status).toBe(200);
    expect((forced.json as ChatMemoryInfo).summary?.content).toBe('They met at the lighthouse and became friends.');

    const edited = await c.req('PUT', `/chats/${chatId}/memory`, { content: 'Icy promised to return at dawn.' });
    expect((edited.json as ChatMemoryInfo).summary?.content).toBe('Icy promised to return at dawn.');
    await say(h, c, chatId, 'msg 4', 'ok');
    expect(systemOf(h)).toContain('Icy promised to return at dawn.');

    expect(((await c.del(`/chats/${chatId}/memory`)).json as ChatMemoryInfo).summary).toBeNull();
  });

  it("keeps memory private to the chat's owner", async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    const { code } = (await c.post('/invites', {})).json;
    const other = h.client();
    await other.post('/auth/register', { inviteCode: code, username: 'other', displayName: 'Other', password: 'another good password' });
    expect((await other.get(`/chats/${chatId}/memory`)).status).toBe(404);
    expect((await other.post(`/chats/${chatId}/memory/summarize`)).status).toBe(404);
    expect((await other.req('PUT', `/chats/${chatId}/memory`, { content: 'x' })).status).toBe(404);
    expect((await other.del(`/chats/${chatId}/memory`)).status).toBe(404);
  });
});
