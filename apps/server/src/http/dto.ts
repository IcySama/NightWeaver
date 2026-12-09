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

export const toCharacterSummary = (c: Character): CharacterSummary => ({
  id: c.id,
  name: c.name,
  creator: c.creator,
  tags: c.tags,
  avatar: c.avatarHash,
  createdAt: c.createdAt.toISOString(),
});

export const toCharacterDetail = (c: Character): CharacterDetail => ({
  ...toCharacterSummary(c),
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
