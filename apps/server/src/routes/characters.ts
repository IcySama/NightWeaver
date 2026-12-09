import { CardImportError, parseCardFile, MAX_CARD_FILE_BYTES } from '@nightweaver/cards';
import { sourceUrlSchema, type ImportResult } from '@nightweaver/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { characters } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { toCharacterDetail, toCharacterSummary } from '../http/dto.ts';
import { ApiError } from '../http/errors.ts';
import { currentUser, requireUser } from '../http/session.ts';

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

export const characterRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/', (c) => {
    const rows = c.var.deps.db.select().from(characters).where(eq(characters.ownerId, currentUser(c).id)).orderBy(desc(characters.createdAt)).all();
    return c.json({ characters: rows.map(toCharacterSummary) });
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
    const result: ImportResult = { character: toCharacterDetail(row), warnings };
    return c.json(result, 201);
  })

  .get('/:id', (c) => c.json({ character: toCharacterDetail(findOwnCharacter(c, c.req.param('id'))) }))

  .delete('/:id', (c) => {
    const row = findOwnCharacter(c, c.req.param('id'));
    c.var.deps.db.delete(characters).where(eq(characters.id, row.id)).run();
    return c.body(null, 204);
  });
