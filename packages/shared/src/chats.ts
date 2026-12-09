import { z } from 'zod';

export type MessageStatus = 'complete' | 'pending' | 'streaming' | 'error' | 'cancelled';

export interface ChatMessageDto {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string;
  status: MessageStatus;
  error: string | null;
  /** The character's mood after this reply (assistant messages only). */
  mood: { label: string; emoji: string | null } | null;
  createdAt: string;
}

export interface ChatSummary {
  id: string;
  character: { id: string; name: string; avatar: string | null };
  lastMessage: { role: 'user' | 'assistant'; content: string } | null;
  updatedAt: string;
}

/** A message on the shown path, with its alternatives (same parent, oldest first, itself included). */
export interface ChatPathMessage extends ChatMessageDto {
  siblingIds: string[];
}

export interface ChatDetail {
  id: string;
  character: { id: string; name: string; avatar: string | null; creator: string };
  /** The active conversation path, oldest first. */
  messages: ChatPathMessage[];
  /** True while a reply is queued or streaming. */
  generating: boolean;
}

export const createChatRequest = z.object({
  characterId: z.string().min(1),
  /** 0 = first_mes, 1.. = alternate greetings. */
  greetingIndex: z.number().int().min(0).default(0),
});

export const sendMessageRequest = z.object({
  content: z.string().trim().min(1, 'Write something first.').max(20_000, 'That message is too long.'),
});

export const editMessageRequest = z.object({
  content: z.string().trim().min(1, 'A message cannot be empty.').max(20_000, 'That message is too long.'),
});

export const selectMessageRequest = z.object({
  messageId: z.string().min(1),
});

export type EditMessageRequest = z.input<typeof editMessageRequest>;
export type CreateChatRequest = z.input<typeof createChatRequest>;
export type SendMessageRequest = z.input<typeof sendMessageRequest>;

/** Server-sent events on GET /api/chats/:id/events. */
export type GenerationEvent =
  | { type: 'idle' }
  | { type: 'snapshot'; messageId: string; phase: GenerationPhase; content: string; reasoning: string; queuePosition: number }
  | { type: 'phase'; messageId: string; phase: GenerationPhase; queuePosition: number }
  | { type: 'delta'; messageId: string; content: string; reasoning: string }
  /** moodPending: a 'mood' event follows on this stream once the character's mood is read. */
  | { type: 'done'; message: ChatMessageDto; moodPending: boolean }
  | { type: 'mood'; messageId: string; mood: ChatMessageDto['mood'] };

/** queued: waiting for a free slot · waiting: sent, no tokens yet (model may be loading) · streaming: tokens arriving. */
export type GenerationPhase = 'queued' | 'waiting' | 'streaming';

/** What the chat remembers beyond the recent messages (GET /api/chats/:id/memory). */
export interface ChatMemoryInfo {
  /** The "story so far" summary used on the current branch. */
  summary: { content: string; coveredMessages: number; createdAt: string } | null;
  /** A summary is being written in the background right now. */
  summarizing: boolean;
  lore: {
    /** Entries in the character's lorebook. */
    entries: number;
    /** Entries the next reply would include, and ones that matched but did not fit. */
    used: string[];
    skipped: string[];
  };
  context: {
    /** The model's loaded context window. */
    tokens: number;
    /** Estimated size of the next prompt. */
    promptTokens: number;
    /** Older messages left out because they no longer fit (and are not summarised yet). */
    droppedMessages: number;
  };
}

export const editSummaryRequest = z.object({
  content: z.string().trim().min(1, 'The summary cannot be empty.').max(8000, 'That summary is too long.'),
});
