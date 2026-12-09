import { CardImportError, parseCardFile, MAX_CARD_FILE_BYTES } from '@nightweaver/cards';
import { reactionRequest, sourceUrlSchema, visibilityRequest, type ImportResult } from '@nightweaver/shared';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import type { Db } from '../db/index.ts';
import { characterCardFile, download } from '../export.ts';
import { characterReactions, characters, users } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { toCharacterDetail, toCharacterSummary } from '../http/dto.ts';
import { ApiError } from '../http/errors.ts';
import { currentUser, requireUser } from '../http/session.ts';
import { jsonBody } from '../http/validate.ts';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Character not found.');

/**
 * Which characters a user can see: their own, plus those shared with everyone on this server
 * (only an admin can share). Friends-only sharing joins here with the social features, and
 * every reader (Discover, profiles, chats, images) follows automatically.
 */
export const visibleTo = (userId: string) => or(eq(characters.ownerId, userId), eq(characters.visibility, 'public'));

/** A character the user may look at, save and chat with. Hidden ones are a plain 404. */
export function findVisibleCharacter(c: Context<AppEnv>, id: string) {
  const row = c.var.deps.db
    .select()
    .from(characters)
    .where(and(eq(characters.id, id), visibleTo(currentUser(c).id)))
    .get();
  if (!row) throw notFound();
  return row;
}

/** A character the user owns: only the owner can delete it or change who sees it. */
export function findOwnCharacter(c: Context<AppEnv>, id: string) {
  const row = findVisibleCharacter(c, id);
  if (row.ownerId !== currentUser(c).id) throw new ApiError(403, 'FORBIDDEN', 'Only the owner can change this character.');
  return row;
}

const shareNotAllowed = () => new ApiError(403, 'FORBIDDEN', "You don't have permission to share characters with everyone. Ask the admin.");
const importNotAllowed = () => new ApiError(403, 'FORBIDDEN', "You don't have permission to import characters. Ask the admin.");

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
    // The library: your own characters plus shared ones you saved.
    const user = currentUser(c);
    const saved = savedIds(c.var.deps.db, user.id);
    const rows = c.var.deps.db
      .select()
      .from(characters)
      .where(or(eq(characters.ownerId, user.id), and(eq(characters.visibility, 'public'), inArray(characters.id, [...saved]))))
      .orderBy(desc(characters.createdAt))
      .all();
    return c.json({ characters: rows.map((r) => toCharacterSummary(r, user, saved.has(r.id))) });
  })

  .post('/import', async (c) => {
    if (!currentUser(c).permissions.importCharacters) throw importNotAllowed();
    const body = await c.req.parseBody().catch(() => {
      throw new ApiError(400, 'VALIDATION', 'Upload a character card file.');
    });
    const file = body.file;
    if (!(file instanceof File)) throw new ApiError(400, 'VALIDATION', 'Upload a character card file.', { file: ['Choose a file.'] });
    if (file.size > MAX_CARD_FILE_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Card files can be at most 20 MB.');
    const share = body.shareWithEveryone === 'true';
    if (share && !currentUser(c).permissions.shareWithEveryone) throw shareNotAllowed();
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
        visibility: share ? 'public' : 'private',
      })
      .returning()
      .get();
    const result: ImportResult = { character: toCharacterDetail(row, currentUser(c)), warnings };
    return c.json(result, 201);
  })

  .get('/:id', (c) => {
    const user = currentUser(c);
    const row = findVisibleCharacter(c, c.req.param('id'));
    const owner = c.var.deps.db.select({ name: users.displayName }).from(users).where(eq(users.id, row.ownerId)).get();
    return c.json({ character: toCharacterDetail(row, user, savedIds(c.var.deps.db, user.id).has(row.id), owner?.name ?? null) });
  })

  /** The character as a card file for other apps. Only the owner can export: cards belong to their creators. */
  .get('/:id/card', async (c) => {
    const row = findOwnCharacter(c, c.req.param('id'));
    return download(await characterCardFile(c.var.deps.assets, row));
  })

  /** Share with everyone (admin only) or make private again. Existing chats keep working. */
  .patch('/:id/visibility', jsonBody(visibilityRequest), (c) => {
    const row = findOwnCharacter(c, c.req.param('id'));
    const { visibility } = c.req.valid('json');
    if (visibility === 'public' && !currentUser(c).permissions.shareWithEveryone) throw shareNotAllowed();
    const updated = c.var.deps.db.update(characters).set({ visibility }).where(eq(characters.id, row.id)).returning().get()!;
    return c.json({ character: toCharacterDetail(updated, currentUser(c), savedIds(c.var.deps.db, currentUser(c).id).has(row.id)) });
  })

  /** Save (like) or pass on a character; a new reaction replaces the old one. */
  .put('/:id/reaction', jsonBody(reactionRequest), (c) => {
    const row = findVisibleCharacter(c, c.req.param('id'));
    const { kind } = c.req.valid('json');
    c.var.deps.db
      .insert(characterReactions)
      .values({ userId: currentUser(c).id, characterId: row.id, kind })
      .onConflictDoUpdate({ target: [characterReactions.userId, characterReactions.characterId], set: { kind, createdAt: new Date() } })
      .run();
    return c.body(null, 204);
  })

  .delete('/:id/reaction', (c) => {
    const row = findVisibleCharacter(c, c.req.param('id'));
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
