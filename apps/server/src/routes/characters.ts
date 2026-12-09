import { CardImportError, parseCardFile, MAX_CARD_FILE_BYTES } from '@nightweaver/cards';
import { reactionRequest, sourceUrlSchema, type ImportResult } from '@nightweaver/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import type { Db } from '../db/index.ts';
import { characterReactions, characters } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { toCharacterDetail, toCharacterSummary } from '../http/dto.ts';
import { ApiError } from '../http/errors.ts';
import { currentUser, requireUser } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Character not found.');

/** Characters are private to their owner for now; sharing arrives with the social features. */
export function findOwnCharacter(c: Context<AppEnv>, id: string) {
  const row = c.var.deps.db
    .select()
    .from(characters)
    .where(and(eq(characters.id, id), eq(characters.ownerId, currentUser(c).id)))
    .get();
  if (!row) throw notFound();
  return row;
}

/**
 * Which characters a user can see. For now only their own; friends' shared characters join
 * here with the social features, and every list (library, Discover) follows automatically.
 */
export const visibleTo = (userId: string) => eq(characters.ownerId, userId);

/** Ids of the characters this user saved. */
export function savedIds(db: Db, userId: string): Set<string> {
  const rows = db
    .select({ id: characterReactions.characterId })
    .from(characterReactions)
    .where(and(eq(characterReactions.userId, userId), eq(characterReactions.kind, 'like')))
    .all();
  return new Set(rows.map((r) => r.id));
}

export const characterRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/', (c) => {
    const user = currentUser(c);
    const rows = c.var.deps.db.select().from(characters).where(visibleTo(user.id)).orderBy(desc(characters.createdAt)).all();
    const saved = savedIds(c.var.deps.db, user.id);
    return c.json({ characters: rows.map((r) => toCharacterSummary(r, saved.has(r.id), user.displayName)) });
  })

  .post('/import', async (c) => {
    const body = await c.req.parseBody().catch(() => {
      throw new ApiError(400, 'VALIDATION', 'Upload a character card file.');
    });
    const file = body.file;
    if (!(file instanceof File)) throw new ApiError(400, 'VALIDATION', 'Upload a character card file.', { file: ['Choose a file.'] });
    if (file.size > MAX_CARD_FILE_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Card files can be at most 20 MB.');
    const sourceUrl = sourceUrlSchema.safeParse(typeof body.sourceUrl === 'string' ? body.sourceUrl : '');
    if (!sourceUrl.success) throw new ApiError(400, 'VALIDATION', 'Check the source link.', { sourceUrl: [sourceUrl.error.issues[0]!.message] });

    let imported;
    try {
      imported = parseCardFile(Buffer.from(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof CardImportError) throw new ApiError(422, 'IMPORT_FAILED', e.message);
      throw e;
    }
    const { card, spec, raw, portrait } = imported;
    const warnings = [...imported.warnings];

    let avatarHash: string | null = null;
    if (portrait) {
      try {
        avatarHash = await c.var.deps.assets.putImage(portrait.bytes);
      } catch {
        warnings.push('The portrait image could not be read, so the character was imported without one.');
      }
    }

    const cardSource = card.source.find((s) => /^https?:\/\//i.test(s)) ?? '';
    const row = c.var.deps.db
      .insert(characters)
      .values({
        ownerId: currentUser(c).id,
        name: card.name,
        nickname: card.nickname,
        description: card.description,
        personality: card.personality,
        scenario: card.scenario,
        firstMessage: card.firstMessage,
        alternateGreetings: card.alternateGreetings,
        exampleMessages: card.exampleMessages,
        systemPrompt: card.systemPrompt,
        postHistoryInstructions: card.postHistoryInstructions,
        creatorNotes: card.creatorNotes,
        creator: card.creator,
        characterVersion: card.characterVersion,
        tags: card.tags,
        sourceUrl: sourceUrl.data || cardSource,
        sourceSpec: spec,
        rawCard: raw,
        characterBook: card.characterBook,
        avatarHash,
      })
      .returning()
      .get();
    const result: ImportResult = { character: toCharacterDetail(row, false, currentUser(c).displayName), warnings };
    return c.json(result, 201);
  })

  .get('/:id', (c) => {
    const user = currentUser(c);
    const row = findOwnCharacter(c, c.req.param('id'));
    return c.json({ character: toCharacterDetail(row, savedIds(c.var.deps.db, user.id).has(row.id), user.displayName) });
  })

  /** Save (like) or pass on a character; a new reaction replaces the old one. */
  .put('/:id/reaction', jsonBody(reactionRequest), (c) => {
    const row = findOwnCharacter(c, c.req.param('id'));
    const { kind } = c.req.valid('json');
    c.var.deps.db
      .insert(characterReactions)
      .values({ userId: currentUser(c).id, characterId: row.id, kind })
      .onConflictDoUpdate({ target: [characterReactions.userId, characterReactions.characterId], set: { kind, createdAt: new Date() } })
      .run();
    return c.body(null, 204);
  })

  .delete('/:id/reaction', (c) => {
    const row = findOwnCharacter(c, c.req.param('id'));
    c.var.deps.db
      .delete(characterReactions)
      .where(and(eq(characterReactions.userId, currentUser(c).id), eq(characterReactions.characterId, row.id)))
      .run();
    return c.body(null, 204);
  })

  .delete('/:id', (c) => {
    const row = findOwnCharacter(c, c.req.param('id'));
    c.var.deps.db.delete(characters).where(eq(characters.id, row.id)).run();
    return c.body(null, 204);
  });
