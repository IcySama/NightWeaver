import type { GenerationEvent } from '@nightweaver/shared';
import { expect } from 'vitest';
import { b64, makePng, tEXt, v2Card } from '../../../packages/cards/test/helpers.ts';
import type { Client } from './harness.ts';

export const cardPng = () => new Blob([new Uint8Array(makePng([tEXt('chara', b64(v2Card))]))], { type: 'image/png' });

export async function importCard(client: Client, fields: Record<string, string> = {}) {
  const r = await client.upload('/characters/import', { file: cardPng(), ...fields });
  expect(r.status).toBe(201);
  return r.json.character as { id: string; avatar: string; name: string };
}

/** Reads SSE events until the stream ends. */
export async function readEvents(client: Client, chatId: string): Promise<GenerationEvent[]> {
  const res = await client.raw(`/chats/${chatId}/events`);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  const text = await res.text();
  return text
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => JSON.parse(l.slice(5)));
}

export async function startChat(client: Client) {
  const character = await importCard(client);
  const { id } = (await client.post('/chats', { characterId: character.id })).json;
  return { character, chatId: id as string };
}

export const waitFor = async (fn: () => boolean) => {
  for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(fn()).toBe(true);
};
