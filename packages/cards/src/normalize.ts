import { CardImportError } from './errors.ts';
import type { CardSpec, CharacterBook, CharacterCard, LorebookEntry } from './types.ts';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lenient coercion: cards in the wild use wrong types, nulls and missing fields freely. */
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' && v ? [v] : [];
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});

/** Accepts unix seconds (per spec), unix milliseconds (common in practice) or ISO strings. */
export function parseCardDate(v: unknown): Date | null {
  let n: number;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && v.trim()) {
    const s = v.trim();
    if (!/^\d+(\.\d+)?$/.test(s)) {
      const t = Date.parse(s);
      return Number.isNaN(t) ? null : new Date(t);
    }
    n = Number(s);
  } else return null;
  if (!Number.isFinite(n) || n <= 0) return null;
  // Anything above ~1973 in milliseconds is far beyond any plausible date in seconds.
  const d = new Date(n > 1e11 ? n : n * 1000);
  return Number.isNaN(d.getTime()) ? null : d;
}

function normalizeTags(v: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of strList(v)) {
    const tag = raw.trim();
    const key = tag.toLowerCase();
    if (tag && !seen.has(key)) {
      seen.add(key);
      out.push(tag);
    }
  }
  return out;
}

function normalizeEntry(e: Obj): LorebookEntry {
  return {
    id: numOrNull(e.id),
    name: str(e.name) || str(e.comment),
    keys: strList(e.keys),
    secondaryKeys: strList(e.secondary_keys),
    content: str(e.content),
    enabled: bool(e.enabled, true),
    constant: bool(e.constant, false),
    selective: bool(e.selective, false),
    caseSensitive: bool(e.case_sensitive, false),
    useRegex: bool(e.use_regex, false),
    insertionOrder: num(e.insertion_order, 100),
    priority: num(e.priority, 10),
    position: e.position === 'before_char' ? 'before_char' : 'after_char',
    extensions: obj(e.extensions),
  };
}

export function normalizeBook(v: unknown): CharacterBook | null {
  if (!isObj(v)) return null;
  const entries = Array.isArray(v.entries) ? v.entries.filter(isObj).map(normalizeEntry) : [];
  return {
    name: str(v.name),
    description: str(v.description),
    scanDepth: numOrNull(v.scan_depth),
    tokenBudget: numOrNull(v.token_budget),
    recursiveScanning: bool(v.recursive_scanning, false),
    entries,
    extensions: obj(v.extensions),
  };
}

/** V2/V3 `data` object → CharacterCard. V3 is a superset of V2, so one mapper covers both. */
function fromV2V3Data(d: Obj): CharacterCard {
  return {
    name: str(d.name).trim(),
    nickname: str(d.nickname),
    description: str(d.description),
    personality: str(d.personality),
    scenario: str(d.scenario),
    firstMessage: str(d.first_mes),
    alternateGreetings: strList(d.alternate_greetings),
    groupOnlyGreetings: strList(d.group_only_greetings),
    exampleMessages: str(d.mes_example),
    systemPrompt: str(d.system_prompt),
    postHistoryInstructions: str(d.post_history_instructions),
    creatorNotes: str(d.creator_notes),
    creator: str(d.creator),
    characterVersion: str(d.character_version),
    tags: normalizeTags(d.tags),
    source: strList(d.source),
    creationDate: parseCardDate(d.creation_date),
    modificationDate: parseCardDate(d.modification_date),
    characterBook: normalizeBook(d.character_book),
    extensions: obj(d.extensions),
  };
}

/** V1 (TavernAI) cards, including the older Pygmalion-style field names. */
function fromV1(d: Obj): CharacterCard {
  return {
    ...fromV2V3Data({}),
    name: (str(d.name) || str(d.char_name)).trim(),
    description: str(d.description) || str(d.char_persona),
    personality: str(d.personality),
    scenario: str(d.scenario) || str(d.world_scenario),
    firstMessage: str(d.first_mes) || str(d.char_greeting),
    exampleMessages: str(d.mes_example) || str(d.example_dialogue),
    tags: normalizeTags(d.tags),
    creator: str(d.creator),
    creationDate: parseCardDate(d.create_date),
  };
}

export interface NormalizedResult {
  card: CharacterCard;
  spec: CardSpec;
  warnings: string[];
}

/** Detects the card format of parsed JSON and converts it. Throws UNSUPPORTED_FORMAT if unrecognisable. */
export function normalizeCard(json: unknown): NormalizedResult {
  if (!isObj(json)) throw new CardImportError('UNSUPPORTED_FORMAT', 'This file does not contain a character card.');
  const warnings: string[] = [];
  let card: CharacterCard;
  let spec: CardSpec;

  if (json.spec === 'chara_card_v3' && isObj(json.data)) {
    card = fromV2V3Data(json.data);
    spec = 'v3';
    const assets = Array.isArray(json.data.assets) ? json.data.assets.filter(isObj) : [];
    // The icon is the portrait, which is imported; anything else (expressions, backgrounds) is not yet.
    if (assets.some((a) => !str(a.uri).startsWith('ccdefault:') && str(a.type) !== 'icon'))
      warnings.push('This card references extra assets (e.g. expressions or backgrounds) that are not imported yet.');
  } else if (json.spec === 'chara_card_v2' && isObj(json.data)) {
    card = fromV2V3Data(json.data);
    spec = 'v2';
  } else if (isObj(json.data) && (typeof json.data.name === 'string' || typeof json.data.first_mes === 'string')) {
    card = fromV2V3Data(json.data);
    spec = 'v2';
    warnings.push('Card has no format marker; it was read as a V2 card.');
  } else if (typeof json.name === 'string' || typeof json.char_name === 'string') {
    card = fromV1(json);
    spec = 'v1';
  } else {
    throw new CardImportError('UNSUPPORTED_FORMAT', 'This file does not look like a SillyTavern / TavernAI character card.');
  }

  if (!card.name) {
    card.name = 'Unnamed character';
    warnings.push('Card has no name; it was imported as "Unnamed character".');
  }
  if (!card.firstMessage) warnings.push('Card has no greeting message.');
  return { card, spec, warnings };
}
