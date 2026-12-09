/** NightWeaver's internal, format-independent representation of a character card. */
export interface CharacterCard {
  name: string;
  nickname: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  alternateGreetings: string[];
  groupOnlyGreetings: string[];
  /** Raw example dialogue, usually blocks separated by `<START>`. */
  exampleMessages: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  creatorNotes: string;
  creator: string;
  characterVersion: string;
  tags: string[];
  /** V3 `source`: URLs or IDs identifying where the card came from. */
  source: string[];
  creationDate: Date | null;
  modificationDate: Date | null;
  characterBook: CharacterBook | null;
  /** Unknown extension data, preserved for round-tripping. */
  extensions: Record<string, unknown>;
}

export interface CharacterBook {
  name: string;
  description: string;
  scanDepth: number | null;
  tokenBudget: number | null;
  recursiveScanning: boolean;
  entries: LorebookEntry[];
  extensions: Record<string, unknown>;
}

export interface LorebookEntry {
  id: number | null;
  name: string;
  keys: string[];
  secondaryKeys: string[];
  content: string;
  enabled: boolean;
  /** Always inserted, regardless of keys. */
  constant: boolean;
  /** Requires a secondary key match as well. */
  selective: boolean;
  caseSensitive: boolean;
  useRegex: boolean;
  insertionOrder: number;
  priority: number;
  position: 'before_char' | 'after_char';
  extensions: Record<string, unknown>;
}

export type CardSpec = 'v1' | 'v2' | 'v3';

export interface ImportedCard {
  card: CharacterCard;
  /** Format the card was stored in. */
  spec: CardSpec;
  /** The original card JSON, kept for lossless re-export. */
  raw: unknown;
  /** Portrait image with card metadata stripped; null for JSON cards. */
  portrait: { bytes: Buffer; mimeType: 'image/png' } | null;
  /** Non-fatal oddities found while importing, safe to show to the user. */
  warnings: string[];
}
