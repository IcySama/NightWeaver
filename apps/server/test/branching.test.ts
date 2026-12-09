import type { ChatDetail } from '@nightweaver/shared';
import { describe, expect, it } from 'vitest';
import { readEvents, startChat } from './chat-helpers.ts';
import { makeHarness, setupAdmin, type Client } from './harness.ts';

type H = ReturnType<typeof makeHarness>;

const detail = async (c: Client, chatId: string) => (await c.get(`/chats/${chatId}`)).json as ChatDetail;
const texts = (d: ChatDetail) => d.messages.map((m) => m.content);

/** Sends a message and waits for the reply (and its mood) to finish. */
async function say(h: H, c: Client, chatId: string, content: string, reply: string) {
  h.llm.reply = reply;
  expect((await c.post(`/chats/${chatId}/messages`, { content })).status).toBe(201);
  await readEvents(c, chatId);
}

async function settle(c: Client, chatId: string) {
  await readEvents(c, chatId);
  return detail(c, chatId);
}

describe('alternatives and branches', () => {
  it('offers every greeting as a swipeable first message', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    const start = await detail(c, chatId);
    expect(start.messages).toHaveLength(1);
    expect(start.messages[0]!.siblingIds).toHaveLength(2);

    const other = start.messages[0]!.siblingIds[1]!;
    const swiped = (await c.post(`/chats/${chatId}/select`, { messageId: other })).json as ChatDetail;
    expect(texts(swiped)).toEqual(['Another greeting']);
  });

  it('regenerates a reply as a new alternative, keeping the old one', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    await say(h, c, chatId, 'Hi', 'First take.');

    h.llm.reply = 'Second take.';
    const res = await c.post(`/chats/${chatId}/regenerate`);
    expect(res.status).toBe(200);
    expect((res.json as ChatDetail).generating).toBe(true);
    const after = await settle(c, chatId);
    expect(texts(after).slice(1)).toEqual(['Hi', 'Second take.']);
    const alts = after.messages[2]!.siblingIds;
    expect(alts).toHaveLength(2);

    // The new prompt ends with the user's message; the old take is not part of it.
    expect(h.llm.calls.at(-1)!.messages.at(-1)).toEqual({ role: 'user', content: 'Hi' });
    expect(JSON.stringify(h.llm.calls.at(-1)!.messages)).not.toContain('First take.');

    const back = (await c.post(`/chats/${chatId}/select`, { messageId: alts[0] })).json as ChatDetail;
    expect(texts(back).at(-1)).toBe('First take.');
    expect(back.messages.at(-1)!.mood).toEqual({ label: 'flustered', emoji: '😳' });
  });

  it('editing your message branches, and the old branch comes back intact', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    await say(h, c, chatId, 'A', 'Reply to A.');
    await say(h, c, chatId, 'B', 'Reply to B.');
    const before = await detail(c, chatId);
    const userA = before.messages[1]!;

    h.llm.reply = "Reply to A'.";
    const edited = await c.patch(`/chats/${chatId}/messages/${userA.id}`, { content: "A'" });
    expect(edited.status).toBe(200);
    const branch = await settle(c, chatId);
    expect(texts(branch).slice(1)).toEqual(["A'", "Reply to A'."]);
    expect(branch.messages[1]!.siblingIds).toEqual([userA.id, branch.messages[1]!.id]);

    // Going back to the original message restores everything that followed it.
    const restored = (await c.post(`/chats/${chatId}/select`, { messageId: userA.id })).json as ChatDetail;
    expect(texts(restored)).toEqual(texts(before));

    // And forward again.
    const again = (await c.post(`/chats/${chatId}/select`, { messageId: branch.messages[1]!.id })).json as ChatDetail;
    expect(texts(again)).toEqual(texts(branch));
  });

  it("edits the character's message in place", async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    await say(h, c, chatId, 'Hi', 'Helo there.');
    const reply = (await detail(c, chatId)).messages[2]!;
    const res = await c.patch(`/chats/${chatId}/messages/${reply.id}`, { content: 'Hello there.' });
    expect((res.json as ChatDetail).messages[2]).toMatchObject({ id: reply.id, content: 'Hello there.', siblingIds: [reply.id] });
    expect(h.llm.calls).toHaveLength(1);
  });

  it('refuses what does not make sense', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    // A greeting is not a reply to anything.
    expect((await c.post(`/chats/${chatId}/regenerate`)).json.error.code).toBe('CONFLICT');
    expect((await c.post(`/chats/${chatId}/select`, { messageId: 'nope' })).status).toBe(404);

    h.llm.hold();
    await c.post(`/chats/${chatId}/messages`, { content: 'Hi' });
    const { messages } = await detail(c, chatId);
    expect((await c.post(`/chats/${chatId}/regenerate`)).json.error.code).toBe('BUSY');
    expect((await c.post(`/chats/${chatId}/select`, { messageId: messages[0]!.id })).json.error.code).toBe('BUSY');
    expect((await c.patch(`/chats/${chatId}/messages/${messages[1]!.id}`, { content: 'x' })).json.error.code).toBe('BUSY');
    h.llm.release();
  });

  it("keeps other people's chats out of reach", async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    await say(h, c, chatId, 'Hi', 'Hello.');
    const msg = (await detail(c, chatId)).messages[1]!;

    const { code } = (await c.post('/invites', {})).json;
    const friend = h.client();
    expect((await friend.post('/auth/register', { inviteCode: code, username: 'friend', displayName: 'Friend', password: 'another good password' })).status).toBe(201);
    expect((await friend.post(`/chats/${chatId}/regenerate`)).status).toBe(404);
    expect((await friend.post(`/chats/${chatId}/select`, { messageId: msg.id })).status).toBe(404);
    expect((await friend.patch(`/chats/${chatId}/messages/${msg.id}`, { content: 'mine now' })).status).toBe(404);
    expect(texts(await detail(c, chatId))).toContain('Hi');
  });
});
