import type { CharacterSummary, DiscoverResponse } from '@nightweaver/shared';
import { describe, expect, it } from 'vitest';
import { v2Card } from '../../../packages/cards/test/helpers.ts';
import { tagline } from '../src/http/dto.ts';
import { makeHarness, setupAdmin, type Client } from './harness.ts';

async function importJson(c: Client, data: Partial<typeof v2Card.data>) {
  const card = { ...v2Card, data: { ...v2Card.data, ...data } };
  const r = await c.upload('/characters/import', { file: new Blob([JSON.stringify(card)], { type: 'application/json' }) });
  expect(r.status).toBe(201);
  return r.json.character as CharacterSummary;
}

async function library(c: Client) {
  const mira = await importJson(c, { name: 'Mira', tags: ['Fantasy', 'Romance'], creator_notes: 'A witch who runs a tea shop.' });
  const kade = await importJson(c, { name: 'Kade', tags: ['Sci-Fi'], creator_notes: 'Smuggler captain with debts.' });
  const lune = await importJson(c, { name: 'Lune', tags: ['Fantasy'], creator_notes: '' , description: '{{char}} guards the moon gate for {{user}}.' });
  return { mira, kade, lune };
}

const discover = async (c: Client, qs = '') => (await c.get(`/discover${qs}`)).json as DiscoverResponse;
const names = (d: DiscoverResponse) => d.deck.map((x) => x.name).sort();

describe('discover deck', () => {
  it('deals unswiped characters with tags, taglines and filters', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    await library(c);
    const d = await discover(c);
    expect(names(d)).toEqual(['Kade', 'Lune', 'Mira']);
    expect(d.total).toBe(3);
    expect(d.tags[0]).toEqual({ tag: 'Fantasy', count: 2 });
    expect(d.deck.find((x) => x.name === 'Lune')!.tagline).toBe('Lune guards the moon gate for Icy.');

    expect(names(await discover(c, '?tags=fantasy'))).toEqual(['Lune', 'Mira']);
    expect(names(await discover(c, '?tags=Romance,Sci-Fi'))).toEqual(['Kade', 'Mira']);
    expect(names(await discover(c, '?q=tea%20WITCH'))).toEqual(['Mira']);
    expect(names(await discover(c, '?q=nobody'))).toEqual([]);
  });

  it('keeps the same order through the day', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    await library(c);
    const order = (await discover(c)).deck.map((x) => x.id);
    expect((await discover(c)).deck.map((x) => x.id)).toEqual(order);
  });

  it('saves on like, hides on pass, and can undo or bring passes back', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { mira, kade, lune } = await library(c);

    expect((await c.req('PUT', `/characters/${mira.id}/reaction`, { kind: 'like' })).status).toBe(204);
    expect((await c.req('PUT', `/characters/${kade.id}/reaction`, { kind: 'pass' })).status).toBe(204);
    const d = await discover(c);
    expect(names(d)).toEqual(['Lune']);
    expect(d.passed).toBe(1);

    // Saved shows up in the library and on the profile.
    const lib = (await c.get('/characters')).json.characters as CharacterSummary[];
    expect(lib.filter((x) => x.saved).map((x) => x.name)).toEqual(['Mira']);
    expect((await c.get(`/characters/${mira.id}`)).json.character.saved).toBe(true);

    // Undo the like: back in the deck, no longer saved.
    expect((await c.del(`/characters/${mira.id}/reaction`)).status).toBe(204);
    expect(names(await discover(c))).toEqual(['Lune', 'Mira']);

    // Changing your mind replaces the reaction.
    await c.req('PUT', `/characters/${lune.id}/reaction`, { kind: 'pass' });
    await c.req('PUT', `/characters/${lune.id}/reaction`, { kind: 'like' });
    expect((await discover(c)).passed).toBe(1);

    expect((await c.del('/discover/passes')).status).toBe(204);
    expect(names(await discover(c))).toEqual(['Kade', 'Mira']);
    expect((await c.req('PUT', `/characters/${kade.id}/reaction`, { kind: 'love' })).status).toBe(400);
  });

  it('puts characters you have not chatted with first', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { mira, kade } = await library(c);
    await c.post('/chats', { characterId: mira.id });
    await c.post('/chats', { characterId: kade.id });
    const d = await discover(c);
    expect(d.deck[0]!.name).toBe('Lune');
    expect(d.deck.slice(1).every((x) => x.chatCount === 1)).toBe(true);
  });

  it("never shows or touches other people's characters", async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { mira } = await library(c);
    const { code } = (await c.post('/invites', {})).json;
    const friend = h.client();
    expect((await friend.post('/auth/register', { inviteCode: code, username: 'friend', displayName: 'Friend', password: 'another good password' })).status).toBe(201);
    expect((await discover(friend)).deck).toEqual([]);
    expect((await friend.req('PUT', `/characters/${mira.id}/reaction`, { kind: 'like' })).status).toBe(404);
    expect((await friend.del(`/characters/${mira.id}/reaction`)).status).toBe(404);
  });
});

