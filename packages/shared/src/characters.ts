import { z } from 'zod';

export interface CharacterSummary {
  id: string;
  name: string;
  creator: string;
  tags: string[];
  /** Asset hash of the portrait; build URLs with assetUrl(). */
  avatar: string | null;
  /** A short plain-text teaser for cards: creator notes, or the start of the description. */
  tagline: string;
  /** Saved (bookmarked) by the current user. */
  saved: boolean;
  /** The current user owns it (can delete it and change who sees it). */
  mine: boolean;
  /** Shared with everyone on this server: it appears in every user's Discover deck. */
  shared: boolean;
  createdAt: string;
}

export interface CharacterDetail extends CharacterSummary {
  nickname: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  alternateGreetings: string[];
  exampleMessages: string;
  creatorNotes: string;
  characterVersion: string;
  sourceUrl: string;
  sourceSpec: 'v1' | 'v2' | 'v3';
  hasLorebook: boolean;
  /** Display name of the owner when it is someone else's shared character. */
  sharedBy: string | null;
}

export interface ImportResult {
  character: CharacterDetail;
  warnings: string[];
}

export const sourceUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), 'Enter a full link starting with https://')
  .default('');

export type AssetVariant = 'thumb' | 'card' | 'original';
export const assetUrl = (hash: string, variant: AssetVariant = 'card') => `/api/assets/${hash}/${variant}`;

/** Only an admin can share with everyone; friend sharing comes with the social features. */
export const visibilityRequest = z.object({ visibility: z.enum(['private', 'public']) });

export type ReactionKind = 'like' | 'pass';
export const reactionRequest = z.object({ kind: z.enum(['like', 'pass']) });

export interface DeckCard extends CharacterSummary {
  /** How many chats the current user already has with this character. */
  chatCount: number;
}

export interface DiscoverResponse {
  /** Characters not yet swiped, unchatted first, in a shuffled order that is stable for the day. */
  deck: DeckCard[];
  /** Tags among the characters still in the deck (before filters), most common first. */
  tags: { tag: string; count: number }[];
  /** Characters hidden by a left swipe; they come back with "show passed again". */
  passed: number;
  /** Everything visible to the user, swiped or not. */
  total: number;
}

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
