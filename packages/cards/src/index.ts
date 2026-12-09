import { listZip, readZipEntry } from './zip.ts';
import { CardImportError } from './errors.ts';
import { normalizeCard } from './normalize.ts';
import { isPng, readPngTextChunks, writePngTextChunks } from './png.ts';
import type { CharacterCard, ImportedCard } from './types.ts';

export { CardImportError, type CardImportErrorCode } from './errors.ts';
export { normalizeCard, parseCardDate } from './normalize.ts';
export type * from './types.ts';
export { listZip, readZipEntry, writeZip, type ZipFile } from './zip.ts';

export const MAX_CARD_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Parses an uploaded character card file (PNG with embedded metadata, or JSON).
 * All input is treated as untrusted. Throws CardImportError with a user-safe message.
 */
export function parseCardFile(bytes: Uint8Array): ImportedCard {
  if (bytes.byteLength > MAX_CARD_FILE_BYTES)
    throw new CardImportError('TOO_LARGE', `Card files can be at most ${MAX_CARD_FILE_BYTES / 1024 / 1024} MB.`);

  if (isPng(bytes)) return parsePngCard(bytes);

  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return parseCharxCard(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));

  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8').replace(/^﻿/, '');
  if (!text.trimStart().startsWith('{'))
    throw new CardImportError('NOT_A_CARD', 'Unsupported file. Import a character card as a PNG or JSON file.');
  const json = parseJson(text);
  const { card, spec, warnings } = normalizeCard(json);
  return { card, spec, raw: json, portrait: null, warnings };
}

const MAX_CHARX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_CHARX_IMAGE_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };

/** CHARX: a ZIP holding card.json (V3) and its assets; the main icon becomes the portrait. */
function parseCharxCard(buf: Buffer): ImportedCard {
  const entries = listZip(buf);
  const cardEntry = entries.find((e) => e.name === 'card.json');
  if (!cardEntry) throw new CardImportError('NO_CARD_DATA', 'This CHARX file has no card.json inside.');
  const json = parseJson(readZipEntry(buf, cardEntry, MAX_CHARX_JSON_BYTES).toString('utf8').replace(/^\uFEFF/, ''));
  const { card, spec, warnings } = normalizeCard(json);

  // The portrait is the icon asset named "main" (or the first icon), stored inside the archive.
  type Asset = { type?: unknown; uri?: unknown; name?: unknown };
  const assets: Asset[] = Array.isArray((json as { data?: { assets?: unknown } }).data?.assets) ? ((json as { data: { assets: Asset[] } }).data.assets) : [];
  const icons = assets.filter((a) => a && a.type === 'icon' && typeof a.uri === 'string');
  const icon = icons.find((a) => a.name === 'main') ?? icons[0];
  let portrait: ImportedCard['portrait'] = null;
  const path = typeof icon?.uri === 'string' ? icon.uri.replace(/^(embeded|embedded):\/\//, '') : null;
  const imageEntry = path ? entries.find((e) => e.name === path) : undefined;
  if (imageEntry) {
    const ext = imageEntry.name.split('.').pop()?.toLowerCase() ?? '';
    if (IMAGE_TYPES[ext]) portrait = { bytes: readZipEntry(buf, imageEntry, MAX_CHARX_IMAGE_BYTES), mimeType: IMAGE_TYPES[ext] };
  }
  return { card, spec, raw: json, portrait, warnings };
}

function parsePngCard(bytes: Uint8Array): ImportedCard {
  const chunks = readPngTextChunks(bytes);
  const byKey = (k: string) => chunks.find((c) => c.keyword.toLowerCase() === k);
  // Prefer the V3 chunk; `chara` holds V2 per spec but often V3 in practice.
  const candidates = [byKey('ccv3'), byKey('chara')].filter((c) => c !== undefined);
  if (candidates.length === 0)
    throw new CardImportError(
      'NO_CARD_DATA',
      'This image has no character data embedded. It may be just the portrait — download the character card itself instead.',
    );

  let lastError: unknown;
  for (const chunk of candidates) {
    try {
      const json = parseJson(decodeEmbedded(chunk.text));
      const { card, spec, warnings } = normalizeCard(json);
      const portrait = { bytes: writePngTextChunks(bytes, []), mimeType: 'image/png' as const };
      return { card, spec, raw: json, portrait, warnings };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

/** Embedded card data is base64-encoded UTF-8 JSON; a few tools store plain JSON instead. */
function decodeEmbedded(text: string): string {
  const t = text.trim();
  return t.startsWith('{') ? t : Buffer.from(t, 'base64').toString('utf8');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new CardImportError('INVALID_JSON', 'The character data in this file is damaged and could not be read.');
  }
}

/** Serialises a card as a V3 object (spec-compliant field names), merging over the original raw data. */
export function toV3Json(card: CharacterCard, raw?: unknown): Record<string, unknown> {
  const rawData = isRecord(raw) && isRecord(raw.data) ? raw.data : {};
  const book = card.characterBook;
  return {
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      ...rawData,
      name: card.name,
      nickname: card.nickname || undefined,
      description: card.description,
      personality: card.personality,
      scenario: card.scenario,
      first_mes: card.firstMessage,
      mes_example: card.exampleMessages,
      creator_notes: card.creatorNotes,
      system_prompt: card.systemPrompt,
      post_history_instructions: card.postHistoryInstructions,
      alternate_greetings: card.alternateGreetings,
      group_only_greetings: card.groupOnlyGreetings,
      tags: card.tags,
      creator: card.creator,
      character_version: card.characterVersion,
      source: card.source.length ? card.source : undefined,
      creation_date: card.creationDate ? Math.floor(card.creationDate.getTime() / 1000) : undefined,
      modification_date: card.modificationDate ? Math.floor(card.modificationDate.getTime() / 1000) : undefined,
      extensions: card.extensions,
      character_book: book
        ? {
            name: book.name,
            description: book.description,
            scan_depth: book.scanDepth ?? undefined,
            token_budget: book.tokenBudget ?? undefined,
            recursive_scanning: book.recursiveScanning,
            extensions: book.extensions,
            entries: book.entries.map((e) => ({
              id: e.id ?? undefined,
              name: e.name,
              keys: e.keys,
              secondary_keys: e.secondaryKeys,
              content: e.content,
              enabled: e.enabled,
              constant: e.constant,
              selective: e.selective,
              case_sensitive: e.caseSensitive,
              use_regex: e.useRegex,
              insertion_order: e.insertionOrder,
              priority: e.priority,
              position: e.position,
              extensions: e.extensions,
            })),
          }
        : undefined,
    },
  };
}

/** Writes a card into a PNG portrait as both `ccv3` and (V2-compatible) `chara` chunks, as SillyTavern does. */
export function writeCardPng(portrait: Uint8Array, card: CharacterCard, raw?: unknown): Buffer {
  const v3 = toV3Json(card, raw);
  const v2 = { ...v3, spec: 'chara_card_v2', spec_version: '2.0' };
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');
  return writePngTextChunks(portrait, [
    { keyword: 'chara', text: b64(v2) },
    { keyword: 'ccv3', text: b64(v3) },
  ]);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
