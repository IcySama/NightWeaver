/**
 * Lorebooks (a card's `character_book`, SillyTavern "World Info"): entries whose keywords appear
 * in the recent conversation are added to the prompt, so a card can hold far more background
 * than fits in the context at once. Pure functions, no I/O.
 */

export interface LoreEntry {
  name?: string;
  keys: string[];
  secondaryKeys: string[];
  content: string;
  enabled: boolean;
  /** Always included, keys or not. */
  constant: boolean;
  /** Needs a primary key and also one of the secondary keys. */
  selective: boolean;
  caseSensitive: boolean;
  /** Keys written as /pattern/flags are regular expressions. */
  useRegex: boolean;
  /** Higher numbers win when the budget is tight and are placed later (closer to the story). */
  insertionOrder: number;
  position: 'before_char' | 'after_char';
}

export interface LoreBook {
  scanDepth: number | null;
  tokenBudget: number | null;
  entries: LoreEntry[];
}

export interface ActivatedLore {
  before: string[];
  after: string[];
  /** Names (or first keys) of the entries used, for the memory panel. */
  used: string[];
  /** Matched but left out because the lore budget was full. */
  skipped: string[];
}

/** SillyTavern's default: look at the last few messages for keywords. */
export const DEFAULT_SCAN_DEPTH = 4;
const MAX_REGEX_LENGTH = 200;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Builds a matcher for one key. Plain keys match whole words; /regex/ keys match as written. */
export function keyMatcher(key: string, caseSensitive: boolean, _useRegex = false): ((text: string) => boolean) | null {
  const k = key.trim();
  if (!k) return null;
  const re = k.match(/^\/(.+)\/([a-z]*)$/);
  // SillyTavern treats keys written as /pattern/flags as regular expressions.
  if (re) {
    if (re[1]!.length > MAX_REGEX_LENGTH) return null;
    try {
      // Only flags that cannot change semantics dangerously; 'g'/'y' would make test() stateful.
      const flags = [...new Set(re[2]!.replace(/[^imsu]/g, ''))].join('');
      const rx = new RegExp(re[1]!, flags);
      return (t) => rx.test(t);
    } catch {
      return null;
    }
  }
  // Whole-word match for word-like keys ("Elara" must not fire on "Elaraine"); others as substrings.
  const wordy = /^[\p{L}\p{N}_]/u.test(k) && /[\p{L}\p{N}_]$/u.test(k);
  const body = escapeRegex(k);
  const rx = new RegExp(wordy ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body, caseSensitive ? 'u' : 'iu');
  return (t) => rx.test(t);
}

const label = (e: LoreEntry) => e.name?.trim() || e.keys[0]?.trim() || 'Untitled entry';

/**
 * Picks the entries to include. `recent` is the conversation, oldest first; only the last
 * `scanDepth` messages are searched. Entries are kept by insertion order (highest first) until
 * `budgetTokens` is used up, then returned lowest first so the most important sit nearest the story.
 */
export function activateLore(book: LoreBook | null | undefined, recent: string[], budgetTokens: number, estimate: (s: string) => number): ActivatedLore {
  const out: ActivatedLore = { before: [], after: [], used: [], skipped: [] };
  if (!book?.entries.length) return out;
  const depth = Math.max(1, book.scanDepth ?? DEFAULT_SCAN_DEPTH);
  const haystack = recent.slice(-depth).join('\n');

  const hits = book.entries.filter((e) => {
    if (!e.enabled || !e.content.trim()) return false;
    if (e.constant) return true;
    const any = (keys: string[]) => keys.some((k) => keyMatcher(k, e.caseSensitive, e.useRegex)?.(haystack) ?? false);
    if (!any(e.keys)) return false;
    return !e.selective || e.secondaryKeys.filter((k) => k.trim()).length === 0 || any(e.secondaryKeys);
  });

  const budget = Math.min(budgetTokens, book.tokenBudget ?? Infinity);
  let used = 0;
  const kept: LoreEntry[] = [];
  for (const e of [...hits].sort((a, b) => b.insertionOrder - a.insertionOrder)) {
    const cost = estimate(e.content) + 2;
    if (used + cost > budget) {
      out.skipped.push(label(e));
      continue;
    }
    used += cost;
    kept.push(e);
  }
  for (const e of kept.sort((a, b) => a.insertionOrder - b.insertionOrder)) {
    (e.position === 'before_char' ? out.before : out.after).push(e.content.trim());
    out.used.push(label(e));
  }
  return out;
}
