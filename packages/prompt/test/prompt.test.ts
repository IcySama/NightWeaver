import { describe, expect, it } from 'vitest';
import { applyMacros, buildPrompt, DEFAULT_SYSTEM_PROMPT, splitExamples, type PromptCharacter } from '../src/index.ts';

const character: PromptCharacter = {
  name: 'Mira',
  description: '{{char}} is an engineer who teases {{user}}.',
  personality: '',
  scenario: '',
  exampleMessages: '',
  systemPrompt: '',
  postHistoryInstructions: '',
};
const user = { name: 'Icy' };

describe('buildPrompt', () => {
  it('builds system + history with macros applied, skipping empty card fields', () => {
    const r = buildPrompt({ character, user, history: [{ role: 'assistant', content: 'Hi {{user}}.' }, { role: 'user', content: 'Hey' }], contextTokens: 8000, replyTokens: 500 });
    expect(r.messages).toHaveLength(3);
    expect(r.messages[0]!.role).toBe('system');
    expect(r.messages[0]!.content).toContain(applyMacros(DEFAULT_SYSTEM_PROMPT, 'Mira', 'Icy'));
    expect(r.messages[0]!.content).toContain('Mira is an engineer who teases Icy.');
    expect(r.messages[0]!.content).not.toContain('personality');
    // History content is sent as stored; macros in greetings are applied when the chat is created.
    expect(r.messages[1]).toEqual({ role: 'assistant', content: 'Hi {{user}}.' });
    expect(r.droppedMessages).toBe(0);
  });

  it("uses the card's own system prompt when it has one", () => {
    const r = buildPrompt({ character: { ...character, systemPrompt: 'Be {{char}}.' }, user, history: [], contextTokens: 8000, replyTokens: 500 });
    expect(r.messages[0]!.content.startsWith('Be Mira.')).toBe(true);
  });

  it('puts post-history instructions last', () => {
    const r = buildPrompt({ character: { ...character, postHistoryInstructions: 'Keep it short.' }, user, history: [{ role: 'user', content: 'Hey' }], contextTokens: 8000, replyTokens: 500 });
    expect(r.messages.at(-1)).toEqual({ role: 'system', content: 'Keep it short.' });
  });

  it('merges example dialogue into the system message', () => {
    const r = buildPrompt({ character: { ...character, exampleMessages: '<START>\n{{user}}: hi\n{{char}}: yo\n<START>\n{{char}}: hm' }, user, history: [], contextTokens: 8000, replyTokens: 500 });
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]!.content).toContain('Icy: hi\nMira: yo\n\n---\n\nMira: hm');
  });

  it('drops the oldest history to fit the budget but keeps the latest message', () => {
    const history = Array.from({ length: 50 }, (_, i) => ({ role: (i % 2 ? 'user' : 'assistant') as 'user' | 'assistant', content: `message ${i} `.repeat(40) }));
    const r = buildPrompt({ character, user, history, contextTokens: 2000, replyTokens: 500 });
    expect(r.droppedMessages).toBeGreaterThan(0);
    expect(r.estimatedTokens).toBeLessThanOrEqual(1500);
    expect(r.messages.at(-1)!.content).toBe(history.at(-1)!.content);
  });

  it('drops examples before they overflow the budget', () => {
    const r = buildPrompt({ character: { ...character, exampleMessages: 'x'.repeat(20000) }, user, history: [{ role: 'user', content: 'hi' }], contextTokens: 2000, replyTokens: 500 });
    expect(r.messages[0]!.content).not.toContain('xxxx');
  });
});

describe('helpers', () => {
  it('applies SillyTavern and TavernAI macros case-insensitively', () => {
    expect(applyMacros('{{Char}} <BOT> {{USER}} <user> {{random}}', 'A', 'B')).toBe('A A B B {{random}}');
  });
  it('splits examples on <START>', () => {
    expect(splitExamples('<START>a<start> b \n<START>')).toEqual(['a', 'b']);
  });
});
