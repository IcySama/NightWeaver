import type { CharacterDetail, CharacterSummary, ChatMessageDto } from '@nightweaver/shared';
import type { Character, Message } from '../db/schema.ts';

export const toMessageDto = (m: Message): ChatMessageDto => ({
  id: m.id,
  parentId: m.parentId,
  role: m.role,
  content: m.content,
  reasoning: m.reasoning,
  status: m.status,
  error: m.error,
  mood: m.mood ? { label: m.mood, emoji: m.moodEmoji } : null,
  createdAt: m.createdAt.toISOString(),
});

/** Plain-text teaser: creator notes if any, else the description, without markup or macros. */
export function tagline(c: Pick<Character, 'name' | 'creatorNotes' | 'description'>, userName = 'you', max = 220): string {
  const source = c.creatorNotes.trim() || c.description;
  const text = source
    .replace(/<[^>]*>/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\{\{char\}\}|<BOT>/gi, c.name)
    .replace(/\{\{user\}\}|<USER>/gi, userName)
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/[*_~`#>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).trimEnd()}…`;
}

export const toCharacterSummary = (c: Character, saved = false, userName?: string): CharacterSummary => ({
  id: c.id,
  name: c.name,
  creator: c.creator,
  tags: c.tags,
  avatar: c.avatarHash,
  tagline: tagline(c, userName),
  saved,
  createdAt: c.createdAt.toISOString(),
});

export const toCharacterDetail = (c: Character, saved = false, userName?: string): CharacterDetail => ({
  ...toCharacterSummary(c, saved, userName),
  nickname: c.nickname,
  description: c.description,
  personality: c.personality,
  scenario: c.scenario,
  firstMessage: c.firstMessage,
  alternateGreetings: c.alternateGreetings,
  exampleMessages: c.exampleMessages,
  creatorNotes: c.creatorNotes,
  characterVersion: c.characterVersion,
  sourceUrl: c.sourceUrl,
  sourceSpec: c.sourceSpec,
  hasLorebook: c.characterBook !== null,
});
