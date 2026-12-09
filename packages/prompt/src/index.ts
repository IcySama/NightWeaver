import { activateLore, type LoreBook } from './lorebook.ts';

export * from './lorebook.ts';

/**
 * Turns a character, the user and the conversation into chat-completion messages that fit a token budget.
 * Pure and deterministic: no I/O, so it is easy to test and reason about.
 */

export interface PromptCharacter {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  exampleMessages: string;
  systemPrompt: string;
  postHistoryInstructions: string;
}

export interface PromptUser {
  name: string;
  /** Persona description (Phase 2). */
  description?: string;
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface BuildOptions {
  character: PromptCharacter;
  user: PromptUser;
  /** Oldest first. Must not include the reply being generated. */
  history: HistoryMessage[];
  /** Total context window of the model, in tokens. */
  contextTokens: number;
  /** Tokens reserved for the reply. */
  replyTokens: number;
  /** The card's lorebook; matching entries are added to the system prompt. */
  lore?: LoreBook | null;
  /** Summary of the story before `history` starts (rolling memory). */
  summary?: string | null;
}

export interface BuiltPrompt {
  messages: ChatMessage[];
  estimatedTokens: number;
  /** How many of the oldest history messages were left out to fit the budget. */
  droppedMessages: number;
  /** Lorebook entries used, and ones that matched but did not fit. */
  lore: { used: string[]; skipped: string[] };
}

/** Lore may use at most this share of the prompt budget (SillyTavern's default is 25%). */
export const LORE_BUDGET_SHARE = 0.25;

export const DEFAULT_SYSTEM_PROMPT =
  "Write {{char}}'s next reply in a fictional roleplay with {{user}}. Stay in character, be descriptive and proactive, " +
  "and never speak or act for {{user}}. Write actions in *asterisks* and speech in quotes.";

/** Replaces SillyTavern/TavernAI macros. Unknown macros are left untouched. */
export function applyMacros(text: string, charName: string, userName: string): string {
  return text
    .replace(/\{\{char\}\}|<BOT>/gi, charName)
    .replace(/\{\{user\}\}|<USER>/gi, userName);
}

/**
 * Rough token estimate without a tokenizer: ~3.5 characters per token for English prose,
 * plus per-message overhead for chat-template tokens. Deliberately errs on the high side.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}
const MESSAGE_OVERHEAD = 6;
const messageTokens = (m: ChatMessage) => estimateTokens(m.content) + MESSAGE_OVERHEAD;

/** Splits example dialogue on `<START>` markers into separate blocks. */
export function splitExamples(examples: string): string[] {
  return examples
    .split(/<START>/i)
    .map((b) => b.trim())
    .filter(Boolean);
}

export function buildPrompt(opts: BuildOptions): BuiltPrompt {
  const { character: c, user } = opts;
  const m = (t: string) => applyMacros(t, c.name, user.name).trim();

  const budget = opts.contextTokens - opts.replyTokens;
  const lore = activateLore(
    opts.lore,
    opts.history.map((h) => h.content),
    Math.floor(budget * LORE_BUDGET_SHARE),
    estimateTokens,
  );
  const loreBlock = (items: string[]) => items.length > 0 && `<lore>\n${items.map(m).join('\n\n')}\n</lore>`;

  const sections = [
    m(c.systemPrompt || DEFAULT_SYSTEM_PROMPT),
    loreBlock(lore.before),
    c.description.trim() && `<character name="${c.name}">\n${m(c.description)}\n</character>`,
    c.personality.trim() && `${c.name}'s personality: ${m(c.personality)}`,
    c.scenario.trim() && `Scenario: ${m(c.scenario)}`,
    user.description?.trim() && `<user name="${user.name}">\n${m(user.description)}\n</user>`,
    loreBlock(lore.after),
    opts.summary?.trim() && `<story_so_far>\nWhat happened earlier in this story, before the messages below:\n${opts.summary.trim()}\n</story_so_far>`,
  ].filter(Boolean);

  const examples = splitExamples(c.exampleMessages).map(m);
  const system: ChatMessage = { role: 'system', content: sections.join('\n\n') };
  const exampleMsg: ChatMessage | null = examples.length
    ? { role: 'system', content: `Examples of how ${c.name} writes (style reference only, not part of the story):\n\n${examples.join('\n\n---\n\n')}` }
    : null;
  const postHistory: ChatMessage | null = c.postHistoryInstructions.trim() ? { role: 'system', content: m(c.postHistoryInstructions) } : null;

  const history: ChatMessage[] = opts.history.map((h) => ({ role: h.role, content: h.content }));

  const fixed = messageTokens(system) + (postHistory ? messageTokens(postHistory) : 0);
  let used = fixed + history.reduce((n, h) => n + messageTokens(h), 0);

  // Drop the oldest history first; always keep the latest message.
  let dropped = 0;
  while (used > budget && dropped < history.length - 1) {
    used -= messageTokens(history[dropped]!);
    dropped++;
  }
  // Examples are the first thing to go when space is tight.
  const includeExamples = exampleMsg !== null && used + messageTokens(exampleMsg) <= budget;
  if (includeExamples) used += messageTokens(exampleMsg);

  const messages = [system, ...(includeExamples ? [exampleMsg] : []), ...history.slice(dropped), ...(postHistory ? [postHistory] : [])];
  return { messages: mergeAdjacentSystem(messages), estimatedTokens: used, droppedMessages: dropped, lore: { used: lore.used, skipped: lore.skipped } };
}

/** Some chat templates reject consecutive system messages; merge them. */
function mergeAdjacentSystem(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const msg of messages) {
    const prev = out.at(-1);
    if (prev && prev.role === 'system' && msg.role === 'system') prev.content += `\n\n${msg.content}`;
    else out.push({ ...msg });
  }
  return out;
}
