/**
 * Runs the importer over real third-party cards in fixtures/private/ (gitignored, never committed).
 * Skipped when the folder is empty, e.g. in CI.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CardImportError, parseCardFile } from '../src/index.ts';

const dir = join(import.meta.dirname, '../../../fixtures/private');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(png|json)$/i.test(f)) : [];

/** Files known to be plain images rather than cards. */
const expectedFailures: Record<string, string> = { 'Mrs. Graves.png': 'NO_CARD_DATA' };

describe.skipIf(files.length === 0)('real cards', () => {
  for (const file of files) {
    it(file, () => {
      const bytes = readFileSync(join(dir, file));
      const expected = expectedFailures[file];
      if (expected) {
        expect(() => parseCardFile(bytes)).toThrow(CardImportError);
        try { parseCardFile(bytes); } catch (e) { expect((e as CardImportError).code).toBe(expected); }
        return;
      }
      const r = parseCardFile(bytes);
      expect(r.card.name.length).toBeGreaterThan(0);
      expect(r.card.firstMessage.length).toBeGreaterThan(0);
      expect(r.card.creator.length).toBeGreaterThan(0);
      if (file.endsWith('.png')) expect(r.portrait).not.toBeNull();
      console.log(file, '→', r.spec, r.card.name, 'by', r.card.creator, r.card.creationDate?.toISOString() ?? '', r.warnings);
    });
  }
});