describe('tagline', () => {
  const base = { name: 'Mira', creatorNotes: '', description: '' };
  it('prefers creator notes and strips markup', () => {
    expect(tagline({ ...base, creatorNotes: '<p>**Bold** _claim_ by {{char}}</p> [link](https://x.y)', description: 'ignored' })).toBe('Bold claim by Mira link');
  });
  it('cuts long text at a word', () => {
    const t = tagline({ ...base, description: 'word '.repeat(100) }, 'you', 40);
    expect(t.length).toBeLessThanOrEqual(41);
    expect(t.endsWith('word…')).toBe(true);
  });
});

describe('sharing with everyone', () => {
  async function friendOf(h: ReturnType<typeof makeHarness>, admin: Client) {
    const { code } = (await admin.post('/invites', {})).json;
    const friend = h.client();
    expect((await friend.post('/auth/register', { inviteCode: code, username: 'friend', displayName: 'Friend', password: 'another good password' })).status).toBe(201);
    return friend;
  }

  it("lets the admin put characters into everyone's deck", async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const friend = await friendOf(h, admin);
    const { mira } = await library(admin);

    expect((await discover(friend)).deck).toEqual([]);
    const shared = await admin.req('PATCH', `/characters/${mira.id}/visibility`, { visibility: 'public' });
    expect(shared.json.character).toMatchObject({ shared: true, mine: true });

    const d = await discover(friend);
    expect(names(d)).toEqual(['Mira']);
    expect(d.deck[0]).toMatchObject({ mine: false, shared: true, tagline: 'A witch who runs a tea shop.' });

    // The friend can open it, see who shared it, see the portrait, save it and chat with it.
    const profile = (await friend.get(`/characters/${mira.id}`)).json.character;
    expect(profile).toMatchObject({ name: 'Mira', sharedBy: 'Icy', mine: false });
    expect((await friend.req('PUT', `/characters/${mira.id}/reaction`, { kind: 'like' })).status).toBe(204);
    expect(((await friend.get('/characters')).json.characters as CharacterSummary[]).map((x) => x.name)).toEqual(['Mira']);
    const chat = await friend.post('/chats', { characterId: mira.id });
    expect(chat.status).toBe(201);

    // But it stays the admin's: the friend cannot delete or unshare it.
    expect((await friend.del(`/characters/${mira.id}`)).status).toBe(403);
    expect((await friend.req('PATCH', `/characters/${mira.id}/visibility`, { visibility: 'private' })).status).toBe(403);

    // Unsharing hides it from the deck, profile and library, but the friend's chat keeps working.
    await admin.req('PATCH', `/characters/${mira.id}/visibility`, { visibility: 'private' });
    expect((await discover(friend)).deck).toEqual([]);
    expect((await friend.get(`/characters/${mira.id}`)).status).toBe(404);
    expect((await friend.get('/characters')).json.characters).toEqual([]);
    expect((await friend.get(`/chats/${chat.json.id}`)).status).toBe(200);
  });

  it('can share right at import, but only for the admin', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const friend = await friendOf(h, admin);
    const file = () => new Blob([JSON.stringify(v2Card)], { type: 'application/json' });

    const r = await admin.upload('/characters/import', { file: file(), shareWithEveryone: 'true' });
    expect(r.json.character.shared).toBe(true);
    expect(names(await discover(friend))).toEqual(['Seraphine']);

    expect((await friend.upload('/characters/import', { file: file(), shareWithEveryone: 'true' })).status).toBe(403);
    const own = await friend.upload('/characters/import', { file: file() });
    expect(own.json.character).toMatchObject({ shared: false, mine: true });
    expect((await friend.req('PATCH', `/characters/${own.json.character.id}/visibility`, { visibility: 'public' })).status).toBe(403);
    // The friend's private copy never reaches the admin.
    expect((await discover(admin)).deck.map((x) => x.id)).not.toContain(own.json.character.id);
  });
});
