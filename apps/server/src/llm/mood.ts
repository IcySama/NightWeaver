import type { ChatMessage } from '@nightweaver/prompt';

export interface Mood {
  label: string;
  emoji: string | null;
}

export const MOOD_SYSTEM_PROMPT =
  'You read roleplay transcripts and name how one character feels. Answer with exactly one emoji followed by one to three lowercase words, for example: 😳 flustered. No punctuation, no explanation.';

/**
 * Kept small on purpose: the mood prompt shares no prefix with the roleplay prompt, so LM Studio
 * has to read all of it, which takes seconds on larger models. The end of a message says most.
 */
const EXCERPT_CHARS = 800;
const EXCERPT_MESSAGES = 2;

/**
 * A tiny separate request after each reply, so the roleplay prompt itself stays untouched.
 * `history` is the prompt that produced the reply (system messages are skipped).
 */
export function buildMoodPrompt(characterName: string, history: ChatMessage[], reply: string): ChatMessage[] {
  const turns = [...history.filter((m) => m.role !== 'system'), { role: 'assistant' as const, content: reply }].slice(-EXCERPT_MESSAGES);
  const excerpt = turns
    .map((m) => {
      const text = m.content.length > EXCERPT_CHARS ? `…${m.content.slice(-EXCERPT_CHARS)}` : m.content;
      return `${m.role === 'assistant' ? characterName : 'User'}: ${text.trim()}`;
    })
    .join('\n\n');
  return [
    { role: 'system', content: MOOD_SYSTEM_PROMPT },
    { role: 'user', content: `Transcript, most recent last:\n\n${excerpt}\n\nHow does ${characterName} feel at the end of their last message?` },
  ];
}

const EMOJI = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}️?)*/u;

/** Turns "😳 Flustered." (or chattier output) into { label: 'flustered', emoji: '😳' }. */
export function parseMood(raw: string): Mood | null {
  const line = raw.trim().split('\n')[0] ?? '';
  const emoji = line.match(EMOJI)?.[0] ?? null;
  const words = line
    .replace(new RegExp(EMOJI.source, 'gu'), ' ')
    .toLowerCase()
    .replace(/[^\p{L}\s-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);
  const label = words.join(' ').slice(0, 32).trim();
  return label ? { label, emoji } : null;
}
