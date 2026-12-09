import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { isAssetHash } from '../assets.ts';
import { characters } from '../db/schema.ts';
import type { AppEnv } from '../http/context.ts';
import { ApiError } from '../http/errors.ts';
import { currentUser, requireUser } from '../http/session.ts';

const VARIANTS = new Set(['thumb', 'card', 'original']);

/** Character images. Served only to users who own a character using the image. */
export const assetRoutes = new Hono<AppEnv>().use(requireUser).get('/:hash/:variant', async (c) => {
  const { hash, variant } = c.req.param();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'Image not found.');
  if (!isAssetHash(hash) || !VARIANTS.has(variant)) throw notFound();
  const owned = c.var.deps.db
    .select({ id: characters.id })
    .from(characters)
    .where(and(eq(characters.avatarHash, hash), eq(characters.ownerId, currentUser(c).id)))
    .get();
  if (!owned) throw notFound();
  const asset = await c.var.deps.assets.read(hash, variant as 'thumb' | 'card' | 'original');
  if (!asset) throw notFound();
  return c.body(new Uint8Array(asset.bytes), 200, {
    'content-type': asset.type,
    // Content-addressed, so it never changes; private because it requires sign-in.
    'cache-control': 'private, max-age=31536000, immutable',
  });
});
