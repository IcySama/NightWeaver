import { describe, expect, it } from 'vitest';
import { CardImportError, parseCardDate, parseCardFile, writeCardPng } from '../src/index.ts';
import { readPngTextChunks } from '../src/png.ts';
import { b64, makePng, tEXt, v2Card, zTXt } from './helpers.ts';

const json = (o: unknown) => Buffer.from(JSON.stringify(o), 'utf8');

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(CardImportError);
    expect((e as CardImportError).code).toBe(code);
    return;
  }
  throw new Error(`expected CardImportError ${code}`);
}

describe('JSON cards', () => {
  it('parses V2 and normalizes fields', () => {
    const r = parseCardFile(json(v2Card));
    expect(r.spec).toBe('v2');
    expect(r.portrait).toBeNull();
    expect(r.card.name).toBe('Seraphine');
    expect(r.card.description).toContain('🌊');
    expect(r.card.alternateGreetings).toEqual(['Another greeting']);
    expect(r.card.tags).toEqual(['Fantasy', 'slow burn']);
    expect(r.card.extensions).toEqual({ depth_prompt: { depth: 4, prompt: 'x' } });
    expect(r.raw).toEqual(v2Card);
  });

  it('normalizes the embedded lorebook leniently', () => {
    const book = parseCardFile(json(v2Card)).card.characterBook!;
    expect(book.name).toBe('Coast lore');
    expect(book.entries[0]).toMatchObject({ name: 'Lighthouse', keys: ['lighthouse'], insertionOrder: 5, position: 'after_char' });
    expect(book.entries[1]).toMatchObject({ keys: ['storm'], constant: true, position: 'before_char', enabled: true });
  });

  it('parses V3', () => {
    const r = parseCardFile(json({ ...v2Card, spec: 'chara_card_v3', spec_version: '3.0', data: { ...v2Card.data, group_only_greetings: ['g'], source: ['https://example.com/c/1'], creation_date: 1700000000 } }));
    expect(r.spec).toBe('v3');
    expect(r.card.groupOnlyGreetings).toEqual(['g']);
    expect(r.card.source).toEqual(['https://example.com/c/1']);
    expect(r.card.creationDate?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
  });

  it('warns about non-default V3 assets', () => {
    const r = parseCardFile(json({ spec: 'chara_card_v3', data: { name: 'A', first_mes: 'hi', assets: [{ type: 'emotion', uri: 'embeded://x.png' }] } }));
    expect(r.warnings.join()).toMatch(/assets/);
  });

  it('parses V1, including Pygmalion field names', () => {
    expect(parseCardFile(json({ name: 'Old', description: 'd', first_mes: 'hey', mes_example: 'ex' })).card).toMatchObject({ name: 'Old', firstMessage: 'hey', exampleMessages: 'ex' });
    const p = parseCardFile(json({ char_name: 'Pyg', char_persona: 'persona', char_greeting: 'yo', world_scenario: 'w', example_dialogue: 'ex' }));
    expect(p.spec).toBe('v1');
    expect(p.card).toMatchObject({ name: 'Pyg', description: 'persona', firstMessage: 'yo', scenario: 'w', exampleMessages: 'ex' });
  });

  it('tolerates wrong types and nulls', () => {
    const r = parseCardFile(json({ spec: 'chara_card_v2', data: { name: 'X', description: null, tags: 'solo', alternate_greetings: [1, 'ok'], character_book: null } }));
    expect(r.card).toMatchObject({ description: '', tags: ['solo'], alternateGreetings: ['ok'], characterBook: null });
    expect(r.warnings).toContain('Card has no greeting message.');
  });

  it('handles a UTF-8 BOM', () => {
    expect(parseCardFile(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), json(v2Card)])).card.name).toBe('Seraphine');
  });

  it('rejects junk with stable error codes', () => {
    expectCode(() => parseCardFile(Buffer.from('{not json')), 'INVALID_JSON');
    expectCode(() => parseCardFile(json({ hello: 'world' })), 'UNSUPPORTED_FORMAT');
    expectCode(() => parseCardFile(Buffer.from('plain text')), 'NOT_A_CARD');
    // Looks like a ZIP (CHARX) but is not a valid archive.
    expectCode(() => parseCardFile(Buffer.from('PK\x03\x04zip')), 'CORRUPT_FILE');
    expectCode(() => parseCardFile(new Uint8Array(21 * 1024 * 1024)), 'TOO_LARGE');
  });
});

describe('PNG cards', () => {
  it('reads a V2 card from the chara chunk and strips metadata from the portrait', () => {
    const r = parseCardFile(makePng([tEXt('chara', b64(v2Card))]));
    expect(r.card.name).toBe('Seraphine');
    expect(r.portrait?.mimeType).toBe('image/png');
    expect(readPngTextChunks(r.portrait!.bytes)).toEqual([]);
  });

  it('prefers ccv3 over chara', () => {
    const v3 = { spec: 'chara_card_v3', spec_version: '3.0', data: { ...v2Card.data, name: 'V3 name' } };
    expect(parseCardFile(makePng([tEXt('chara', b64(v2Card)), tEXt('ccv3', b64(v3))])).card.name).toBe('V3 name');
  });

  it('falls back to chara when ccv3 is damaged', () => {
    expect(parseCardFile(makePng([tEXt('ccv3', '!!!notbase64'), tEXt('chara', b64(v2Card))])).card.name).toBe('Seraphine');
  });

  it('reads compressed zTXt chunks', () => {
    expect(parseCardFile(makePng([zTXt('chara', b64(v2Card))])).card.name).toBe('Seraphine');
  });

  it('explains when an image has no card data', () => {
    expectCode(() => parseCardFile(makePng()), 'NO_CARD_DATA');
  });

  it('rejects truncated PNGs', () => {
    const png = makePng([tEXt('chara', b64(v2Card))]);
    expectCode(() => parseCardFile(png.subarray(0, 60)), 'CORRUPT_FILE');
  });

  it('round-trips through export', () => {
    const imported = parseCardFile(json(v2Card));
    const png = writeCardPng(makePng(), imported.card, imported.raw);
    const keys = readPngTextChunks(png).map((c) => c.keyword);
    expect(keys).toEqual(['chara', 'ccv3']);
    const again = parseCardFile(png);
    expect(again.spec).toBe('v3');
    expect(again.card).toEqual(imported.card);
  });
});

describe('parseCardDate', () => {
  it('accepts seconds, milliseconds and ISO strings', () => {
    expect(parseCardDate(1700000000)?.getUTCFullYear()).toBe(2023);
    expect(parseCardDate(1796591233210)?.getUTCFullYear()).toBe(2026);
    expect(parseCardDate('1700000000')?.getUTCFullYear()).toBe(2023);
    expect(parseCardDate('2024-05-01T00:00:00Z')?.getUTCFullYear()).toBe(2024);
    expect(parseCardDate('garbage')).toBeNull();
    expect(parseCardDate(0)).toBeNull();
    expect(parseCardDate(undefined)).toBeNull();
  });
});
