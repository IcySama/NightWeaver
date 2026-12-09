import { createHash } from 'node:crypto';
import { matchesCharacter, type DeckCard, type DiscoverResponse } from '@nightweaver/shared';
import { and, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { characterReactions, characters, chats } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { toCharacterSummary } from '../http/dto.ts';
import { currentUser, requireUser } from '../http/session.ts';
import { visibleTo } from './characters.ts';

const DECK_SIZE = 40;
const MAX_QUERY = 200;

/** A shuffle that stays put for the day, so the deck doesn't reorder on every visit. */
const dailyRank = (userId: string, characterId: string) =>
  createHash('sha256').update(`${userId}:${new Date().toISOString().slice(0, 10)}:${characterId}`).digest().readUInt32BE(0);

export const discoverRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/', (c) => {
    const { db } = c.var.deps;
    const user = currentUser(c);
    const q = (c.req.query('q') ?? '').slice(0, MAX_QUERY);
    const tags = (c.req.query('tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 20);

    const visible = db.select().from(characters).where(visibleTo(user.id)).all();
    const reactions = new Map(
      db.select({ id: characterReactions.characterId, kind: characterReactions.kind }).from(characterReactions).where(eq(characterReactions.userId, user.id)).all().map((r) => [r.id, r.kind]),
    );
    const chatCounts = new Map(
      db.select({ id: chats.characterId, n: count() }).from(chats).where(eq(chats.userId, user.id)).groupBy(chats.characterId).all().map((r) => [r.id, r.n]),
    );

    const candidates: DeckCard[] = visible
      .filter((ch) => !reactions.has(ch.id))
      .map((ch) => ({ ...toCharacterSummary(ch, false, user.displayName), chatCount: chatCounts.get(ch.id) ?? 0 }));

    const tagCounts = new Map<string, { tag: string; count: number }>();
    for (const card of candidates)
      for (const tag of new Set(card.tags.map((t) => t.trim()).filter(Boolean))) {
        const key = tag.toLowerCase();
        const entry = tagCounts.get(key) ?? { tag, count: 0 };
        entry.count++;
        tagCounts.set(key, entry);
      }

    const deck = candidates
      .filter((card) => matchesCharacter(card, q, tags))
      .map((card) => ({ card, rank: dailyRank(user.id, card.id) }))
      // New faces first: characters you have never chatted with lead the deck.
      .sort((a, b) => Number(a.card.chatCount > 0) - Number(b.card.chatCount > 0) || a.rank - b.rank)
      .slice(0, DECK_SIZE)
      .map((x) => x.card);

    const body: DiscoverResponse = {
      deck,
      tags: [...tagCounts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).slice(0, 30),
      passed: [...reactions.values()].filter((k) => k === 'pass').length,
      total: visible.length,
    };
    return c.json(body);
  })

  /** Brings every passed character back into the deck. */
  .delete('/passes', (c) => {
    c.var.deps.db
      .delete(characterReactions)
      .where(and(eq(characterReactions.userId, currentUser(c).id), eq(characterReactions.kind, 'pass')))
      .run();
    return c.body(null, 204);
  });
