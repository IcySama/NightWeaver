import { describe, expect, it } from 'vitest';
import { buildMoodPrompt, parseMood } from '../src/llm/mood.ts';

describe('parseMood', () => {
  it.each([
    ['😳 flustered', { label: 'flustered', emoji: '😳' }],
    ['😤 Annoyed but amused.', { label: 'annoyed but amused', emoji: '😤' }],
    ['"Smug" 😏', { label: 'smug', emoji: '😏' }],
    ['❤️ deeply in love with you right now', { label: 'deeply in love', emoji: '❤️' }],
    ['calm', { label: 'calm', emoji: null }],
    ['😶‍🌫️ dazed\nBecause she just woke up.', { label: 'dazed', emoji: '😶‍🌫️' }],
  ])('%s', (raw, expected) => expect(parseMood(raw)).toEqual(expected));

  it('gives up on empty or emoji-only answers', () => {
    expect(parseMood('')).toBeNull();
    expect(parseMood('😳')).toBeNull();
  });
});

describe('buildMoodPrompt', () => {
  it('uses the last turns, skips system text and trims long messages from the front', () => {
    const long = 'x'.repeat(2000) + ' the end';
    const prompt = buildMoodPrompt(
      'Mira',
      [
        { role: 'system', content: 'SECRET CARD' },
        { role: 'assistant', content: 'first' },
        { role: 'user', content: 'one' },
        { role: 'user', content: long },
      ],
      'reply',
    );
    const text = prompt[1]!.content;
    expect(text).not.toContain('SECRET CARD');
    expect(text).not.toContain('first');
    expect(text).not.toContain('one');
    expect(text).toMatch(/User: …x+ the end\n\nMira: reply\n\nHow does Mira feel/);
  });
});
