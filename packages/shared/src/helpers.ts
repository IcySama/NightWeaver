import type { CharacterSummary } from './characters.ts';

// Plain helpers the web app uses on most pages. Kept apart from the zod schemas so those pages
// do not have to download zod.

export type AssetVariant = 'thumb' | 'card' | 'original';
export const assetUrl = (hash: string, variant: AssetVariant = 'card') => `/api/assets/${hash}/${variant}`;

/** Case- and accent-insensitive comparison: "Zoë" matches "zoe". */
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Search and tag filter shared by the deck (server) and the library (client): every search word
 * must appear in the name, creator, tags or tagline; with tags chosen, the character needs any one.
 */
export function matchesCharacter(c: Pick<CharacterSummary, 'name' | 'creator' | 'tags' | 'tagline'>, query: string, tags: string[] = []): boolean {
  if (tags.length) {
    const own = new Set(c.tags.map(fold));
    if (!tags.some((t) => own.has(fold(t)))) return false;
  }
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([c.name, c.creator, c.tags.join(' '), c.tagline].join(' '));
  return words.every((w) => hay.includes(w));
}
