import { describe, expect, it } from 'vitest';
import { activateLore, buildPrompt, estimateTokens, keyMatcher, type LoreBook, type LoreEntry } from '../src/index.ts';

const entry = (over: Partial<LoreEntry>): LoreEntry => ({
  keys: [],
  secondaryKeys: [],
  content: 'x',
  enabled: true,
  constant: false,
  selective: false,
  caseSensitive: false,
  useRegex: false,
  insertionOrder: 100,
  position: 'after_char',
  ...over,
});
const book = (entries: LoreEntry[], over: Partial<LoreBook> = {}): LoreBook => ({ scanDepth: null, tokenBudget: null, entries, ...over });

describe('keyMatcher', () => {
  it('matches whole words, ignoring case by default', () => {
    const m = keyMatcher('Elara', false)!;
    expect(m('I met elara today.')).toBe(true);
    expect(m('Elaraine is someone else')).toBe(false);
    expect(keyMatcher('Elara', true)!('elara')).toBe(false);
  });
  it('treats /pattern/ keys as regular expressions and ignores broken ones', () => {
    expect(keyMatcher('/dragons?/i', false)!('A DRAGON appears')).toBe(true);
    expect(keyMatcher('/(unclosed/', false)).toBeNull();
    expect(keyMatcher('   ', false)).toBeNull();
  });
  it('matches keys with punctuation as plain text', () => {
    expect(keyMatcher('St. Mary', false)!('at st. mary church')).toBe(true);
    expect(keyMatcher('c++', false)!('I code in C++ daily')).toBe(true);
  });
});

describe('activateLore', () => {
  const lighthouse = entry({ name: 'Lighthouse', keys: ['lighthouse'], content: 'The lighthouse is 200 years old.', insertionOrder: 5 });
  const storm = entry({ name: 'Storm', keys: ['storm'], content: 'Storms come at night.', constant: true, position: 'before_char' });
  const secret = entry({ name: 'Secret', keys: ['door'], secondaryKeys: ['key', 'lock'], selective: true, content: 'The door hides a cellar.' });

  it('includes constant entries and keyword hits from recent messages only', () => {
    const recent = ['We talked about the lighthouse long ago.', 'a', 'b', 'c', 'd'];
    const r = activateLore(book([lighthouse, storm]), recent, 1000, estimateTokens);
    expect(r.used).toEqual(['Storm']); // the lighthouse mention is older than the scan depth of 4
    expect(r.before).toEqual(['Storms come at night.']);
    const deep = activateLore(book([lighthouse, storm], { scanDepth: 10 }), recent, 1000, estimateTokens);
    expect(deep.used.sort()).toEqual(['Lighthouse', 'Storm']);
  });

  it('needs a secondary key for selective entries', () => {
    expect(activateLore(book([secret]), ['There is a door here.'], 1000, estimateTokens).used).toEqual([]);
    expect(activateLore(book([secret]), ['The door has a lock.'], 1000, estimateTokens).used).toEqual(['Secret']);
  });

  it('skips disabled and empty entries', () => {
    const r = activateLore(book([entry({ keys: ['a'], enabled: false }), entry({ keys: ['a'], content: '  ' })]), ['a'], 1000, estimateTokens);
    expect(r.used).toEqual([]);
  });

  it('keeps the highest insertion order within budget and outputs lowest first', () => {
    const low = entry({ name: 'Low', keys: ['x'], content: 'L'.repeat(70), insertionOrder: 1 });
    const mid = entry({ name: 'Mid', keys: ['x'], content: 'M'.repeat(70), insertionOrder: 50 });
    const high = entry({ name: 'High', keys: ['x'], content: 'H'.repeat(70), insertionOrder: 99 });
    const r = activateLore(book([high, low, mid]), ['x'], 45, estimateTokens);
    expect(r.used).toEqual(['Mid', 'High']);
    expect(r.skipped).toEqual(['Low']);
    expect(activateLore(book([high, low, mid], { tokenBudget: 25 }), ['x'], 1000, estimateTokens).used).toEqual(['High']);
  });
});

describe('buildPrompt with memory', () => {
  const character = { name: 'Seraphine', description: '{{char}} keeps the light.', personality: '', scenario: '', exampleMessages: '', systemPrompt: '', postHistoryInstructions: '' };

  it('places lore around the character and the summary after it', () => {
    const lore = book([
      entry({ keys: ['storm'], content: 'Storms frighten {{char}}.', position: 'before_char' }),
      entry({ keys: ['lighthouse'], content: '{{user}} owns the lighthouse.' }),
    ]);
    const p = buildPrompt({
      character,
      user: { name: 'Icy' },
      history: [{ role: 'user', content: 'A storm hits the lighthouse!' }],
      contextTokens: 8192,
      replyTokens: 600,
      lore,
      summary: 'Icy arrived at the coast and met Seraphine.',
    });
    const sys = p.messages[0]!.content;
    const order = ['Storms frighten Seraphine.', '<character', 'Icy owns the lighthouse.', '<story_so_far>', 'Icy arrived at the coast'];
    const positions = order.map((s) => sys.indexOf(s));
    expect(positions.every((x) => x >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(p.lore.used).toHaveLength(2);
  });
});
